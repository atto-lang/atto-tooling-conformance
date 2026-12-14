// Bounded metadata routing reference; not full MCP compliance or authorization.
function verify(){
  // Bounded input classes, not raw JSON or an HTTP parser.
  const versions=[null,"2026-07-28","2025-11-25","bad version"];
  const methods=["server/discover","ping","tools/list","tools/call","initialize","bad method"];
  const names=[null,"atto_learn","atto_validate_code","bad name"];
  const headers=[null,...versions.flatMap(v=>methods.concat([null]).flatMap(m=>names.map(n=>({v,m,n}))))];
  const token=s=>typeof s==="string"&&/^[A-Za-z0-9._:/-]{1,128}$/.test(s);
  function route(b,h,m){
    if((b.v===null||!b.cap)&&m!=="missing_metadata")return "missing";
    if((!token(b.v)||!token(b.m)||b.n!==null&&!token(b.n))&&m!=="invalid_metadata")return "invalid";
    if(h&&((h.v!==b.v&&m!=="version_mirror")||(h.m!==b.m&&m!=="method_mirror")||(h.n!==b.n&&m!=="name_mirror")))return "mismatch";
    if(b.v!=="2026-07-28"&&m!=="unsupported")return "unsupported";
    if(b.m==="tools/call")return b.n===null&&m!=="missing_tool"?"invalid":"call";
    if(["server/discover","ping","tools/list"].includes(b.m))return b.n!==null&&m!=="unexpected_name"?"invalid":b.m;
    return m==="unknown_method"?"ping":"unknown";
  }
  function expected(b,h){
    if(b.v===null||!b.cap)return "missing";
    if(b.v==="bad version"||b.m==="bad method"||b.n==="bad name")return "invalid";
    if(h!==null&&!(h.v===b.v&&h.m===b.m&&h.n===b.n))return "mismatch";
    if(b.v!=="2026-07-28")return "unsupported";
    const table={"server/discover":"server/discover","ping":"ping","tools/list":"tools/list","tools/call":"call"};
    if(!Object.hasOwn(table,b.m))return "unknown";
    return (b.m==="tools/call")!==(b.n!==null)?"invalid":table[b.m];
  }
  const mutants=["missing_metadata","invalid_metadata","version_mirror","method_mirror","name_mirror","unsupported","missing_tool","unexpected_name","unknown_method"];
  const found=new Set(),counts={};let cases=0;
  for(const v of versions)for(const m of methods)for(const n of names)for(const cap of [false,true])for(const h of headers){
    const b={v,m,n,cap},want=expected(b,h),actual=route(b,h,"");
    if(actual!==want)throw Error("oracle mismatch");
    counts[want]=(counts[want]??0)+1;cases++;
    for(const mutant of mutants)if(!found.has(mutant)&&route(b,h,mutant)!==want)found.add(mutant);
  }
  if(found.size!==mutants.length)throw Error("surviving mutant "+mutants.filter(x=>!found.has(x)));
  return {cases,counts,mutationControls:found.size};
}
const report=verify();
if(JSON.stringify(report)!=="{\"cases\":21696,\"counts\":{\"missing\":13560,\"server/discover\":2,\"mismatch\":3330,\"invalid\":4760,\"ping\":2,\"tools/list\":2,\"call\":4,\"unknown\":6,\"unsupported\":30},\"mutationControls\":9}")throw Error('coverage drift');
console.log(JSON.stringify(report));
