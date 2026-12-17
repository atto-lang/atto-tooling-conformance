# Draft: Specify edit replay and native tooling conformance

Create shared end-to-end edit replay fixtures: initial source, ordered byte edits, expected syntax recovery, normalized semantic diagnostics, index facts and final formatted text. Pin compiler/grammar/tool versions and source bytes. Compare fresh and incremental output; distinguish syntax-only from compiler admission. Include Unicode, malformed source, stale document versions, cancellation, deletion, missing tool and bounded input. Record actual subprocess execution, not mocked protocol as end-to-end evidence. Coordinate with tooling protocol #5 and index #132; no duplicate compiler fixtures.

## Gate
Reconcile existing Atto and legacy work before implementation. Exact-head executed evidence required; no implementation or tests claimed.
