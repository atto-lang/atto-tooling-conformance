// Independent bounded sequential oracle for the Java read/write loan arbiter.
// Observation identities are fixed logical handlers, not carrier threads.
function expected(ops) {
  let closed = false, next = 0;
  const active = [null,null], latest = [null,null], first = [null,null];
  const held = (t, owner) => Boolean(t && !closed && t.owner === owner && active[owner] === t);
  const flag = v => v ? 1 : 0;
  return [...ops].map(ch => {
    const op = Number(ch), owner = op % 2;
    let outcome;
    if (op < 4) {
      const write = op >= 2;
      if (closed) outcome = "closed";
      else if (active[owner]) outcome = "duplicate";
      else if (active.some(t => t && (t.write || write))) outcome = "busy";
      else {
        const t = {owner, write, epoch: ++next};
        active[owner] = latest[owner] = t;
        first[owner] ??= t;
        outcome = "ok:" + t.epoch + ":" + flag(write);
      }
    } else if (op === 6) {
      closed = true; outcome = "closed_now";
    } else {
      const t = op < 6 ? latest[owner] : first[op-7];
      if (t && active[t.owner] === t) active[t.owner] = null;
      outcome = t ? "close_ticket" : "no_ticket";
    }
    const live = active.filter(Boolean), readers = live.filter(t => !t.write).length;
    const writers = live.filter(t => t.write).length;
    if (writers > 1 || (writers && readers)) throw Error("oracle exclusion");
    const observation = [live.length,readers,writers,flag(closed)];
    for (const t of [...latest,...first]) {
      observation.push(flag(held(t,0)),flag(held(t,1)));
    }
    return outcome + "|" + observation.join(",");
  });
}
let count = 0;
function enumerate(prefix) {
  if (prefix.length === 5) {
    console.log(prefix + " " + expected(prefix).join(" "));
    count++; return;
  }
  for(let i=0;i<9;i++) enumerate(prefix+i);
}
enumerate("");
if(count !== 59049) throw Error("incomplete enumeration");
console.error("RW_LOAN_REFERENCE_HISTORIES="+count);
