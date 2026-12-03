package dev.oreslang.runtime;

import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicLong;
import java.util.concurrent.atomic.AtomicReference;
import java.util.function.Supplier;

/** Host-only evidence from real LogicalActorProxyMailboxV1 calls, not a guest. */
public final class ProxyMailboxHistoryProbe {
    record Row(long id, long inv, long resp, String kind, String message, String outcome) {}
    static final class History {
        final AtomicLong endpoints = new AtomicLong();
        final AtomicLong ids = new AtomicLong();
        final List<Row> rows = java.util.Collections.synchronizedList(new ArrayList<>());
        String observe(String kind, String message, Supplier<String> call) {
            long id = ids.incrementAndGet();
            long inv = endpoints.incrementAndGet();
            String result = call.get();
            long resp = endpoints.incrementAndGet();
            rows.add(new Row(id, inv, resp, kind, message, result));
            return result;
        }
        void write(Path file, int capacity) throws Exception {
            check(rows.size() > 0 && rows.size() <= 8 && endpoints.get() == 2L * rows.size(),
                "incomplete history");
            var sorted = new ArrayList<>(rows);
            sorted.sort(Comparator.comparingLong(Row::id));
            StringBuilder out = new StringBuilder("mailbox-history-v1 proxy.1 1 ")
                .append(capacity).append(" 2\n");
            for (Row row : sorted) out.append("op ").append(row.id()).append(' ')
                .append(row.inv()).append(' ').append(row.resp()).append(' ')
                .append(row.kind()).append(' ').append(row.message()).append(' ')
                .append(row.outcome()).append('\n');
            Files.writeString(file, out);
        }
    }
    static void check(boolean ok, String why) {
        if (!ok) throw new AssertionError(why);
    }
    static String send(History h, LogicalActorProxyMailboxV1 m, int id) {
        return h.observe("send", Integer.toString(id), () -> {
            try {
                var e = m.admit(new byte[]{(byte) id});
                check(e.payload().length == 1 && Byte.toUnsignedInt(e.payload()[0]) == id,
                    "admission payload mismatch");
                return "ok";
            } catch (IllegalStateException e) {
                return switch (e.getMessage()) {
                    case "logical proxy mailbox is closed" -> "closed";
                    case "logical proxy mailbox message capacity exhausted" -> "full";
                    default -> throw e;
                };
            }
        });
    }
    static String begin(History h, LogicalActorProxyMailboxV1 m) {
        return h.observe("begin", "-", () -> {
            var e = m.pollDispatch();
            if (e == null) return "denied";
            byte[] payload = e.payload();
            check(payload.length == 1, "unexpected payload");
            return "begin:" + Byte.toUnsignedInt(payload[0]);
        });
    }
    static void retire(History h, LogicalActorProxyMailboxV1 m, int id, long sequence) {
        h.observe("retire", Integer.toString(id), () -> {
            m.complete(sequence);
            return "ok";
        });
    }
    static void close(History h, LogicalActorProxyMailboxV1 m) {
        h.observe("abrupt", "-", () -> {
            m.close();
            return "ok";
        });
    }
    static void fifo(Path out) throws Exception {
        History h = new History();
        try (var m = new LogicalActorProxyMailboxV1(2, 1, 2)) {
            check(send(h,m,11).equals("ok"), "first admission");
            check(send(h,m,12).equals("ok"), "second admission");
            check(send(h,m,13).equals("full"), "capacity rejection");
            check(begin(h,m).equals("begin:11"), "FIFO first");
            check(begin(h,m).equals("begin:12"), "FIFO second");
            retire(h,m,12,2);
            retire(h,m,11,1);
            check(m.snapshot().retainedMessages() == 0 && m.snapshot().completionWatermark() == 2,
                "retirement accounting");
            close(h,m);
            h.write(out.resolve("fifo.history"),2);
        }
    }
    static void race(Path out, int round) throws Exception {
        History h = new History();
        try (var m = new LogicalActorProxyMailboxV1(1,1,1)) {
            CountDownLatch ready = new CountDownLatch(3), start = new CountDownLatch(1);
            AtomicReference<Throwable> error = new AtomicReference<>();
            Runnable[] operations = {() -> send(h,m,21), () -> send(h,m,22), () -> close(h,m)};
            Thread[] threads = new Thread[3];
            for (int i=0; i<3; i++) {
                Runnable operation = operations[i];
                threads[i] = new Thread(() -> {
                    try {
                        ready.countDown();
                        check(start.await(10,TimeUnit.SECONDS),"start timeout");
                        operation.run();
                    } catch (Throwable t) { error.compareAndSet(null,t); }
                });
                threads[i].setDaemon(true);
                threads[i].start();
            }
            try { check(ready.await(10,TimeUnit.SECONDS),"ready timeout"); }
            finally { start.countDown(); }
            for (Thread t : threads) {
                t.join(10000);
                check(!t.isAlive(),"worker timeout");
            }
            if (error.get()!=null) throw new AssertionError("runtime call failed",error.get());
            check(send(h,m,23).equals("closed"),"post-close send accepted");
            check(m.snapshot().closed() && m.snapshot().retainedMessages()==0,
                "closed mailbox leaked credits");
            h.write(out.resolve(String.format("race-%03d.history",round)),1);
        }
    }
    public static void main(String[] args) throws Exception {
        check(args.length==1,"expected output directory");
        Path out=Path.of(args[0]);
        Files.createDirectory(out);
        fifo(out);
        for(int i=0;i<64;i++) race(out,i);
        System.out.println("JAVA_PROXY_MAILBOX_HISTORIES=65");
    }
}
