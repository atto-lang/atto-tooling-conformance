# Compare normalized actor fixtures

Compare reference and candidate event streams after normalizing stream-local IDs. Preserve event order, actor, kind, tick and causal position.

## Input

Separate streams with one line containing `---`. Event rows use `v1 TICK ID ACTOR KIND CAUSE`, with a previous event ID or `-` as cause.

## Run

```sh
cargo run --locked < examples/input.txt
```

Expected stdout:

```text
equivalent: 2 events
```

Run the tests with `cargo test --locked`.

## Current scope

The checked-in example uses synthetic streams. Passing it does not establish parity for a compiler backend.

## Input limits

Standard input is limited to 1 MiB.

## Repository-specific AI execution handoff (proposed)

### Scope and ownership

Own conformance orchestration and evidence normalization, not compiler implementations. Existing synthetic event comparison is a narrow oracle.

### Architecture and integration

Proposed fixture manifests, adapters, oracle and receipt modules; coordinate with protocol #4/#5, core tooling, atto-platform-conformance and compiler parity. Existing Java #17 and LLVM #18 are separate candidate execution gates. Proposed paths are not assertions about the current tree. Inspect existing source and reuse existing code before introducing new modules.

### Phased delivery

- [ ] Pin canonical fixture and source identities.
- [ ] Validate edit replay and reject stale or incomplete revisions.
- [ ] Qualify native fact extraction and negative controls.
- [ ] Execute generated guests per applicable backend.
- [ ] Publish scoped receipts and fail closed on absent evidence.

### Acceptance and verification

Check normalized ID renaming preserves order, actors, ticks and causal positions; reject malformed or changed causes. Real source/compiler/guest receipts cannot be replaced with synthetic replay. Preserve distinct Java and LLVM fixture scopes.

Run applicable locked Rust tests, formatting and strict lint checks; record actual commands, toolchain, exact head/tree, test counts, negative controls and results. Record compiler parity separately for Java, Rust, LLVM, .NET, Cranelift, Wasm, JS, Forge and Wasmtime when applicable. Use [atto-spec](https://github.com/atto-lang/atto-spec), [compiler parity](https://github.com/atto-lang/atto-compilers-parity-testing) and [platform conformance](https://github.com/atto-lang/atto-platform-conformance). Host tests, bounded models, solver proofs and compiled guest tests are different evidence classes. UNKNOWN and zero-step CI are not PASS.

### AI agent instructions

Read [organization AGENTS.md](https://github.com/atto-lang/.github/blob/main/AGENTS.md) and local instructions; inspect current main and competing/legacy PRs. Stack dependent work, resolve conflicts semantically, and requalify changed trees. Use scoped draft PRs with evidence and explicit blockers. Alternate private CI requires independently authorized exact source/destination transfer and verified tree identity, never cross-org credentials. Do not bypass review or branch protections. Update this plan with exact evidence and next smallest independently testable slice.
