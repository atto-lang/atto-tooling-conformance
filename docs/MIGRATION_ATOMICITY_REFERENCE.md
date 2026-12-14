# Atomic migration reference

Run `node formal/migration-atomicity-reference.mjs`. The finite model separates tentative DDL, recovery and verification from durable publication. It covers v1/v2 predecessor scope, uncertain and overrun receipts, identity preservation and crash before commit. No quota reset, admission enable or partially published migration is allowed. This abstracts atomic commit rather than proving SQLite or a filesystem; real subprocess tests are separate. No compiler/backend qualification is claimed.
