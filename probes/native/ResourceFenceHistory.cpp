#include "oreslang/runtime/PriorityActorInbox.hpp"
#include <atomic>
#include <chrono>
#include <filesystem>
#include <fstream>
#include <future>
#include <iostream>
#include <memory>
#include <optional>
#include <stdexcept>
#include <thread>

using oreslang::runtime::NativeActorGroup;
using oreslang::runtime::NativeActorRef;
using namespace std::chrono_literals;

static void check(bool v,const char* why) { if(!v) throw std::runtime_error(why); }
struct Token {
    std::atomic<unsigned>& drops;
    explicit Token(std::atomic<unsigned>& count):drops(count){}
    ~Token(){ ++drops; }
};
struct Payload {
    int id;
    std::unique_ptr<Token> token;
    Payload(int n,std::atomic<unsigned>& drops):id(n),token(std::make_unique<Token>(drops)){}
    Payload(Payload&&) noexcept=default;
    Payload(const Payload&)=delete;
};
using Inbox=oreslang::runtime::PriorityActorInbox<Payload>;

struct Trace {
    std::ofstream out;
    unsigned seq=0;
    explicit Trace(const std::filesystem::path& path):out(path) {
        out.exceptions(std::ios::badbit|std::ios::failbit);
    }
    void event(const NativeActorRef& a,const char* op,unsigned id=0) {
        out<<"resource-v1 "<<++seq<<" actor."<<a.actor_id()<<" "<<a.generation()
           <<" "<<op<<" "<<id<<"\n";
    }
};

static void one_incarnation(Trace& t,unsigned generation) {
    std::atomic<unsigned> stopped{0}, queued_drops{0}, active_drops{0};
    NativeActorGroup group(77001,1);
    auto actor=group.adopt(77001,77,generation,[&]{ ++stopped; });
    check(group.mark_ready(actor),"ready");
    auto finalizer=group.runtime_finalizer(actor);
    check(finalizer.matches(actor),"wrong finalizer");
    t.event(actor,"open");
    Inbox inbox({2,16},{2,16},{2,16},4);
    inbox.bind_target(actor);
    check(inbox.offer_to(actor,Inbox::Lane::Normal,Payload(1,queued_drops),8),"normal offer");
    check(actor.outstanding_resource_loans()==1,"queued loan");
    t.event(actor,"loan",1);
    check(inbox.offer_to(actor,Inbox::Lane::Urgent,Payload(2,active_drops),8),"urgent offer");
    check(actor.outstanding_resource_loans()==2,"two loans");
    t.event(actor,"loan",2);

    std::promise<void> entered, resume;
    auto entered_future=entered.get_future();
    auto resume_future=resume.get_future();
    std::optional<Inbox::Delivery> active;
    std::exception_ptr error;
    Inbox::Dispatch result=Inbox::Dispatch::Idle;
    std::thread worker([&]{
        try {
            result=inbox.dispatch_next(group,actor,[&](Inbox::Delivery& d){
                active.emplace(std::move(d));
                entered.set_value();
                resume_future.get();
            });
        } catch(...) { error=std::current_exception(); }
    });
    try {
        check(entered_future.wait_for(10s)==std::future_status::ready,"turn did not enter");
        check(active && active->value().id==2 && active->sequence()==2,"wrong active receipt");
        t.event(actor,"begin",1);
        group.close();
        t.event(actor,"stop");
        check(stopped==1,"stop request count");
        check(!finalizer.ready_for_actor_turn_quiescence(),"active turn reported quiet");
        check(!finalizer.ready_for_resource_reclamation(),"active turn reclaimable");
        check(!finalizer.finalized(),"finalized during active turn");
        bool early_cleanup_denied=false;
        try { (void)inbox.retire_queued_after_quiescence(finalizer,actor); }
        catch(const std::logic_error&) { early_cleanup_denied=true; }
        check(early_cleanup_denied,"queued cleanup before turn fence");
        check(actor.get_done().wait_for(0s)==std::future_status::timeout,"early DONE");
    } catch(...) {
        resume.set_value(); worker.join(); throw;
    }
    resume.set_value(); worker.join();
    if(error) std::rethrow_exception(error);
    check(result==Inbox::Dispatch::User,"not a real dispatched user turn");
    t.event(actor,"finish",1);
    check(finalizer.ready_for_actor_turn_quiescence(),"turn fence missing");
    t.event(actor,"turn_quiet");
    check(!finalizer.ready_for_resource_reclamation(),"loans falsely quiescent");
    check(!finalizer.finalized(),"premature finalized");
    check(queued_drops==0 && active_drops==0,"ownership lost before ACK");
    check(inbox.retire_queued_after_quiescence(finalizer,actor)==1,"queued discard count");
    check(queued_drops==1 && active_drops==0,"discard released wrong payload");
    check(actor.outstanding_resource_loans()==1,"queued release accounting");
    t.event(actor,"release",1);
    check(!finalizer.ready_for_resource_reclamation() && !finalizer.finalized(),"active loan ignored");
    check(actor.get_done().wait_for(0s)==std::future_status::timeout,"DONE before ACK");
    check(active->acknowledge_released(),"active receipt ACK");
    check(!active->acknowledge_released(),"duplicate ACK");
    check(active_drops==1 && queued_drops==1 && actor.outstanding_resource_loans()==0,"physical payload release");
    t.event(actor,"release",2);
    check(finalizer.ready_for_resource_reclamation(),"resource fence missing");
    check(finalizer.finalized() && !finalizer.finalized(),"finalization not one-shot");
    check(actor.get_done().wait_for(0s)==std::future_status::ready,"DONE absent");
    actor.get_done().get();
    t.event(actor,"reclaim");
    bool late=false;
    try { actor.retain_resource_loan(); } catch(const std::logic_error&) { late=true; }
    check(late,"terminal loan admission");
    inbox.close();
}
int main(int argc,char** argv) {
    check(argc==2,"expected output directory");
    const std::filesystem::path out(argv[1]);
    check(std::filesystem::create_directory(out),"output directory already exists");
    for(int i=0;i<16;++i) {
        Trace t(out/("resource-"+std::to_string(i)+".history"));
        one_incarnation(t,1);
        one_incarnation(t,2);
        check(t.seq==20,"incomplete witness");
        t.out.close();
    }
    std::cout<<"NATIVE_RESOURCE_HISTORIES=16\nNATIVE_RESOURCE_INCARNATIONS=32\n";
}
