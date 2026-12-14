// Bounded atomic migration reference; not SQL refinement.
function verify(){
 const init={schema:1,enabled:true,phase:"dispatched",charge:3,active:1,id:0,stage:0,pending:null};
 const initial=[init,{...init,schema:2,id:7},{...init,schema:2,id:7,enabled:false,phase:"overrun",active:0}];
 const ops=["begin","ddl","recover","verify","commit","crash","open","enable"];
 const clone=x=>JSON.parse(JSON.stringify(x)),key=x=>JSON.stringify(x);
 function step(s,op,m){
  const t=clone(s);
  if(op==="begin"&&s.stage===0&&s.schema<3){t.stage=1;t.pending={schema:3,enabled:s.enabled,phase:s.phase,charge:s.charge,active:s.active,id:s.id||9};if(m==="new_id")t.pending.id=9;}
  if(op==="ddl"&&s.stage===1){t.stage=2;if(m==="partial_ddl")t.schema=3;}
  if(op==="recover"&&s.stage===2){t.stage=3;t.pending.enabled=m==="enabled_after"?s.enabled:false;if(t.pending.phase==="dispatched")t.pending.phase="unknown";if(m==="refund"){t.pending.charge=0;t.pending.active=0;}}
  if(op==="verify"&&s.stage===3)t.stage=4;
  if(op==="commit"&&(s.stage===4||(m==="early_commit"&&s.stage===2))){Object.assign(t,t.pending);t.stage=0;t.pending=null;}
  if(op==="crash"&&s.stage){if(m==="partial_recovery"&&s.stage>=3)t.phase=t.pending.phase;t.pending=null;t.stage=0;}
  return t;
 }
 function check(s,t,op){
  if(t.charge!==s.charge||t.active!==s.active)return"accounting preserved";
  if(s.id!==0&&s.id!==t.id)return"identity preserved";
  if(op!=="commit"&&(t.schema!==s.schema||t.enabled!==s.enabled||t.phase!==s.phase||t.id!==s.id))return"no visible partial change";
  if(t.schema===3&&(t.enabled||t.phase==="dispatched"||!t.id))return"committed migration recovered disabled";
  if(op==="commit"&&t.schema!==s.schema&&s.stage!==4)return"verification before commit";
  if(s.phase==="overrun"&&t.phase!==s.phase)return"terminal fault preserved";
  return null;
 }
 function explore(m){const q=initial.map(clone),seen=new Set(q.map(key));let edges=0;for(let i=0;i<q.length;i++)for(const op of ops){const t=step(q[i],op,m);edges++;const bad=check(q[i],t,op);if(bad)return{bad,states:q.length,edges};if(!seen.has(key(t))){seen.add(key(t));q.push(t);}}return{states:q.length,edges};}
 const baseline=explore("");if(baseline.bad)throw Error(baseline.bad);
 const controls=Object.fromEntries(["new_id","partial_ddl","enabled_after","refund","early_commit","partial_recovery"].map(m=>[m,explore(m)]));if(Object.values(controls).some(x=>!x.bad))throw Error("mutation survived");
 return{baseline,controls};
}
const report=verify();
if(JSON.stringify(report.baseline)!=="{\"states\":18,\"edges\":144}")throw Error('coverage drift');
console.log(JSON.stringify(report));
