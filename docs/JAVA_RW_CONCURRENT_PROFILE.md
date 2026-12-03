# Concurrent read/write loan evidence profile

Actual Java ActorReadWriteLoans pinned to commit 99c065de1717cbe485a36749371e5eabc6300d5b / blob 4a1d9063d7894a72233e9fc4d755acbfd8d91fb7. Each fresh-instance race invokes two distinct logical owners' read or write admissions and one close on three platform threads. All four read/write combinations receive 64 trials each. Atomic invocation/response counters bracket actual API calls. Tickets remain live until all calls join. The driver observes retained counts, rejects all post-seal views, closes each actual ticket twice and checks zero remaining loans.

A separate JS checker enumerates all six serial orders consistent with observed real-time precedence, requiring exact admission outcomes, epoch allocation and actual retained reader/writer counts. A mutated observed state must fail. 64 additional controlled cross-carrier releases check logical identity, increasing epochs, stale close isolation, revocation and cleanup.

Bounded only: three complete concurrent calls per observed history, no concurrent release in the races, no arbitrary interleaving proof, no fairness or compiler-level suspension/borrow safety. Carrier handoff is not Atto guest await/select. Close does not imply physical resource quiescence until actual tickets retire. No production changes; execution pending.
