package dev.oreslang.runtime;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicLong;
import java.util.concurrent.atomic.AtomicReference;

public final class ConcurrentReadWriteLoanProbe {
    record Op(int id,long inv,long resp,String outcome) {}
    static void check(boolean b,String why) { if(!b) throw new AssertionError(why); }
    static void waitFor(CountDownLatch l) throws InterruptedException {
        check(l.await(10,TimeUnit.SECONDS),"latch timeout");
    }
    static String race(int round,int mode) throws Exception {
        var clock=new AtomicLong();
        var ready=new CountDownLatch(3);
        var start=new CountDownLatch(1);
        var failure=new AtomicReference<Throwable>();
        var owners=new Object[]{new Object(),new Object()};
        var tickets=new ActorReadWriteLoans.Ticket[2];
        var ops=new Op[3];
        var threads=new Thread[3];
        try(var arbiter=new ActorReadWriteLoans()) {
            for(int i=0;i<3;i++) {
                final int id=i;
                threads[i]=Thread.ofPlatform().daemon().start(()->{
                    try {
                        ready.countDown();waitFor(start);
                        long inv=clock.incrementAndGet();
                        String outcome;
                        if(id==2) {
                            arbiter.close();outcome="sealed";
                        } else {
                            boolean write=(mode&(1<<id))!=0;
                            try {
                                var t=write?arbiter.tryWrite(owners[id]):arbiter.tryRead(owners[id]);
                                tickets[id]=t;
                                outcome=t==null?"busy":"ok:"+t.epoch();
                            } catch(IllegalStateException e) {
                                if(!"actor state loans closed".equals(e.getMessage()))throw e;
                                outcome="closed";
                            }
                        }
                        ops[id]=new Op(id,inv,clock.incrementAndGet(),outcome);
                    } catch(Throwable t){failure.compareAndSet(null,t);}
                });
            }
            try {waitFor(ready);}finally{start.countDown();}
            for(var thread:threads){thread.join(10_000);check(!thread.isAlive(),"join timeout");}
            if(failure.get()!=null)throw new AssertionError("worker failed",failure.get());
            int count=0,readers=0,writers=0;
            for(int i=0;i<2;i++)if(tickets[i]!=null){
                count++;
                if(tickets[i].writable())writers++;else readers++;
                check(!tickets[i].heldBy(owners[i])&&!tickets[i].heldBy(owners[1-i]),"sealed ticket still valid");
            }
            check(arbiter.activeCount()==count&&arbiter.readerCount()==readers&&arbiter.hasWriter()==(writers==1),"retained ticket accounting");
            check(writers<=1&&(writers==0||readers==0),"exclusion violation");
            StringBuilder row=new StringBuilder().append(round).append(' ').append(mode);
            for(var op:ops)row.append(' ').append(op.id()).append(':').append(op.inv()).append(':').append(op.resp()).append(':').append(op.outcome());
            row.append(' ').append(arbiter.activeCount()).append(':').append(arbiter.readerCount()).append(':').append(arbiter.hasWriter()?1:0);
            for(var t:tickets)if(t!=null){t.close();t.close();}
            check(arbiter.activeCount()==0&&arbiter.readerCount()==0&&!arbiter.hasWriter(),"cleanup not quiescent");
            return row.toString();
        }
    }
    static void handoff() throws Exception {
        try(var a=new ActorReadWriteLoans()){
            Object owner=new Object(),other=new Object();
            var read=a.tryRead(owner);
            check(read!=null&&a.tryWrite(other)==null,"live read excludes write");
            var failure=new AtomicReference<Throwable>();
            var releaser=Thread.ofPlatform().daemon().start(()->{
                try{check(read.heldBy(owner),"logical owner lost on carrier migration");read.close();}
                catch(Throwable e){failure.set(e);}
            });
            releaser.join(10_000);check(!releaser.isAlive(),"handoff timeout");
            if(failure.get()!=null)throw new AssertionError(failure.get());
            var replacement=a.tryWrite(owner);
            check(replacement!=null&&replacement.epoch()>read.epoch(),"write not reissued");
            read.close();
            check(replacement.heldBy(owner)&&a.hasWriter()&&a.activeCount()==1,"stale close retired replacement");
            a.close();
            check(!replacement.heldBy(owner)&&a.activeCount()==1,"revocation erased live ticket");
            replacement.close();
            check(a.activeCount()==0&&!a.hasWriter(),"release failed");
        }
    }
    public static void main(String[] args)throws Exception{
        check(args.length==1,"expected output path");
        var rows=new ArrayList<String>();
        for(int i=0;i<256;i++)rows.add(race(i,i%4));
        for(int i=0;i<64;i++)handoff();
        Files.write(Path.of(args[0]),rows);
        System.out.println("JAVA_RW_CONCURRENT_HISTORIES=256");
        System.out.println("JAVA_RW_CARRIER_HANDOFFS=64");
    }
}
