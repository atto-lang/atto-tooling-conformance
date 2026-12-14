// Source-independent synthetic stage classification reference, not backend attestation.
function classify(expected,required,rows,sponsored){
  const stages=["Compiler","Tests","Runtime","Proof","Ai"];
  const statuses=["Pass","Fail","Unknown","NotExecuted","NotApplicable","Reviewed"];
  if(!Array.isArray(required)||!required.every(x=>stages.includes(x))||new Set(required).size!==required.length)throw Error("invalid requirements");
  if(typeof sponsored!=="boolean"||!Array.isArray(rows))throw Error("invalid inputs");
  const found=new Map();
  for(const row of rows){
    if(!stages.includes(row.stage)||!statuses.includes(row.status))throw Error("invalid stage/status");
    if(row.scope!==expected)throw Error("wrong scope");
    if(typeof row.reason!=="string"||!row.reason.trim())throw Error("missing reason");
    if((row.stage==="Ai"&&row.status==="Pass")||(row.stage!=="Ai"&&row.status==="Reviewed"))throw Error("wrong status");
    if(found.has(row.stage))throw Error("duplicate stage");
    found.set(row.stage,row.status);
  }
  if([...found.values()].includes("Fail"))return false;
  if(!required.some(s=>s!=="Ai"))return false;
  return required.every(s=>found.get(s)===(s==="Ai"?"Reviewed":"Pass"))&&(!sponsored||found.get("Ai")==="Reviewed");
}
function verify(classify){
  const stages=["Compiler","Tests","Runtime","Proof","Ai"];
  const options=["Missing","Pass","Fail","Unknown","NotExecuted","NotApplicable","Reviewed"];
  const scope="synthetic-exact-scope";
  let cases=0,complete=0,rejected=0;
  for(let code=0;code<7**5;code++){
    let n=code;
    const values=stages.map(()=>{const v=options[n%7];n=Math.floor(n/7);return v;});
    const rows=stages.flatMap((stage,i)=>values[i]==="Missing"?[]:[{stage,status:values[i],scope,reason:"synthetic fixture"}]);
    const invalid=values[4]==="Pass"||values.slice(0,4).includes("Reviewed");
    for(let mask=0;mask<32;mask++)for(const sponsored of [false,true]){
      const required=stages.filter((_,i)=>mask&(1<<i));
      const want=!values.includes("Fail")&&(mask&15)!==0&&values.every((v,i)=>!(mask&(1<<i))||v===(i===4?"Reviewed":"Pass"))&&(!sponsored||values[4]==="Reviewed");
      let got,threw=false;try{got=classify(scope,required,rows,sponsored);}catch{threw=true;}
      if(threw!==invalid||(!invalid&&got!==want))throw Error(`classification mismatch ${code}/${mask}/${sponsored}`);
      cases++;if(threw)rejected++;else if(got)complete++;
    }
  }
  const valid={stage:"Compiler",status:"Pass",scope,reason:"synthetic fixture"};
  const invalidRows=[[{...valid,scope:"other"}],[{...valid,reason:" "}],[valid,valid],[{...valid,stage:"Other"}],[{...valid,status:"Skipped"}]];
  for(const rows of invalidRows){let rejected=false;try{classify(scope,["Compiler"],rows,false);}catch{rejected=true;}if(!rejected)throw Error("invalid evidence accepted");}
  return {cases,complete,rejected,malformedControls:invalidRows.length};
}
const report=verify(classify);
if(JSON.stringify(report)!=="{\"cases\":1075648,\"complete\":5368,\"rejected\":577984,\"malformedControls\":5}")throw Error('coverage drift');
console.log(JSON.stringify(report));
