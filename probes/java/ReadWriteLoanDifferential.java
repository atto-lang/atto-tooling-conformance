package dev.oreslang.runtime;

import java.io.BufferedReader;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.StringJoiner;

public final class ReadWriteLoanDifferential {
    static int flag(boolean b) { return b ? 1 : 0; }
    static String observation(ActorReadWriteLoans a, Object[] owners,
        ActorReadWriteLoans.Ticket[] latest, ActorReadWriteLoans.Ticket[] first, boolean closed) {
        var s = new StringJoiner(",");
        s.add(Integer.toString(a.activeCount())).add(Integer.toString(a.readerCount()))
         .add(Integer.toString(flag(a.hasWriter()))).add(Integer.toString(flag(closed)));
        for (var tickets : new ActorReadWriteLoans.Ticket[][]{latest, first})
            for (var t : tickets)
                for (Object owner : owners)
                    s.add(Integer.toString(flag(t != null && t.heldBy(owner))));
        return s.toString();
    }
    static void replay(String[] fields) {
        String ops = fields[0];
        if (ops.length()!=5 || fields.length!=6) throw new AssertionError("bad vector");
        var owners = new Object[]{new Object(),new Object()};
        var latest = new ActorReadWriteLoans.Ticket[2];
        var first = new ActorReadWriteLoans.Ticket[2];
        boolean closed=false;
        try (var a = new ActorReadWriteLoans()) {
            for (int step=0;step<5;step++) {
                int op=ops.charAt(step)-'0', owner=op%2;
                String result;
                if (op>=0 && op<4) {
                    try {
                        var t=op<2?a.tryRead(owners[owner]):a.tryWrite(owners[owner]);
                        if(t==null) result="busy";
                        else {
                            latest[owner]=t;
                            if(first[owner]==null) first[owner]=t;
                            result="ok:"+t.epoch()+":"+flag(t.writable());
                        }
                    } catch(IllegalStateException e) {
                        result=switch(e.getMessage()) {
                            case "actor state loans closed" -> "closed";
                            case "actor handler already owns a state loan" -> "duplicate";
                            default -> throw e;
                        };
                    }
                } else if(op==6) {
                    a.close(); closed=true; result="closed_now";
                } else if(op>=4 && op<=8) {
                    var t=op<6?latest[owner]:first[op-7];
                    if(t==null) result="no_ticket";
                    else {t.close();result="close_ticket";}
                } else throw new AssertionError("bad op");
                String actual=result+"|"+observation(a,owners,latest,first,closed);
                if(!actual.equals(fields[step+1]))
                    throw new AssertionError("RW_LOAN_MISMATCH "+ops+" step "+step+
                        " expected "+fields[step+1]+" got "+actual);
            }
            // Cleanup is outside the compared prefix; verify no outstanding tickets.
            for(var t:latest) if(t!=null)t.close();
            if(a.activeCount()!=0 || a.readerCount()!=0 || a.hasWriter())
                throw new AssertionError("cleanup leaked live loan");
        }
    }
    public static void main(String[] args) throws Exception {
        if(args.length!=1)throw new IllegalArgumentException("expected vector file");
        int count=0;
        try(BufferedReader reader=Files.newBufferedReader(Path.of(args[0]))) {
            String line;
            while((line=reader.readLine())!=null) {
                String[] fields=line.split(" ",-1);
                String expected=String.format("%5s",Integer.toString(count,9)).replace(' ','0');
                if(count>=59049 || !fields[0].equals(expected))throw new AssertionError("vector order/count");
                replay(fields);count++;
            }
        }
        if(count!=59049)throw new AssertionError("missing vectors");
        System.out.println("JAVA_RW_LOAN_HISTORIES=59049");
        System.out.println("JAVA_RW_LOAN_TRANSITIONS=295245");
    }
}
