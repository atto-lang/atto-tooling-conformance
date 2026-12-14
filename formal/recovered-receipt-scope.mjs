// Synthetic bounded reference only; scope/authentication are abstract inputs.
function verify(){
  const initial={epoch:1,owner:1,enabled:false,phase:"empty",grant:0,starts:0,retired:false,charge:0};
  const actions=["enable","reserve","commit","ambiguous_commit","start","retire","crash","recover"].map(op=>({op}));
  const fields=["ledger","tenant","request","digest","upper","authority"];
  for(let mask=0;mask<64;mask++)actions.push({op:"reconcile",mask});
  const key=s=>JSON.stringify(s);
  function step(s,a,mutant){
    const t={...s};
    switch(a.op){
      case "enable":if(s.owner)t.enabled=true;break;
      case "reserve":if(s.owner&&s.enabled&&s.phase==="empty"){t.phase="reserved";t.charge=2;}break;
      case "commit":case "ambiguous_commit":
        if(s.owner&&s.enabled&&s.phase==="reserved"){
          t.phase="dispatched";t.grant=a.op==="commit"||mutant==="ambiguous_grant"?s.owner:0;
          if(a.op==="ambiguous_commit")t.enabled=false;
        }break;
      case "start":if(s.owner&&s.grant===s.owner){t.starts++;t.grant=0;}break;
      case "retire":if(s.starts===1)t.retired=true;break;
      case "crash":if(s.owner){t.owner=0;t.grant=0;t.enabled=false;}break;
      case "recover":if(!s.owner&&s.epoch<2){t.epoch++;t.owner=t.epoch;t.enabled=false;
        if(s.phase==="dispatched"){t.phase=mutant==="reissue"?"reserved":"unknown";}
      }break;
      case "reconcile":{
        if(!s.owner||s.phase!=="unknown")break;
        const ignored=fields.indexOf(mutant);
        const required=ignored<0?63:63^(1<<ignored);
        if((a.mask&required)!==required||(!s.retired&&mutant!=="unretired"))break;
        t.phase="settled";t.charge=1;break;
      }
      default:throw Error("unknown action");
    }
    return t;
  }
  function invariant(s,t,a){
    if(t.starts>1)return "duplicate start";
    if(t.grant&&(t.phase!=="dispatched"||t.grant!==t.owner))return "invalid grant";
    if(a.op==="ambiguous_commit"&&s.phase==="reserved"&&t.phase==="dispatched"&&t.grant)return "unconfirmed commit grant";
    if(a.op==="recover"&&s.phase==="dispatched"&&t.owner&&!s.owner&&t.phase!=="unknown")return "recovery reissue";
    if(["reserved","dispatched","unknown"].includes(t.phase)&&t.charge!==2)return "lost charge";
    if(t.phase==="settled"&&(!t.retired||t.starts!==1||t.charge!==1))return "settlement without confirmed retirement";
    if(a.op==="reconcile"&&a.mask!==63&&key(s)!==key(t))return "wrong evidence scope";
    if(s.phase==="settled"&&(t.phase!==s.phase||t.charge!==s.charge))return "terminal receipt modified";
    return null;
  }
  function explore(m){
    const q=[initial],seen=new Set([key(initial)]);let edges=0,settled=0,unknownWithoutStart=0;
    for(let i=0;i<q.length;i++){
      const s=q[i];
      if(s.phase==="settled")settled++;
      if(s.phase==="unknown"&&s.starts===0)unknownWithoutStart++;
      for(const a of actions){
        const t=step(s,a,m);edges++;
        const bad=invariant(s,t,a);if(bad)return {bad,states:q.length,edges};
        if(!seen.has(key(t))){seen.add(key(t));q.push(t);}
      }
    }
    return {states:q.length,edges,settled,unknownWithoutStart};
  }
  const baseline=explore("");
  if(baseline.bad||!baseline.settled||!baseline.unknownWithoutStart)throw Error("baseline or reachability failed");
  const controls=Object.fromEntries([...fields,"ambiguous_grant","reissue","unretired"].map(m=>[m,explore(m)]));
  if(Object.values(controls).some(x=>!x.bad))throw Error("mutation survived");
  return {baseline,controls};
}
const report=verify();
if(JSON.stringify(report.baseline)!=="{\"states\":39,\"edges\":2808,\"settled\":3,\"unknownWithoutStart\":3}")throw Error('coverage drift');
console.log(JSON.stringify(report));
