package dev.oreslang.runtime;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.Timeout;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicReference;
import static org.junit.jupiter.api.Assertions.*;

@Timeout(120)
final class ResourceFenceWitnessTest {
    static final class Witness {
        private final List<String> rows = new ArrayList<>();
        synchronized void event(ActorRuntime.ActorRef<?> actor, String op, long id) {
            rows.add("resource-v1 " + (rows.size()+1) + " actor." + actor.id().value()
                    + " " + actor.generation() + " " + op + " " + id);
        }
        synchronized void write(Path path) throws Exception {
            assertEquals(10, rows.size());
            Files.write(path, rows);
        }
    }

    @Test
    void actualPrivateActorArenaWaitsForTwoPhysicalIoLoanReceipts() throws Exception {
        Path out = Path.of(System.getProperty("atto.resource.witness.dir"));
        Files.createDirectory(out);
        for (int i = 0; i < 8; i++) runOne(out.resolve("java-resource-" + i + ".history"));
    }

    private static void runOne(Path output) throws Exception {
        var witness = new Witness();
        var first = new AtomicReference<AsyncNativeIo.IoLoan>();
        var second = new AtomicReference<AsyncNativeIo.IoLoan>();
        var arena = new AtomicReference<ActorRuntime.PrivateLinearArena>();
        var held = new CountDownLatch(1);
        var releaseTurn = new CountDownLatch(1);
        var gateObserved = new CountDownLatch(1);
        var problem = new AtomicReference<Throwable>();
        try (var io = new AsyncNativeIo(4); var runtime = new ActorRuntime()) {
            AutoCloseable resource = () -> {};
            io.register(resource);
            runtime.setNativeIoLoanRetirementGate(id -> {
                boolean retired = io.actorPhysicallyRetired(id);
                if (!retired && io.outstandingActorOperations(id) == 2) gateObserved.countDown();
                return retired;
            });
            io.setActorLoanRetiredListener(runtime::onNativeIoLoanRetired);
            var actor = runtime.<Integer>spawnPrivateTrusted(factory -> (message, context) -> {
                try {
                    var self = context.self();
                    witness.event(self, "begin", 1);
                    var owned = context.privateMemory().orElseThrow().allocateLinearArena(1024, 8);
                    long h = owned.allocateOwned(16);
                    assertNotEquals(0L, h);
                    assertTrue(owned.putLong(h, 0, 42));
                    arena.set(owned);
                    first.set(io.borrow(resource));
                    witness.event(self, "loan", first.get().identity().loanGeneration());
                    second.set(io.borrow(resource));
                    witness.event(self, "loan", second.get().identity().loanGeneration());
                    assertEquals(2, io.outstandingActorOperations(self.id()));
                    self.stop(); // Inside the actual actor turn: nonblocking self STOP.
                    witness.event(self, "stop", 0);
                    held.countDown();
                    assertTrue(releaseTurn.await(10, TimeUnit.SECONDS), "host failed to release turn");
                } catch (Throwable t) {
                    problem.set(t);
                    held.countDown();
                }
            });
            boolean firstClosed = false, secondClosed = false;
            try {
                actor.ready().get(5, TimeUnit.SECONDS);
                witness.event(actor, "open", 0);
                actor.send(1);
                assertTrue(held.await(5, TimeUnit.SECONDS));
                assertNull(problem.get());
                var a = first.get();
                var b = second.get();
                assertNotNull(a);
                assertNotNull(b);
                assertEquals(actor.id(), a.identity().actorId());
                assertEquals(actor.id(), b.identity().actorId());
                assertTrue(a.identity().loanGeneration() < b.identity().loanGeneration());
                assertFalse(actor.done().isDone());
                assertFalse(actor.awaitTermination(0, TimeUnit.NANOSECONDS));
                assertFalse(arena.get().closed());
                assertFalse(actor.tryClaimCleanRetirement(actor.address()));
                assertEquals(1L, gateObserved.getCount(), "gate reached before physical turn exit");
                releaseTurn.countDown();
                assertTrue(gateObserved.await(5, TimeUnit.SECONDS),
                        "real finalization reached native I/O gate only after turn retirement");
                assertNull(problem.get());
                witness.event(actor, "finish", 1);
                witness.event(actor, "turn_quiet", 0);
                assertFalse(actor.done().isDone());
                assertFalse(arena.get().closed());
                b.close();
                secondClosed = true;
                witness.event(actor, "release", b.identity().loanGeneration());
                assertThrows(IllegalStateException.class, b::close);
                assertEquals(1, io.outstandingActorOperations(actor.id()));
                assertFalse(actor.awaitTermination(0, TimeUnit.NANOSECONDS));
                assertFalse(arena.get().closed());
                a.close();
                firstClosed = true;
                witness.event(actor, "release", a.identity().loanGeneration());
                assertTrue(actor.awaitTermination(5, TimeUnit.SECONDS));
                assertTrue(actor.done().isDone());
                assertTrue(io.actorPhysicallyRetired(actor.id()));
                assertTrue(arena.get().closed(), "private arena must be detached");
                assertThrows(IllegalStateException.class, () -> arena.get().allocate(8));
                var address = actor.address();
                var wrong = new ActorRuntime.ActorAddress(address.runtimeId(), address.actorId(),
                        address.generation() == Long.MAX_VALUE ? address.generation()-1 : address.generation()+1,
                        address.kind(), address.transport());
                assertFalse(actor.tryClaimCleanRetirement(wrong));
                assertTrue(actor.tryClaimCleanRetirement(address));
                assertFalse(actor.tryClaimCleanRetirement(address));
                witness.event(actor, "reclaim", 0);
                witness.write(output);
            } finally {
                releaseTurn.countDown();
                // On test failure, let the actual carrier finish before releasing any
                // partially acquired receipt; the outer test timeout bounds this path.
                held.await(10, TimeUnit.SECONDS);
                if (!secondClosed && second.get() != null) second.get().close();
                if (!firstClosed && first.get() != null) first.get().close();
            }
        }
    }
}
