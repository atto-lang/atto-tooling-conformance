// Synthetic bounded trace normalization reference; no actual backend qualification.
function normalize(rows){
  const ids=new Map();
  let last=0;
  return rows.map((r,i)=>{
    if(!Number.isSafeInteger(r.tick)||r.tick<last||!Number.isSafeInteger(r.id)||r.id<=0||ids.has(r.id)||!["send","receive","timer"].includes(r.kind)||typeof r.actor!=="string"||!/^[A-Za-z0-9._-]+$/.test(r.actor))throw Error("invalid event");
    if(r.cause!==null&&!ids.has(r.cause))throw Error("invalid cause");
    const cause=r.cause===null?null:ids.get(r.cause);
    ids.set(r.id,i);last=r.tick;
    return [r.tick,r.actor,r.kind,cause];
  });
}
function verify(normalize){
  const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
  const ids=[11,23,37],renamings=[[71,82,93],[93,71,82],[82,93,71],[82,71,93],[71,93,82],[93,82,71]];
  const kinds=["send","receive","timer"],actors=["a","b"];
  let traces=0,renamingChecks=0,semanticControls=0,invalidControls=0;
  for(const ticks of [[0,0,0],[0,0,1],[0,1,1],[0,1,2]])
  for(const a of actors)for(const b of actors)for(const c of actors)
  for(const x of kinds)for(const y of kinds)for(const z of kinds)
  for(const p of [null,0])for(const q of [null,0,1]){
    const rows=[a,b,c].map((actor,i)=>({id:ids[i],tick:ticks[i],actor,kind:[x,y,z][i],cause:[null,p,q][i]===null?null:ids[[null,p,q][i]]}));
    const actual=normalize(rows);
    const expected=ticks.map((t,i)=>[t,[a,b,c][i],[x,y,z][i],[null,p,q][i]]);
    if(!same(actual,expected))throw Error("normalization mismatch");
    traces++;
    for(const map of renamings){
      const other=rows.map((r,i)=>({...r,id:map[i],cause:r.cause===null?null:map[ids.indexOf(r.cause)]}));
      if(!same(normalize(other),actual))throw Error("renaming changed semantics");
      renamingChecks++;
    }
    for(const patch of [{actor:c==="a"?"b":"a"},{kind:kinds[(kinds.indexOf(z)+1)%3]},{tick:ticks[2]+1},{cause:q===null?ids[0]:null}]){
      const other=rows.map((r,i)=>i===2?{...r,...patch}:r);
      if(same(normalize(other),actual))throw Error("semantic difference erased");
      semanticControls++;
    }
    for(const patch of [{id:ids[0]},{cause:ids[2]},{cause:999},{kind:"invalid"},{actor:""},{tick:-1}]){
      const other=rows.map((r,i)=>i===2?{...r,...patch}:r);
      let rejected=false;try{normalize(other);}catch{rejected=true;}
      if(!rejected)throw Error("invalid event accepted");
      invalidControls++;
    }
  }
  return {traces,renamingChecks,semanticControls,invalidControls};
}
const report=verify(normalize);
if(JSON.stringify(report)!=="{\"traces\":5184,\"renamingChecks\":31104,\"semanticControls\":20736,\"invalidControls\":31104}")throw Error('coverage drift');
console.log(JSON.stringify(report));
