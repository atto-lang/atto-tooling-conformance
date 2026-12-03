// Strict offline verification. Trust policy and key pin MUST come from an
// independent verifier, never from the receipt or untrusted artifact bundle.
import {createHash,createPublicKey,verify} from "node:crypto";
import {openSync,fstatSync,readSync,closeSync,constants} from "node:fs";
import {pathToFileURL} from "node:url";

const SCHEMA="atto-runtime-evidence-v1";
const DOMAIN=Buffer.from("atto-runtime-evidence-v1\0","ascii");
const CONTEXT=["backend","profile","evidence_kind","source_repo","source_commit","source_tree",
  "tooling_commit","tooling_tree","run_id","challenge"];
const RECEIPT=["schema",...CONTEXT,"artifact_sha256","history_sha256","executed","result"];
const POLICY=["schema",...CONTEXT,"signer_spki_sha256"];
const HEX40=/^[a-f0-9]{40}$/;
const HEX64=/^[a-f0-9]{64}$/;
const REPO=/^[A-Za-z0-9_.-]{1,100}\/[A-Za-z0-9_.-]{1,100}$/;
const RUN=/^[A-Za-z0-9._:-]{1,128}$/;
const PROFILES=new Map([
  ["java",new Set(["resource-v1","proxy-mailbox-history-v1","mailbox-history-v1"])],
  ["llvm",new Set(["resource-v1","native-port-history-v1"])]
]);
const MAX_ARTIFACT=256*1024*1024,MAX_HISTORY=1024*1024;
function require(ok,msg){if(!ok)throw new Error(msg);}
function sha(bytes){return createHash("sha256").update(bytes).digest("hex");}
function ordered(obj,keys){
  require(obj!==null&&typeof obj==="object"&&!Array.isArray(obj),"expected object");
  require(Object.keys(obj).length===keys.length&&keys.every(k=>Object.hasOwn(obj,k)),"unexpected or missing fields");
  return Object.fromEntries(keys.map(k=>[k,obj[k]]));
}
function canonical(bytes,keys,max){
  require(Buffer.isBuffer(bytes)&&bytes.length>0&&bytes.length<=max,"invalid input size");
  const decoded=new TextDecoder("utf-8",{fatal:true}).decode(bytes);
  const obj=ordered(JSON.parse(decoded),keys);
  // Exact UTF-8, ordered keys, no whitespace, escapes, duplicate keys or trailing data.
  require(Buffer.from(JSON.stringify(obj)+"\n").equals(bytes),"noncanonical input");
  return obj;
}
function match(s,re){return typeof s==="string"&&re.test(s);}
function context(o){
  require(o.schema===SCHEMA,"unsupported schema");
  require(PROFILES.get(o.backend)?.has(o.profile),"unsupported backend/profile");
  require(o.evidence_kind==="host-runtime","unsupported evidence kind");
  require(match(o.source_repo,REPO)&&o.source_repo==="atto-lang/atto-source."+o.backend,"backend/source mismatch");
  for(const k of ["source_commit","source_tree","tooling_commit","tooling_tree"])
    require(match(o[k],HEX40),"invalid Git identity");
  require(match(o.run_id,RUN)&&match(o.challenge,HEX64),"invalid run or challenge");
}
function boundedFile(path,max,hashOnly=false){
  const fd=openSync(path,constants.O_RDONLY|constants.O_NONBLOCK);
  try{
    const st=fstatSync(fd);
    require(st.isFile()&&st.size>0&&st.size<=max,"invalid file type/size");
    let total=0;const chunks=[],h=createHash("sha256"),buf=Buffer.alloc(65536);
    while(true){
      const n=readSync(fd,buf,0,buf.length,null);
      if(!n)break;
      total+=n;require(total<=max,"file exceeds limit");
      const piece=buf.subarray(0,n);
      if(hashOnly)h.update(piece);else chunks.push(Buffer.from(piece));
    }
    require(total===st.size,"file changed size during read");
    return hashOnly?h.digest("hex"):Buffer.concat(chunks,total);
  }finally{closeSync(fd);}
}
export function verifyReceipt({receipt,policy,publicKey,signature,artifactDigest,historyDigest}){
  const p=canonical(policy,POLICY,8192),r=canonical(receipt,RECEIPT,8192);
  context(p);context(r);
  for(const k of CONTEXT)require(p[k]===r[k],"trusted context mismatch: "+k);
  require(r.executed===true&&r.result==="PASS","not an executed PASS");
  require(match(r.artifact_sha256,HEX64)&&match(r.history_sha256,HEX64),"invalid digest");
  require(match(p.signer_spki_sha256,HEX64),"invalid trust pin");
  require(Buffer.isBuffer(publicKey)&&publicKey.length===44&&sha(publicKey)===p.signer_spki_sha256,"untrusted key");
  const key=createPublicKey({key:publicKey,format:"der",type:"spki"});
  require(key.asymmetricKeyType==="ed25519"&&key.export({format:"der",type:"spki"}).equals(publicKey),"invalid Ed25519 key");
  require(Buffer.isBuffer(signature)&&signature.length===64,"invalid signature size");
  require(verify(null,Buffer.concat([DOMAIN,receipt]),key,signature),"invalid signature");
  require(r.artifact_sha256===artifactDigest&&r.history_sha256===historyDigest,"artifact or history mismatch");
  return {schema:SCHEMA,status:"VERIFIED_SIGNED_CLAIM",backend:r.backend,profile:r.profile,run_id:r.run_id,
    signer_spki_sha256:p.signer_spki_sha256};
}
export function verifyFiles(args){
  require(args.length===6,"usage: node receipts/verify-runtime-evidence.mjs POLICY RECEIPT KEY.der SIGNATURE.bin ARTIFACT HISTORY");
  const [policy,receipt,key,signature,artifact,history]=args;
  return verifyReceipt({policy:boundedFile(policy,8192),receipt:boundedFile(receipt,8192),
    publicKey:boundedFile(key,44),signature:boundedFile(signature,64),
    artifactDigest:boundedFile(artifact,MAX_ARTIFACT,true),historyDigest:boundedFile(history,MAX_HISTORY,true)});
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  try{console.log(JSON.stringify(verifyFiles(process.argv.slice(2))));}
  catch(e){console.error("REJECTED: "+e.message);process.exitCode=2;}
}
