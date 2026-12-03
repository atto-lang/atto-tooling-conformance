//! Complete bounded mailbox histories. An accepted serialization is not
//! authentication, producer completeness, or a proof of the underlying runtime.
use std::collections::BTreeSet;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum Kind { Send(u64), Begin, Retire(u64), Graceful, Abrupt }
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum Outcome { Ok, Full, Closed, Duplicate, Denied, Begin(u64) }
#[derive(Clone, Copy)]
struct Op { id: u64, inv: u64, resp: u64, kind: Kind, outcome: Outcome }
#[derive(Clone, Copy, PartialEq, Eq)]
enum Mode { Open, Graceful, Abrupt }
#[derive(Clone, Copy, PartialEq, Eq)]
enum Profile { Physical, Proxy, NativePort }
#[derive(Clone)]
struct State { mode: Mode, queue: Vec<u64>, active: Vec<u64>, admitted: BTreeSet<u64>, order: Vec<u64> }

impl State {
    fn new() -> Self {
        Self { mode: Mode::Open, queue: vec![], active: vec![], admitted: BTreeSet::new(), order: vec![] }
    }
    fn apply(&mut self, k: Kind, capacity: usize, limit: usize, profile: Profile) -> Outcome {
        use Outcome::*;
        match k {
            Kind::Send(id) => {
                if self.mode != Mode::Open { return Closed; }
                if self.admitted.contains(&id) { return Duplicate; }
                let retained = self.queue.len() + if profile != Profile::Physical { self.active.len() } else { 0 };
                if retained >= capacity { return Full; }
                self.admitted.insert(id);
                self.order.push(id);
                self.queue.push(id);
                Ok
            }
            Kind::Begin => {
                if self.mode == Mode::Abrupt || self.queue.is_empty() || self.active.len() == limit {
                    return Denied;
                }
                if profile == Profile::Proxy {
                    // Admitted sequence is contiguous, with queued IDs its suffix.
                    // Earliest outstanding sequence fences sparse completions.
                    let highest = self.order.len() - self.queue.len();
                    let watermark = self.order.iter().position(|id| self.active.contains(id))
                        .unwrap_or(highest);
                    if highest - watermark >= capacity { return Denied; }
                }
                let id = self.queue.remove(0);
                self.active.push(id);
                Begin(id)
            }
            Kind::Retire(id) => {
                if profile == Profile::Proxy && self.mode == Mode::Abrupt { return Denied; }
                if let Some(i) = self.active.iter().position(|x| *x == id) {
                    self.active.remove(i);
                    Ok
                } else { Denied }
            }
            Kind::Graceful => {
                if profile == Profile::NativePort {
                    self.mode = Mode::Graceful;
                    return if self.queue.is_empty() && self.active.is_empty() { Ok } else { Denied };
                }
                if self.mode != Mode::Open { return Denied; }
                self.mode = Mode::Graceful;
                Ok
            }
            Kind::Abrupt => {
                if self.mode == Mode::Abrupt { return if profile == Profile::Proxy { Ok } else { Denied }; }
                self.mode = Mode::Abrupt;
                self.queue.clear();
                if profile == Profile::Proxy { self.active.clear(); }
                Ok
            }
        }
    }
}

fn positive(s: &str) -> Option<u64> {
    if s.is_empty() || !s.bytes().all(|b| b.is_ascii_digit()) { return None; }
    let n = s.parse::<u64>().ok()?;
    if n == 0 || n.to_string() != s { None } else { Some(n) }
}

fn parse(input: &str) -> Result<(Profile, usize, usize, Vec<Op>), String> {
    let mut rows = input.lines().enumerate().filter_map(|(i, line)| {
        let line = line.trim();
        (!line.is_empty() && !line.starts_with('#'))
            .then(|| (i+1, line.split_ascii_whitespace().collect::<Vec<_>>()))
    });
    let (_, header) = rows.next().ok_or("missing history header")?;
    let [version, actor, generation, cap, limit] = header.as_slice() else {
        return Err("invalid history header".into());
    };
    let profile = match *version {
        "mailbox-history-v1" => Profile::Physical,
        "proxy-mailbox-history-v1" => Profile::Proxy,
        "native-port-history-v1" => Profile::NativePort,
        _ => return Err("unknown history profile".into()),
    };
    if actor.len() > 128 || !actor.bytes().all(|b| b.is_ascii_alphanumeric() || matches!(b,b'.'|b'_'|b'-'))
        || positive(generation).is_none() {
        return Err("invalid actor or generation".into());
    }
    let bounded = |s: &str| positive(s).filter(|n| *n <= 8).map(|n| n as usize);
    let cap = bounded(cap).ok_or("capacity must be 1..8")?;
    let limit = bounded(limit).ok_or("active limit must be 1..8")?;
    if profile != Profile::Physical && cap != limit { return Err("retained-credit profile requires active limit equal to capacity".into()); }
    let mut sends = BTreeSet::new();
    let mut ids = BTreeSet::new();
    let mut endpoints = BTreeSet::new();
    let mut ops = Vec::new();
    for (line, fields) in rows {
        let err = |m: &str| format!("line {line}: {m}");
        if ops.len() == 8 { return Err(err("unsupported: more than 8 operations")); }
        let ["op", id, inv, resp, kind, message, result] = fields.as_slice() else {
            return Err(err("invalid operation record"));
        };
        let id = positive(id).ok_or_else(|| err("invalid operation ID"))?;
        let inv = positive(inv).ok_or_else(|| err("invalid invocation"))?;
        let resp = positive(resp).ok_or_else(|| err("invalid response"))?;
        if inv >= resp || !ids.insert(id) || !endpoints.insert(inv) || !endpoints.insert(resp) {
            return Err(err("duplicate identity/endpoint or reversed interval"));
        }
        let kind = match (*kind, *message) {
            ("send", m) => Kind::Send(positive(m).ok_or_else(|| err("invalid message ID"))?),
            ("retire", m) => Kind::Retire(positive(m).ok_or_else(|| err("invalid message ID"))?),
            ("begin", "-") => Kind::Begin,
            ("graceful", "-") => Kind::Graceful,
            ("abrupt", "-") => Kind::Abrupt,
            _ => return Err(err("invalid operation kind or message")),
        };
        let outcome = match *result {
            "ok" => Outcome::Ok, "full" => Outcome::Full, "closed" => Outcome::Closed,
            "duplicate" => Outcome::Duplicate, "denied" => Outcome::Denied,
            s if s.starts_with("begin:") => Outcome::Begin(positive(&s[6..]).ok_or_else(|| err("invalid begin result"))?),
            _ => return Err(err("invalid outcome")),
        };
        let valid = match kind {
            Kind::Send(_) => matches!(outcome, Outcome::Ok|Outcome::Full|Outcome::Closed|Outcome::Duplicate),
            Kind::Begin => matches!(outcome, Outcome::Begin(_)|Outcome::Denied),
            _ => matches!(outcome, Outcome::Ok|Outcome::Denied),
        };
        if !valid { return Err(err("outcome not valid for operation kind")); }
        if profile != Profile::Physical {
            if (profile == Profile::Proxy && matches!(kind, Kind::Graceful)) ||
                (profile == Profile::NativePort && matches!(kind, Kind::Abrupt)) || outcome == Outcome::Duplicate {
                return Err(err("unsupported retained-credit operation or outcome"));
            }
            if let Kind::Send(message_id) = kind {
                if !sends.insert(message_id) {
                    return Err(err("retained-credit send attempts require distinct observation IDs"));
                }
            }
        }
        ops.push(Op {id,inv,resp,kind,outcome});
    }
    if ops.is_empty() || !endpoints.iter().copied().eq(1..=(2*ops.len()) as u64) {
        return Err("empty or incomplete endpoint sequence".into());
    }
    ops.sort_by_key(|o| o.id);
    Ok((profile, cap, limit, ops))
}

fn search(ops: &[Op], pre: &[u16], cap: usize, limit: usize, profile: Profile,
          done: u16, state: &State, witness: &mut Vec<u64>) -> bool {
    if witness.len() == ops.len() { return true; }
    for (i, op) in ops.iter().enumerate() {
        let bit = 1u16 << i;
        if done & bit != 0 || pre[i] & !done != 0 { continue; }
        let mut next = state.clone();
        if next.apply(op.kind,cap,limit,profile) != op.outcome { continue; }
        witness.push(op.id);
        if search(ops,pre,cap,limit,profile,done|bit,&next,witness) { return true; }
        witness.pop();
    }
    false
}

fn witness(ops: &[Op], cap: usize, limit: usize, profile: Profile) -> Option<Vec<u64>> {
    let pre: Vec<u16> = ops.iter().map(|op| ops.iter().enumerate()
        .filter(|(_, earlier)| earlier.resp < op.inv)
        .fold(0, |mask,(i,_)| mask | (1u16 << i))).collect();
    let mut path = Vec::new();
    search(ops,&pre,cap,limit,profile,0,&State::new(),&mut path).then_some(path)
}

pub fn validate(input: &str) -> Result<String, String> {
    let (profile,cap,limit,ops) = parse(input).map_err(|e| format!("INVALID_HISTORY: {e}"))?;
    let path = witness(&ops,cap,limit,profile).ok_or("NONLINEARIZABLE: no real-time-respecting serialization")?;
    Ok(format!("LINEARIZABLE: {}\n",path.iter().map(u64::to_string).collect::<Vec<_>>().join(" ")))
}

#[cfg(test)]
mod tests {
    use super::*;
    const HEADER: &str = "mailbox-history-v1 actor.1 1 1 2\n";
    #[test]
    fn overlap_and_after_stop() {
        let overlap = format!("{HEADER}op 1 1 4 send 1 ok\nop 2 2 3 graceful - ok\nop 3 5 6 send 2 closed\n");
        assert_eq!(validate(&overlap).unwrap(), "LINEARIZABLE: 1 2 3\n");
        let impossible = format!("{HEADER}op 1 3 4 send 1 ok\nop 2 1 2 graceful - ok\n");
        assert!(validate(&impossible).unwrap_err().starts_with("NONLINEARIZABLE"));
    }
    #[test]
    fn fifo_duplicate_and_abrupt_active() {
        let h = "mailbox-history-v1 a 2 2 2\nop 1 1 2 send 8 ok\nop 2 3 4 send 9 ok\nop 3 5 6 begin - begin:8\nop 4 7 8 abrupt - ok\nop 5 9 10 retire 8 ok\nop 6 11 12 begin - denied\nop 7 13 14 retire 9 denied\nop 8 15 16 send 8 closed\n";
        assert!(validate(h).is_ok());
        assert!(validate(&h.replace("begin:8","begin:9")).unwrap_err().starts_with("NONLINEARIZABLE"));
        assert!(validate(&h.replace("retire 8 ok","retire 8 denied")).unwrap_err().starts_with("NONLINEARIZABLE"));
        let duplicate = format!("{HEADER}op 1 1 2 send 4 ok\nop 2 3 4 begin - begin:4\nop 3 5 6 retire 4 ok\nop 4 7 8 send 4 duplicate\n");
        assert!(validate(&duplicate).is_ok());
        assert!(validate(&duplicate.replace("send 4 duplicate","send 4 ok")).is_err());
    }
    #[test]
    fn invalid_evidence() {
        for input in [
            format!("{HEADER}"),
            format!("{HEADER}op 1 1 3 send 1 ok\n"),
            format!("{HEADER}op 1 1 2 send 1 ok\nop 1 3 4 graceful - ok\n"),
            format!("{HEADER}op 1 1 2 send 1 ok\nop 2 2 3 graceful - ok\n"),
            format!("{HEADER}op 1 2 1 send 1 ok\n"),
            format!("{HEADER}op 1 1 2 send 1 denied\n"),
            format!("{HEADER}op 1 1 2 send 01 ok\n"),
            format!("{HEADER}op 1 1 2 send 18446744073709551616 ok\n"),
            "mailbox-history-v1 a 0 1 1\nop 1 1 2 graceful - ok\n".into(),
            "mailbox-history-v1 a 1 9 1\nop 1 1 2 graceful - ok\n".into(),
        ] { assert!(validate(&input).unwrap_err().starts_with("INVALID_HISTORY"), "{input}"); }
        let mut over = HEADER.to_owned();
        for i in 1..=9 { over.push_str(&format!("op {i} {} {} send {i} full\n",2*i-1,2*i)); }
        assert!(validate(&over).unwrap_err().contains("unsupported"));
    }
    #[test]
    fn crosscheck_all_reference_histories() {
        fn permute(a: &mut [usize], pos: usize, f: &mut impl FnMut(&[usize])) {
            if pos == a.len() { f(a); return; }
            for i in pos..a.len() { a.swap(pos,i); permute(a,pos+1,f); a.swap(pos,i); }
        }
        let mut legal = 0;
        let mut illegal = 0;
        permute(&mut [0,1,2,3,4,5],0,&mut |events| {
            let mut at = [0u64;6];
            for (i,e) in events.iter().enumerate() { at[*e] = i as u64+1; }
            if (0..3).any(|i| at[i] >= at[i+3]) { return; }
            for x in [Outcome::Ok,Outcome::Full,Outcome::Closed] {
                for y in [Outcome::Ok,Outcome::Full,Outcome::Closed] {
                    let ops = [
                        Op{id:1,inv:at[0],resp:at[3],kind:Kind::Send(1),outcome:x},
                        Op{id:2,inv:at[1],resp:at[4],kind:Kind::Send(2),outcome:y},
                        Op{id:3,inv:at[2],resp:at[5],kind:Kind::Graceful,outcome:Outcome::Ok},
                    ];
                    if witness(&ops,1,2,Profile::Physical).is_some() { legal+=1; } else { illegal+=1; }
                }
            }
        });
        assert_eq!((legal,illegal),(294,516));
    }

    #[test]
    fn proxy_retained_capacity_and_terminal_receipts() {
        let retained = "proxy-mailbox-history-v1 a 1 1 1\nop 1 1 2 send 1 ok\nop 2 3 4 begin - begin:1\nop 3 5 6 send 2 full\nop 4 7 8 retire 1 ok\nop 5 9 10 send 3 ok\n";
        assert!(validate(retained).is_ok());
        assert!(validate(&retained.replace("proxy-mailbox-history-v1","mailbox-history-v1")).unwrap_err().starts_with("NONLINEARIZABLE"));
        let closed = "proxy-mailbox-history-v1 a 1 1 1\nop 1 1 2 send 1 ok\nop 2 3 4 begin - begin:1\nop 3 5 6 abrupt - ok\nop 4 7 8 retire 1 denied\nop 5 9 10 abrupt - ok\n";
        assert!(validate(closed).is_ok());
        assert!(validate(&closed.replace("retire 1 denied","retire 1 ok")).unwrap_err().starts_with("NONLINEARIZABLE"));
    }
    #[test]
    fn proxy_sparse_completion_fences_dispatch() {
        let h = "proxy-mailbox-history-v1 a 1 2 2\nop 1 1 2 send 1 ok\nop 2 3 4 send 2 ok\nop 3 5 6 begin - begin:1\nop 4 7 8 begin - begin:2\nop 5 9 10 retire 2 ok\nop 6 11 12 send 3 ok\nop 7 13 14 begin - denied\nop 8 15 16 retire 1 ok\n";
        assert!(validate(h).is_ok());
        assert!(validate(&h.replace("begin - denied","begin - begin:3")).unwrap_err().starts_with("NONLINEARIZABLE"));
        let reopened = h.replace("op 7 13 14 begin - denied\nop 8 15 16 retire 1 ok","op 7 13 14 retire 1 ok\nop 8 15 16 begin - begin:3");
        assert!(validate(&reopened).is_ok());
    }
    #[test]
    fn proxy_rejects_unsupported_observations() {
        for h in [
            "proxy-mailbox-history-v1 a 1 2 1\nop 1 1 2 send 1 ok\n",
            "proxy-mailbox-history-v1 a 1 2 2\nop 1 1 2 graceful - ok\n",
            "proxy-mailbox-history-v1 a 1 2 2\nop 1 1 2 send 1 duplicate\n",
            "proxy-mailbox-history-v1 a 1 2 2\nop 1 1 2 send 1 ok\nop 2 3 4 send 1 full\n",
        ] { assert!(validate(h).unwrap_err().starts_with("INVALID_HISTORY")); }
    }

    #[test]
    fn native_port_seal_preserves_ownership() {
        let h = "native-port-history-v1 a 1 1 1\nop 1 1 2 send 1 ok\nop 2 3 4 begin - begin:1\nop 3 5 6 send 2 full\nop 4 7 8 graceful - denied\nop 5 9 10 send 3 closed\nop 6 11 12 retire 1 ok\nop 7 13 14 retire 1 denied\nop 8 15 16 graceful - ok\n";
        assert!(validate(h).is_ok());
        for (a,b) in [("graceful - denied","graceful - ok"),("send 3 closed","send 3 ok"),("retire 1 denied","retire 1 ok")] {
            assert!(validate(&h.replace(a,b)).unwrap_err().starts_with("NONLINEARIZABLE"));
        }
    }
    #[test]
    fn native_port_no_proxy_watermark_fence() {
        let h = "native-port-history-v1 a 1 2 2\nop 1 1 2 send 1 ok\nop 2 3 4 send 2 ok\nop 3 5 6 begin - begin:1\nop 4 7 8 begin - begin:2\nop 5 9 10 retire 2 ok\nop 6 11 12 send 3 ok\nop 7 13 14 begin - begin:3\nop 8 15 16 retire 1 ok\n";
        assert!(validate(h).is_ok());
        assert!(validate(&h.replace("native-port-history-v1","proxy-mailbox-history-v1")).unwrap_err().starts_with("NONLINEARIZABLE"));
        assert!(validate("native-port-history-v1 a 1 1 1\nop 1 1 2 abrupt - ok\n").unwrap_err().starts_with("INVALID_HISTORY"));
    }
}
