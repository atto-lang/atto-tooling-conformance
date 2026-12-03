# Lifecycle trace witness v2 (ATTO-061/062)

Opt-in: `cargo run --locked -- --lifecycle-v2 < trace.txt`. The no-argument v1 comparator is unchanged. Each non-comment row contains exactly:

```text
v2 SEQ ACTOR GENERATION EVENT OP
```

SEQ starts at 1 and increases by exactly 1 globally. GENERATION and receive EVENT are positive u64; EVENT 0 denotes lifecycle operations. Actor identifiers contain ASCII alphanumeric, dot, underscore or hyphen, at most 128 bytes. Per-incarnation receive IDs strictly increase on begin. New incarnations require prior reclamation and a strictly greater generation. Wrapping and same-generation reopen fail closed.

| Operation | Admitted transition |
|---|---|
| open (0) | unseen or reclaimed actor to idle, new generation |
| begin (fresh ID) | idle, not stopping, to running |
| suspend/resume | running to suspended / suspended to running, same event |
| cancel | running or suspended to cancelling, no retirement |
| finish | running to idle, same event |
| cancel_retire | cancelling to idle, same event |
| stop (0) | close admission, current receive remains live |
| done (0) | stopped idle to done |
| reclaim (0) | done to reclaimed |

Example:

```text
v2 1 counter 1 0 open
v2 2 counter 1 1 begin
v2 3 counter 1 1 suspend
v2 4 counter 1 0 stop
v2 5 counter 1 1 cancel
v2 6 counter 1 1 cancel_retire
v2 7 counter 1 0 done
v2 8 counter 1 0 reclaim
```

Expected: `valid lifecycle v2: 8 events`. Invalid input exits 2. CLI retains the 1 MiB input bound. Empty or incomplete traces, unknown operations, incorrect generations, incorrect outstanding IDs, duplicate retirement, post-stop begin, premature done and reclaim are rejected. Every actor must be reclaimed at EOF.

## Scope and evidence

Single outstanding receive per actor. Graceful stop permits drain/resume; cancellation requests do not physically retire the receive. This profile does NOT model concurrent receives, abrupt STOP queue discard, pending admission, loans, child lifetimes, scheduler liveness, or authenticated producer provenance. A forged but internally consistent trace can pass. Producer authenticity, complete observation and a trustworthy total order are prerequisites. No actual backend runtime is certified.

Independent V8 reference exploration: 10 reachable phase/stop states, 90 state-operation pairs, 19 admitted and 71 rejected, with four targeted forbidden-transition checks (premature done after suspend/cancel, post-stop begin, premature reclaim). Rust tests assert a finite admission table and invariants as well as parser, incarnation and cross-actor cases. The reference exploration is not execution of Rust. The existing generation SMT proof remains separate. Next: qualify the exact Rust head, emit authenticated versioned witnesses from a real compiler/runtime and check its traces against this narrow independent reference.
