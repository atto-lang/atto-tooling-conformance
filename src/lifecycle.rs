//! Opt-in complete lifecycle witness validator, not runtime certification.
use std::collections::BTreeMap;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum Phase {
    Idle,
    Running(u64),
    Suspended(u64),
    Cancelling(u64),
    Done,
    Reclaimed,
}

#[derive(Clone, Copy)]
struct Actor {
    generation: u64,
    last_event: u64,
    stopping: bool,
    phase: Phase,
}

fn positive(s: &str) -> Option<u64> {
    if s.is_empty() || !s.bytes().all(|b| b.is_ascii_digit()) {
        return None;
    }
    s.parse::<u64>().ok().filter(|n| *n > 0)
}

fn transition(a: Actor, event: u64, op: &str) -> Option<Actor> {
    use Phase::*;
    let mut n = a;
    match (op, a.phase, event) {
        ("begin", Idle, id) if !a.stopping && id > a.last_event => {
            n.last_event = id;
            n.phase = Running(id);
        }
        ("suspend", Running(id), e) if id == e => n.phase = Suspended(id),
        ("resume", Suspended(id), e) if id == e => n.phase = Running(id),
        ("cancel", Running(id) | Suspended(id), e) if id == e => n.phase = Cancelling(id),
        ("finish", Running(id), e) if id == e => n.phase = Idle,
        ("cancel_retire", Cancelling(id), e) if id == e => n.phase = Idle,
        ("stop", Idle | Running(_) | Suspended(_) | Cancelling(_), 0) if !a.stopping => {
            n.stopping = true;
        }
        ("done", Idle, 0) if a.stopping => n.phase = Done,
        ("reclaim", Done, 0) => n.phase = Reclaimed,
        _ => return None,
    }
    Some(n)
}

pub fn validate(input: &str) -> Result<String, String> {
    let mut actors = BTreeMap::<&str, Actor>::new();
    let mut seq = 0u64;
    for (i, line) in input.lines().enumerate() {
        let line = line.trim();
        if line.is_empty() || line.starts_with('#') {
            continue;
        }
        let fail = |msg: &str| format!("line {}: {}", i + 1, msg);
        let mut f = line.split_ascii_whitespace();
        let (Some("v2"), Some(s), Some(actor), Some(g), Some(e), Some(op), None) =
            (f.next(), f.next(), f.next(), f.next(), f.next(), f.next(), f.next())
        else {
            return Err(fail("invalid v2 record"));
        };
        let n = positive(s).ok_or_else(|| fail("invalid sequence"))?;
        if seq.checked_add(1) != Some(n) {
            return Err(fail("noncontiguous sequence"));
        }
        if actor.len() > 128 || !actor.bytes().all(|b|
            b.is_ascii_alphanumeric() || matches!(b, b'.' | b'_' | b'-')) {
            return Err(fail("invalid actor identity"));
        }
        let generation = positive(g).ok_or_else(|| fail("invalid generation"))?;
        let event = if e == "0" { 0 } else {
            positive(e).ok_or_else(|| fail("invalid event identity"))?
        };
        if op == "open" {
            if event != 0 || actors.get(actor).is_some_and(|a|
                a.phase != Phase::Reclaimed || generation <= a.generation) {
                return Err(fail("invalid incarnation open"));
            }
            actors.insert(actor, Actor {
                generation, last_event: 0, stopping: false, phase: Phase::Idle,
            });
        } else {
            let a = actors.get_mut(actor).ok_or_else(|| fail("unknown actor"))?;
            if a.generation != generation {
                return Err(fail("stale or future generation"));
            }
            *a = transition(*a, event, op).ok_or_else(|| fail("invalid lifecycle transition"))?;
        }
        seq = n;
    }
    if actors.is_empty() || actors.values().any(|a| a.phase != Phase::Reclaimed) {
        return Err("incomplete trace: every opened actor must be reclaimed".into());
    }
    Ok(format!("valid lifecycle v2: {seq} events\n"))
}

#[cfg(test)]
mod tests {
    use super::*;
    type Op = (&'static str, u64, u64, &'static str);
    fn trace(ops: &[Op]) -> String {
        ops.iter().enumerate().map(|(i, (a, g, e, op))|
            format!("v2 {} {a} {g} {e} {op}\n", i + 1)
        ).collect::<Vec<_>>().join("")
    }
    #[test]
    fn cancel_shutdown_reopen() {
        let t = trace(&[
            ("a",1,0,"open"), ("a",1,1,"begin"), ("a",1,1,"suspend"),
            ("a",1,0,"stop"), ("a",1,1,"cancel"), ("a",1,1,"cancel_retire"),
            ("a",1,0,"done"), ("a",1,0,"reclaim"), ("a",2,0,"open"),
            ("a",2,1,"begin"), ("a",2,1,"finish"), ("a",2,0,"stop"),
            ("a",2,0,"done"), ("a",2,0,"reclaim"),
        ]);
        assert_eq!(validate(&t).unwrap(), "valid lifecycle v2: 14 events\n");
    }
    #[test]
    fn graceful_stop_two_actors() {
        assert!(validate(&trace(&[
            ("a",1,0,"open"), ("b",1,0,"open"), ("a",1,1,"begin"),
            ("b",1,1,"begin"), ("a",1,1,"suspend"), ("a",1,0,"stop"),
            ("b",1,1,"finish"), ("a",1,1,"resume"), ("a",1,1,"finish"),
            ("a",1,0,"done"), ("a",1,0,"reclaim"), ("b",1,0,"stop"),
            ("b",1,0,"done"), ("b",1,0,"reclaim"),
        ])).is_ok());
    }
    #[test]
    fn reject_wrong_identity_and_premature_retirement() {
        let prefix = [("a",1,0,"open"), ("a",1,1,"begin")];
        for bad in [("a",2,1,"finish"), ("b",1,1,"finish"),
            ("a",1,2,"finish"), ("a",1,0,"done"), ("a",1,0,"reclaim"),
            ("a",2,0,"open"), ("a",1,1,"cancel_retire"), ("a",1,0,"unknown")] {
            assert!(validate(&trace(&[prefix[0],prefix[1],bad])).unwrap_err().starts_with("line 3:"));
        }
        assert!(validate(&trace(&prefix)).unwrap_err().starts_with("incomplete"));
    }
    #[test]
    fn reject_cancel_completion_and_replay() {
        let prefix = [("a",1,0,"open"), ("a",1,1,"begin"),
            ("a",1,1,"suspend"), ("a",1,0,"stop"), ("a",1,1,"cancel")];
        for bad in [("a",1,0,"done"), ("a",1,1,"finish"),
            ("a",1,1,"resume"), ("a",1,2,"begin")] {
            let mut ops = prefix.to_vec();
            ops.push(bad);
            assert!(validate(&trace(&ops)).unwrap_err().starts_with("line 6:"));
        }
        for bad in ["begin","finish"] {
            assert!(validate(&trace(&[("a",1,0,"open"),("a",1,1,"begin"),
                ("a",1,1,"finish"),("a",1,1,bad)])).unwrap_err().starts_with("line 4:"));
        }
        assert!(validate(&trace(&[("a",1,0,"open"),("a",1,0,"stop"),
            ("a",1,1,"begin")])).unwrap_err().starts_with("line 3:"));
    }
    #[test]
    fn reject_old_generation_and_malformed() {
        assert!(validate(&trace(&[("a",2,0,"open"),("a",2,0,"stop"),
            ("a",2,0,"done"),("a",2,0,"reclaim"),("a",1,0,"open")]))
            .unwrap_err().starts_with("line 5:"));
        for t in ["", "v2 2 a 1 0 open", "v2 1 a +1 0 open",
            "v2 1 a 18446744073709551616 0 open", "v1 1 a 1 0 open",
            "v2 1 a 1 0 open extra"] {
            assert!(validate(t).is_err());
        }
    }
    #[test]
    fn admission_matches_finite_table() {
        use Phase::*;
        let states = [(Idle,false),(Idle,true),(Running(1),false),(Running(1),true),
            (Suspended(1),false),(Suspended(1),true),(Cancelling(1),false),
            (Cancelling(1),true),(Done,true),(Reclaimed,true)];
        let ops = [("begin",2),("suspend",1),("resume",1),("cancel",1),
            ("finish",1),("cancel_retire",1),("stop",0),("done",0),("reclaim",0)];
        let allowed = ["100000100","000000010","010110100","010110000",
            "001100100","001100000","000001100","000001000","000000001","000000000"];
        let mut count = 0;
        for (i,(phase,stopping)) in states.into_iter().enumerate() {
            for (j,(op,event)) in ops.into_iter().enumerate() {
                let a = Actor { generation:1,last_event:1,stopping,phase };
                let n = transition(a,event,op);
                assert_eq!(n.is_some(), allowed[i].as_bytes()[j] == b'1', "{phase:?} {op}");
                if let Some(n) = n {
                    count += 1;
                    assert!(!stopping || n.stopping);
                    if n.phase == Done { assert_eq!(phase,Idle); assert!(stopping); }
                    if n.phase == Reclaimed { assert_eq!(phase,Done); }
                    if op == "cancel" { assert_eq!(n.phase,Cancelling(1)); }
                }
            }
        }
        assert_eq!(count,19);
    }
}
