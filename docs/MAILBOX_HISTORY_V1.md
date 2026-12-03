# Mailbox history v1: bounded observed-history replay

This is an explicit profile for one actor incarnation, initially empty and open. It is not a trace provenance verifier or a complete actor lifecycle contract.

Run: cargo run --locked -- --mailbox-history-v1

Input (UTF-8, maximum 1 MiB):
```
mailbox-history-v1 worker.1 1 1 2
op 1 1 4 send 1 ok
op 2 2 3 graceful - ok
op 3 5 6 send 2 closed
```

Header fields: actor ID, generation, queue capacity, active-receive limit. IDs and generation are canonical positive u64 decimals; capacity and active limit are 1..8. Each complete operation row contains operation ID, invocation index, response index, kind, message ID or -, observed result. Operation IDs are unique. Endpoint indices must be exactly 1..2N, each used once; invocation precedes response. Rows may be unordered. Blank lines and full-line # comments are allowed. At most eight complete operations; larger windows are explicitly unsupported, never certified.

| Operation | Message | Results |
|---|---|---|
| send | positive ID | ok, full, closed, duplicate |
| begin | - | begin:ID, denied |
| retire | positive ID | ok, denied |
| graceful | - | ok, denied |
| abrupt | - | ok, denied |

Send checks closed, duplicate, capacity in that order. IDs cannot be reused within an incarnation after successful admission. FIFO begins transfer a queued ID to active, bounded by the header limit. Graceful closes admission while allowing queue drain. Abrupt closes admission and drops queued messages, not active receives. Retire requires an active ID. No reopen, cancellation, reservations, loans, or actor-to-actor ordering in this profile.

Output: LINEARIZABLE: followed by one deterministic witness ordering of operation IDs (exit 0). NONLINEARIZABLE (exit 2) means no serialization in the complete finite search matches the supplied results while respecting response-before-invocation order. INVALID_HISTORY (exit 2) means malformed or unsupported evidence; it is not a semantic failure. At eight operations the full unconstrained permutation tree has fewer than 110,000 nodes, so no timeout or heuristic cutoff is used.

The producer must bind the actor identity, generation, actual runtime/guest artifact and capture completeness to a trusted receipt. Endpoint indices are total-order observation positions, not wall-clock timestamps. Gaps or duplicate endpoints are rejected, but a dishonest producer can omit operations and renumber them: neither this validator nor an accepted witness proves authenticity. Do not split an arbitrary trace into empty-start windows; a future state handoff protocol is needed. This is an offline checker, not instrumentation or actual backend parity certification.

Qualification: Rust tests cover positive/negative overlapping sends and shutdown, FIFO, duplicate admission, active retirement, malformed evidence, bound rejection, and all 810 reference histories from the independent finite JavaScript oracle (#6). The 294 legal / 516 illegal aggregate is a regression cross-check, not per-history differential equivalence. Runtime witness production remains open.
