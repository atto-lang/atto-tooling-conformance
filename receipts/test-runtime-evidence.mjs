import {createHash,generateKeyPairSync,sign} from "node:crypto";
import {mkdtempSync,writeFileSync,rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {spawnSync} from "node:child_process";
import {fileURLToPath} from "node:url";
import assert from "node:assert/strict";
import {verifyReceipt} from "./verify-runtime-evidence.mjs";

const hash=b=>createHash("sha256").update(b).digest("hex");
const encode=o=>Buffer.from(JSON.stringify(o)+"\n");
const domain=Buffer.from("atto-runtime-evidence-v1\0");
const {publicKey,privateKey}=generateKeyPairSync("ed25519");
const key=publicKey.export({format:"der",type:"spki"});
const other=generateKeyPairSync("ed25519");
const artifact=Buffer.from("test-only artifact bytes");
const history=Buffer.from("test-only trace bytes");
const context={schema:"atto-runtime-evidence-v1",backend:"llvm",profile:"resource-v1",
  evidence_kind:"host-runtime",source_repo:"atto-lang/atto-source.llvm",
  source_commit:"a".repeat(40),source_tree:"b".repeat(40),tooling_commit:"c".repeat(40),
  tooling_tree:"d".repeat(40),run_id:"test-run:42",challenge:"e".repeat(64)};
const p={...context,signer_spki_sha256:hash(key)};
const r={...context,artifact_sha256:hash(artifact),history_sha256:hash(history),executed:true,result:"PASS"};
const signed=(receipt,k=privateKey)=>sign(null,Buffer.concat([domain,receipt]),k);
const receipt=encode(r),policy=encode(p),signature=signed(receipt);
const valid={receipt,policy,signature,publicKey:key,artifactDigest:hash(artifact),historyDigest:hash(history)};
assert.equal(verifyReceipt(valid).status,"VERIFIED_SIGNED_CLAIM");
let rejected=0;
function reject(patch){assert.throws(()=>verifyReceipt({...valid,...patch}));rejected++;}
function claim(patch){
  const b=encode({...r,...patch});
  reject({receipt:b,signature:signed(b)});
}
claim({executed:false});claim({result:"SKIPPED"});claim({evidence_kind:"compiled-guest"});
claim({backend:"java"});claim({profile:"native-port-history-v1"});claim({source_repo:"atto-lang/other"});
claim({source_commit:"f".repeat(40)});claim({source_tree:"f".repeat(40)});
claim({tooling_commit:"f".repeat(40)});claim({tooling_tree:"f".repeat(40)});
claim({run_id:"other-run"});claim({challenge:"f".repeat(64)});
claim({artifact_sha256:"0".repeat(64)});claim({history_sha256:"0".repeat(64)});
claim({extra:true});
reject({artifactDigest:hash(Buffer.from("mutant"))});
reject({historyDigest:hash(Buffer.from("mutant"))});
reject({signature:signed(receipt,other.privateKey)});
reject({publicKey:other.publicKey.export({format:"der",type:"spki"}),signature:signed(receipt,other.privateKey)});
reject({signature:sign(null,receipt,privateKey)}); // missing domain
reject({signature:signature.subarray(0,63)});
reject({policy:encode({...p,signer_spki_sha256:"0".repeat(64)})});
for(const b of [Buffer.from(receipt.toString().replace('"executed":true','"executed":false,"executed":true')),
  Buffer.from(" "+receipt),Buffer.concat([receipt,Buffer.from("\n")]),Buffer.alloc(8193,65),
  Buffer.from(receipt.toString().replace("PASS","P\\u0041SS"))]){
  reject({receipt:b,signature:signed(b)});
}
assert.equal(rejected,27);
const dir=mkdtempSync(join(tmpdir(),"atto-receipt-test-"));
try{
  const files=["policy","receipt","key","signature","artifact","history"].map(n=>join(dir,n));
  [policy,receipt,key,signature,artifact,history].forEach((b,i)=>writeFileSync(files[i],b));
  const cli=fileURLToPath(new URL("./verify-runtime-evidence.mjs",import.meta.url));
  const run=()=>spawnSync(process.execPath,[cli,...files],{encoding:"utf8",timeout:5000});
  let result=run();assert.equal(result.status,0,result.stderr);
  assert.equal(JSON.parse(result.stdout).status,"VERIFIED_SIGNED_CLAIM");
  writeFileSync(files[5],Buffer.from("tampered history"));
  result=run();assert.equal(result.status,2,result.stderr);
  assert.match(result.stderr,/artifact or history mismatch/);
  writeFileSync(files[5],Buffer.alloc(1024*1024+1,65));
  result=run();assert.equal(result.status,2,result.stderr);
  assert.match(result.stderr,/invalid file type\/size/);
}finally{rmSync(dir,{recursive:true,force:true});}
console.log("SIGNED_RECEIPT_POSITIVE=2/2");
console.log("SIGNED_RECEIPT_NEGATIVE=29/29");
console.log("SIGNER_SCOPE=EPHEMERAL_TEST_KEY_ONLY");
