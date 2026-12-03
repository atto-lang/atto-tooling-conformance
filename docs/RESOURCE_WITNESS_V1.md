# Resource witness v1 — generation-bound reclamation

Run cargo run --locked -- --resource-v1. Input is complete, globally ordered UTF-8 evidence, bounded by the CLI's existing 1 MiB input limit. Rows:

resource-v1 SEQ ACTOR GENERATION OP ID

SEQ starts at 1 and is contiguous; actor names are ASCII alphanumeric/dot/underscore/hyphen, at most 128 bytes. Generation, turn and loan identities are canonical positive u64 values. ID=0 is reserved for lifecycle operations. Each actor incarnation begins empty and open. Reopening requires previous reclamation and strictly increasing generation. Turn and loan IDs are independently strictly increasing on admission; no same-generation reuse. A maximum of one live turn and two simultaneous resource loans is supported.

| OP | Preconditions / result |
|---|---|
| open 0 | new actor or reclaimed older generation |
| begin ID | open, no active turn, fresh turn identity |
| finish ID | matching active turn; can finish after stop |
| loan ID | open, fewer than two loans, fresh loan identity |
| release ID | matching outstanding loan in current generation |
| stop 0 | open -> stopping; does not refund loans |
| turn_quiet 0 | stopping with no active turn; loans may remain |
| reclaim 0 | turn_quiet and no outstanding loans |

Every actor must be reclaimed at EOF; malformed, incomplete, stale or duplicate evidence is rejected. A release observation asserts an externally established physical ownership fence. **This validator cannot authenticate a producer, independently establish a physical fence, or prove that a producer did not omit events.** Logical completion, actor turn quiescence, and physical resource reclamation are distinct. The profile does not model queued work, concurrent turns, cancellation, child actors, loan transfer, device completion, real scheduler instrumentation, or liveness. Shutdown disallows new loans even within an already-active turn; this is a deliberately restrictive profile, not a universal language rule.

The QF_LIA proof formal/resource-quiescence.smt2 proves one-step inductive safety for one actor slot with two live loan slots and nonwrapping mathematical IDs. Release authentication is a modeled Boolean prerequisite, not a cryptographic check. Actor identity and turn completion are assumed by that abstract relation; the Rust witness separately checks actor/generation and turn identity. Seven UNSAT obligations, three SAT guard-omission witnesses, one SAT turn-quiescence/nonzero-loan control. Local libz3 execution confirmed exact output, blob c4427d0f33a2677beb30ff3c0fbf720b0854c107. Actual Rust and hosted proof execution require CI evidence. Next: actual backend resource-fence producers and trusted receipt provenance.
