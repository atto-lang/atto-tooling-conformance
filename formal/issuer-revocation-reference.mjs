// Bounded reference only; not cryptographic verification or implementation refinement.
function verify(){
 const init={enabled:false,keys:[0,0],phase:0,charge:2,settledBy:0}; // key 0 absent,1 enrolled,2 revoked; phase 0 unknown,1 terminal
 const acts=[{op:"enable"},{op:"disable"},{op:"restart"}];for(let k=0;k<2;k++)for(const op of ["enroll","revoke","settle"])acts.push({op,k});
 const key=s=>JSON.stringify(s);
 function step(s,a,m){
  const t={...s,keys:s.keys.slice()};
  switch(a.op){
   case "enable":t.enabled=true;break;
   case "disable":t.enabled=false;break;
   case "restart":t.enabled=false;if(m==="forget_revocation")t.keys=t.keys.map(x=>x===2?0:x);break;
   case "enroll":if((!s.enabled||m==="live_enroll")&&(s.keys[a.k]===0||m==="reenroll"))t.keys[a.k]=1;break;
   case "revoke":if((!s.enabled||m==="live_revoke")&&s.keys[a.k]===1)t.keys[a.k]=2;break;
   case "settle":if((s.keys[a.k]===1||m==="skip_enrollment"||m==="accept_revoked"&&s.keys[a.k]===2)&&(s.phase===0||m==="repeat_refund")){t.phase=1;t.charge--;t.settledBy=a.k+1;}break;
  }return t;
 }
 function invariant(s,t,a){
  if(s.keys.some((k,i)=>k===2&&t.keys[i]!==2))return "revocation monotonic";
  if(s.enabled&&["enroll","revoke"].includes(a.op)&&key(s)!==key(t))return "disabled-only administration";
  if(a.op==="settle"&&s.keys[a.k]!==1&&key(s)!==key(t))return "current issuer authorization";
  if(s.phase===1&&(t.charge!==s.charge||t.settledBy!==s.settledBy))return "terminal immutability";
  if(t.charge!==(t.phase===1?1:2))return "accounting";
  return null;
 }
 function explore(m){
  const q=[init],seen=new Set([key(init)]);let edges=0;
  for(let i=0;i<q.length;i++)for(const a of acts){let s=q[i],t=step(s,a,m);edges++;const bad=invariant(s,t,a);if(bad)return{bad,states:q.length,edges};if(!seen.has(key(t))){seen.add(key(t));q.push(t);}}
  return{states:q.length,edges};
 }
 const baseline=explore("");if(baseline.bad)throw Error(baseline.bad);
 const controls=Object.fromEntries(["forget_revocation","live_enroll","live_revoke","reenroll","skip_enrollment","accept_revoked","repeat_refund"].map(m=>[m,explore(m)]));if(Object.values(controls).some(x=>!x.bad))throw Error("mutation survived");return {baseline,controls};
}
const report=verify();
if(JSON.stringify(report.baseline)!=="{\"states\":42,\"edges\":378}")throw Error('coverage drift');
console.log(JSON.stringify(report));
