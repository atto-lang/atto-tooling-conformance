# Bounded issuer lifecycle reference

Two issuer slots, one unknown receipt, one cost and a boolean admission fence. Enrollment and revocation require disabled admission; revocation is irreversible across restart; only a currently enrolled issuer can settle, and terminal settlement is immutable. Run `node formal/issuer-revocation-reference.mjs`. Model-only: no cryptographic validation, actual SQL refinement, rollback protection, backend execution or liveness claims. Candidate external MCP registry #30 uses this policy. All compiler adapters remain unqualified.
