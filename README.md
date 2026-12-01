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
