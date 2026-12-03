function verifyMailbox() {
  "use strict";
  const assert = (v, why) => { if (!v) throw Error(why); };
  const initial = () => ({mode:"open", q:[], active:[], retired:[], discarded:[]});
  const sorted = a => [...a].sort((x,y)=>x-y);
  const key = s => JSON.stringify(s);
  const members = s => [...s.q,...s.active,...s.retired,...s.discarded];
  function apply(s, op, cap=2) {
    const n = JSON.parse(key(s));
    if(op.kind==="send") {
      if(s.mode!=="open") return [s,"closed"];
      if(members(s).includes(op.id)) return [s,"duplicate"];
      if(s.q.length===cap) return [s,"full"];
      n.q.push(op.id);return [n,"ok"];
    }
    if(op.kind==="begin") {
      if(s.mode==="abrupt"||s.q.length===0||s.active.length===2) return [s,"denied"];
      const id=n.q.shift();n.active=sorted([...n.active,id]);return [n,`begin:${id}`];
    }
    if(op.kind==="retire") {
      if(!s.active.includes(op.id))return [s,"denied"];
      n.active=n.active.filter(i=>i!==op.id);n.retired=sorted([...n.retired,op.id]);return [n,"ok"];
    }
    if(op.kind==="graceful") {
      if(s.mode!=="open")return [s,"denied"];
      n.mode="graceful";return [n,"ok"];
    }
    if(op.kind==="abrupt") {
      if(s.mode==="abrupt")return [s,"denied"];
      n.mode="abrupt";n.discarded=sorted([...n.discarded,...n.q]);n.q=[];return [n,"ok"];
    }
    throw Error("unknown operation");
  }
  function validate(s,op,n,result) {
    const old=sorted(members(s)), all=sorted(members(n));
    assert(new Set(all).size===all.length,"duplicate identity");
    assert(all.every(i=>i>=1&&i<=3),"out-of-domain identity");
    assert(n.q.length<=2&&n.active.length<=2,"capacity");
    assert(n.mode!=="abrupt"||n.q.length===0,"abrupt queue");
    assert(s.mode==="open"||n.mode!=="open","reopened");
    const ok=result==="ok"||result.startsWith("begin:");
    if(!ok)assert(key(s)===key(n),"rejection mutated");
    const wanted=op.kind==="send"&&result==="ok"?sorted([...old,op.id]):old;
    assert(JSON.stringify(all)===JSON.stringify(wanted),"identity conservation");
    if(op.kind==="send"&&result==="ok") {
      assert(s.mode==="open"&&s.q.length<2&&!old.includes(op.id),"illegal send");
      assert(key(n.q)===key([...s.q,op.id]),"not appended");
    }
    if(op.kind==="begin"&&ok) {
      assert(result===`begin:${s.q[0]}`&&key(n.q)===key(s.q.slice(1)),"FIFO violated");
      assert(key(n.active)===key(sorted([...s.active,s.q[0]])),"wrong active");
    }
    if(op.kind==="abrupt"&&ok) {
      assert(key(n.active)===key(s.active)&&key(n.retired)===key(s.retired),"premature retirement");
      assert(key(n.discarded)===key(sorted([...s.discarded,...s.q])),"lost discard identity");
    }
    if(op.kind==="retire"&&ok) {
      assert(s.active.includes(op.id)&&key(n.active)===key(s.active.filter(i=>i!==op.id)),"wrong retirement");
      assert(key(n.retired)===key(sorted([...s.retired,op.id])),"wrong retired identity");
    }
  }
  const ops=[...Array.from({length:3},(_,i)=>({kind:"send",id:i+1})),{kind:"begin"},...Array.from({length:3},(_,i)=>({kind:"retire",id:i+1})),{kind:"graceful"},{kind:"abrupt"}];
  const queue=[initial()], seen=new Set([key(queue[0])]);
  let transitions=0,admitted=0,rejected=0;
  for(let i=0;i<queue.length;i++)for(const op of ops) {
    const [n,res]=apply(queue[i],op);validate(queue[i],op,n,res);transitions++;
    if(res==="ok"||res.startsWith("begin:"))admitted++;else rejected++;
    const k=key(n);if(!seen.has(k)){seen.add(k);queue.push(n);}
  }
  function rejectMutation(s,op,n,r) {try{validate(s,op,n,r);}catch(e){return;}throw Error("mutation survived");}
  let s=initial();s=apply(s,{kind:"send",id:1})[0];s=apply(s,{kind:"send",id:2})[0];
  rejectMutation(s,{kind:"send",id:3},{...s,q:[1,2,3]},"ok");
  rejectMutation(s,{kind:"begin"},{...s,q:[1],active:[2]},"begin:2");
  rejectMutation(s,{kind:"abrupt"},{...s,mode:"abrupt",q:[],discarded:[1]},"ok");
  const a=apply(s,{kind:"begin"})[0];
  rejectMutation(a,{kind:"abrupt"},{...a,mode:"abrupt",q:[],active:[],retired:[1],discarded:[2]},"ok");
  rejectMutation(a,{kind:"send",id:1},{...a,q:[2,1]},"ok");
  const stopped=apply(a,{kind:"graceful"})[0];
  rejectMutation(stopped,{kind:"send",id:3},{...stopped,q:[2,3]},"ok");
  // Histories: two senders and one graceful stop, capacity 1, all complete.
  // Every candidate linearization must preserve response-before-invocation.
  const historyOps=[{kind:"send",id:1},{kind:"send",id:2},{kind:"graceful"}];
  function permutations(xs){if(!xs.length)return [[]];return xs.flatMap((v,i)=>permutations(xs.filter((_,j)=>i!==j)).map(p=>[v,...p]));}
  const orders=permutations([0,1,2]), histories=permutations([0,1,2,3,4,5]).filter(h=>[0,1,2].every(i=>h.indexOf(i)<h.indexOf(i+3)));
  const outcomes=["ok","full","closed"];let possible=0,impossible=0;
  function legal(h,observed) {
    return orders.some(order=>{
      for(let i=0;i<3;i++)for(let j=0;j<3;j++)
        if(h.indexOf(i+3)<h.indexOf(j)&&order.indexOf(i)>order.indexOf(j))return false;
      let s=initial();
      for(const i of order){const [n,r]=apply(s,historyOps[i],1);if(r!==observed[i])return false;s=n;}
      return true;
    });
  }
  for(const h of histories)for(const x of outcomes)for(const y of outcomes){
    if(legal(h,[x,y,"ok"]))possible++;else impossible++;
  }
  assert(!legal([2,5,0,3,1,4],["ok","closed","ok"]),"post-close success");
  assert(!legal([0,1,2,3,4,5],["ok","ok","ok"]),"two successes capacity one");
  assert(legal([0,2,5,3,1,4],["ok","closed","ok"]),"overlap may linearize before close");
  return {states:queue.length,transitions,admitted,rejected,mutationControls:6,intervalHistories:histories.length,outcomeHistories:possible+impossible,linearizable:possible,nonlinearizable:impossible,historyControls:3};
}
const result = verifyMailbox();
console.log(JSON.stringify(result));
