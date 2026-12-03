//! Resource witness validation assumes trustworthy, complete observations.
//! A release record represents an externally established physical fence;
//! this parser cannot authenticate or establish that fence.
use std::collections::{BTreeMap, BTreeSet};

#[derive(Clone, Copy, PartialEq, Eq)]
enum Phase { Open, Stopping, TurnQuiet, Reclaimed }
struct Actor {
    generation: u64,
    phase: Phase,
    turn: Option<u64>,
    last_turn: u64,
    last_loan: u64,
    loans: BTreeSet<u64>,
}

fn positive(s: &str) -> Option<u64> {
    let n = s.parse::<u64>().ok()?;
    (n > 0 && n.to_string() == s).then_some(n)
}

pub fn validate(input: &str) -> Result<String, String> {
    let mut actors = BTreeMap::<&str, Actor>::new();
    let mut seq = 0u64;
    for (i, line) in input.lines().enumerate() {
        let line = line.trim();
        if line.is_empty() || line.starts_with('#') { continue; }
        let fail = |m: &str| format!("line {}: {m}", i + 1);
        let fields: Vec<_> = line.split_ascii_whitespace().collect();
        let ["resource-v1", s, actor, generation, op, id] = fields.as_slice() else {
            return Err(fail("invalid resource witness row"));
        };
        let n = positive(s).ok_or_else(|| fail("invalid sequence"))?;
        if seq.checked_add(1) != Some(n) { return Err(fail("noncontiguous sequence")); }
        if actor.len() > 128 || !actor.bytes().all(|b| b.is_ascii_alphanumeric() || matches!(b,b'.'|b'_'|b'-')) {
            return Err(fail("invalid actor"));
        }
        let generation = positive(generation).ok_or_else(|| fail("invalid generation"))?;
        let id = if *id == "0" { 0 } else { positive(id).ok_or_else(|| fail("invalid identity"))? };
        if *op == "open" {
            if id != 0 || actors.get(actor).is_some_and(|a| a.phase != Phase::Reclaimed || generation <= a.generation) {
                return Err(fail("invalid incarnation open"));
            }
            actors.insert(actor, Actor {
                generation, phase: Phase::Open, turn: None, last_turn: 0, last_loan: 0, loans: BTreeSet::new(),
            });
        } else {
            let a = actors.get_mut(actor).ok_or_else(|| fail("unknown actor"))?;
            if a.generation != generation { return Err(fail("stale or future generation")); }
            match *op {
                "begin" if a.phase == Phase::Open && a.turn.is_none() && id > a.last_turn => {
                    a.turn = Some(id); a.last_turn = id;
                }
                "finish" if a.turn == Some(id) => { a.turn = None; }
                "loan" if a.phase == Phase::Open && a.loans.len() < 2 && id > a.last_loan => {
                    a.loans.insert(id); a.last_loan = id;
                }
                "release" if id != 0 && a.loans.remove(&id) => {}
                "stop" if id == 0 && a.phase == Phase::Open => { a.phase = Phase::Stopping; }
                "turn_quiet" if id == 0 && a.phase == Phase::Stopping && a.turn.is_none() => {
                    a.phase = Phase::TurnQuiet;
                }
                "reclaim" if id == 0 && a.phase == Phase::TurnQuiet && a.loans.is_empty() => {
                    a.phase = Phase::Reclaimed;
                }
                _ => return Err(fail("invalid resource transition")),
            }
        }
        seq = n;
    }
    if actors.is_empty() || actors.values().any(|a| a.phase != Phase::Reclaimed) {
        return Err("incomplete resource witness".into());
    }
    Ok(format!("valid resource v1: {seq} events\n"))
}

#[cfg(test)]
mod tests {
    use super::*;
    const VALID: &str = "resource-v1 1 a 1 open 0\nresource-v1 2 a 1 begin 1\nresource-v1 3 a 1 loan 1\nresource-v1 4 a 1 loan 2\nresource-v1 5 a 1 stop 0\nresource-v1 6 a 1 finish 1\nresource-v1 7 a 1 turn_quiet 0\nresource-v1 8 a 1 release 2\nresource-v1 9 a 1 release 1\nresource-v1 10 a 1 reclaim 0\n";
    #[test]
    fn quiescent_turn_still_has_loans() {
        assert_eq!(validate(VALID).unwrap(), "valid resource v1: 10 events\n");
        for (from,to) in [
            ("resource-v1 6 a 1 finish 1","resource-v1 6 a 1 turn_quiet 0"),
            ("resource-v1 8 a 1 release 2","resource-v1 8 a 1 reclaim 0"),
            ("resource-v1 9 a 1 release 1","resource-v1 9 a 1 release 2"),
            ("resource-v1 8 a 1 release 2","resource-v1 8 a 2 release 2"),
            ("resource-v1 8 a 1 release 2","resource-v1 8 b 1 release 2"),
            ("resource-v1 8 a 1 release 2","resource-v1 8 a 1 release_unverified 2"),
            ("resource-v1 4 a 1 loan 2","resource-v1 4 a 1 loan 1"),
            ("resource-v1 6 a 1 finish 1","resource-v1 6 a 1 loan 3"),
        ] { assert!(validate(&VALID.replace(from,to)).is_err(), "{from} -> {to}"); }
    }
    #[test]
    fn incarnation_and_no_reuse() {
        let reopened = format!("{VALID}resource-v1 11 a 2 open 0\nresource-v1 12 a 2 loan 1\nresource-v1 13 a 2 stop 0\nresource-v1 14 a 2 turn_quiet 0\nresource-v1 15 a 2 release 1\nresource-v1 16 a 2 reclaim 0\n");
        assert!(validate(&reopened).is_ok());
        assert!(validate(&reopened.replace("15 a 2 release","15 a 1 release")).is_err());
        assert!(validate(&reopened.replace("11 a 2 open","11 a 1 open")).is_err());
        let reused = "resource-v1 1 a 1 open 0\nresource-v1 2 a 1 loan 1\nresource-v1 3 a 1 release 1\nresource-v1 4 a 1 loan 1\n";
        assert!(validate(reused).unwrap_err().starts_with("line 4:"));
        let over = "resource-v1 1 a 1 open 0\nresource-v1 2 a 1 loan 1\nresource-v1 3 a 1 loan 2\nresource-v1 4 a 1 loan 3\n";
        assert!(validate(over).unwrap_err().starts_with("line 4:"));
    }
    #[test]
    fn incomplete_and_malformed_fail_closed() {
        for input in ["", "resource-v1 1 a 1 open 0", "resource-v1 2 a 1 open 0",
            "resource-v1 1 a 01 open 0", "resource-v1 1 a 18446744073709551616 open 0",
            "resource-v1 1 a 1 open 0 extra"] {
            assert!(validate(input).is_err(), "{input}");
        }
    }
}
