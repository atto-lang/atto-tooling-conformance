#include "oreslang/runtime/BoundedActorPort.hpp"
#include <algorithm>
#include <atomic>
#include <filesystem>
#include <fstream>
#include <iostream>
#include <mutex>
#include <stdexcept>
#include <string>
#include <thread>
#include <vector>

using Port = oreslang::runtime::BoundedActorPort<int>;
static void check(bool condition, const char* why) {
    if (!condition) throw std::runtime_error(why);
}
struct Row {
    unsigned id, inv, resp;
    std::string kind, message, result;
};
struct History {
    std::atomic<unsigned> ids{0}, endpoints{0};
    std::mutex mutex;
    std::vector<Row> rows;
    template<class F> std::string observe(std::string kind, std::string message, F call) {
        const auto id = ++ids, inv = ++endpoints;
        auto result = call();
        const auto resp = ++endpoints;
        std::lock_guard<std::mutex> lock(mutex);
        rows.push_back({id, inv, resp, std::move(kind), std::move(message), result});
        return result;
    }
    void write(const std::filesystem::path& file, unsigned capacity) {
        check(!rows.empty() && rows.size() <= 8 && endpoints == 2 * rows.size(), "incomplete history");
        std::sort(rows.begin(),rows.end(),[](const Row& a,const Row& b){return a.id<b.id;});
        std::ofstream out(file);
        out.exceptions(std::ios::badbit | std::ios::failbit);
        out << "native-port-history-v1 port.1 1 " << capacity << ' ' << capacity << '\n';
        for (const auto& r : rows)
            out << "op " << r.id << ' ' << r.inv << ' ' << r.resp << ' ' << r.kind << ' ' << r.message << ' ' << r.result << '\n';
        out.close();
    }
};
static std::string send(History& h, Port& p, int value) {
    return h.observe("send", std::to_string(value), [&] {
        auto payload = std::make_unique<int>(value);
        try {
            const bool ok = p.offer_owned(payload,1);
            check(ok ? !payload : (payload && *payload == value), "admission ownership mismatch");
            return std::string(ok ? "ok" : "full");
        } catch (const std::logic_error& e) {
            if (std::string(e.what()) != "actor port closed") throw;
            check(payload && *payload == value, "closed send stole ownership");
            return std::string("closed");
        }
    });
}
static std::optional<Port::Delivery> begin(History& h,Port& p) {
    std::optional<Port::Delivery> d;
    h.observe("begin","-",[&] {
        auto got = p.try_receive();
        if (!got) return std::string("denied");
        d.emplace(std::move(*got));
        return std::string("begin:")+std::to_string(d->value());
    });
    return d;
}
static std::string retire(History& h,Port::Delivery& d,int value) {
    return h.observe("retire",std::to_string(value),[&] {
        return std::string(d.acknowledge_released() ? "ok" : "denied");
    });
}
static std::string seal(History& h,Port& p) {
    return h.observe("graceful","-",[&] {
        try { p.close(); return std::string("ok"); }
        catch (const std::logic_error& e) {
            if (std::string(e.what()) != "actor port has unacknowledged owned frames") throw;
            return std::string("denied");
        }
    });
}
static void retained(const std::filesystem::path& out) {
    Port p(1,1); History h;
    check(send(h,p,11)=="ok","admit");
    auto d=begin(h,p); check(d && d->value()==11,"dispatch");
    check(send(h,p,12)=="full","credit returned before ACK");
    check(seal(h,p)=="denied","live frame falsely quiescent");
    check(p.used_frames()==1 && p.used_bytes()==1,"seal dropped ownership");
    check(send(h,p,13)=="closed","failed seal reopened admission");
    check(retire(h,*d,11)=="ok","ACK");
    check(retire(h,*d,11)=="denied","duplicate ACK");
    check(seal(h,p)=="ok" && p.used_frames()==0 && p.used_bytes()==0,"clean seal");
    h.write(out/"retained.history",1);
}
static void sparse(const std::filesystem::path& out) {
    Port p(2,2); History h;
    check(send(h,p,21)=="ok" && send(h,p,22)=="ok","admit pair");
    auto a=begin(h,p),b=begin(h,p);
    check(a && b && a->value()==21 && b->value()==22,"FIFO");
    check(retire(h,*b,22)=="ok","out of order ACK");
    check(send(h,p,23)=="ok","refill");
    auto c=begin(h,p); check(c && c->value()==23,"no ledger profile must dispatch");
    check(retire(h,*a,21)=="ok","gap ACK");
    h.write(out/"sparse.history",2);
    check(c->acknowledge_released(),"cleanup"); p.close();
}
static void race(const std::filesystem::path& out,int round) {
    Port p(1,1); History h;
    std::atomic<unsigned> ready{0};
    std::atomic<bool> start{false};
    std::exception_ptr errors[3];
    auto run=[&](int i) {
        try {
            ++ready;
            while (!start.load()) std::this_thread::yield();
            if (i==0) send(h,p,31);
            else if (i==1) send(h,p,32);
            else seal(h,p);
        } catch (...) { errors[i]=std::current_exception(); }
    };
    std::thread a(run,0),b(run,1),c(run,2);
    while (ready.load()!=3) std::this_thread::yield();
    start.store(true); a.join(); b.join(); c.join();
    for (auto& e:errors) if(e) std::rethrow_exception(e);
    check(send(h,p,33)=="closed","post-seal send accepted");
    auto d=begin(h,p);
    if(d) { const auto id=d->value(); check(retire(h,*d,id)=="ok","drain ACK"); }
    check(seal(h,p)=="ok" && p.used_frames()==0 && p.used_bytes()==0,"drain seal");
    h.write(out/("race-"+std::to_string(round)+".history"),1);
}
int main(int argc,char** argv) {
    check(argc==2,"expected output directory");
    const std::filesystem::path out(argv[1]);
    check(std::filesystem::create_directory(out),"output exists");
    retained(out); sparse(out);
    for(int i=0;i<64;i++) race(out,i);
    std::cout<<"NATIVE_PORT_HISTORIES=66\n";
}
