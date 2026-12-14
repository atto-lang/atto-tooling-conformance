// Test-only wire profile; fixed public fixtures, not an issuer or a transport.
import {createHmac,timingSafeEqual} from 'node:crypto';
import assert from 'node:assert/strict';
const key=Buffer.alloc(32,3);
const ledger=Buffer.alloc(32,1),digest=Buffer.alloc(32,2);
function canonical(c){
  if(!Buffer.isBuffer(c.ledger)||c.ledger.length!==32||c.ledger.every(x=>x===0)||!Buffer.isBuffer(c.digest)||c.digest.length!==32)throw Error('scope');
  if(typeof c.upper!=='bigint'||c.upper<1n||c.upper>1000000000000n)throw Error('upper');
  const fields=[c.subject,c.request].map(s=>{
    if(typeof s!=='string'||s.length<1||s.length>128||/[^a-zA-Z0-9._:-]/.test(s))throw Error('field');
    const bytes=Buffer.from(s,'ascii'),n=Buffer.alloc(4);n.writeUInt32BE(bytes.length);return Buffer.concat([n,bytes]);
  });
  function signed(n){const b=Buffer.alloc(8);b.writeBigInt64BE(n);return b;}
  let outcome;
  if(c.measured===null)outcome=Buffer.from([2]);
  else{if(typeof c.measured!=='bigint'||c.measured<0n||c.measured>9223372036854775807n)throw Error('cost');outcome=Buffer.concat([Buffer.from([1]),signed(c.measured)]);}
  return Buffer.concat([Buffer.from('atto-retirement-evidence\0v1\0'),c.ledger,...fields,c.digest,signed(c.upper),outcome]);
}
const mac=c=>createHmac('sha256',key).update(canonical(c)).digest();
const base={ledger,digest,subject:'tenant',request:'req',upper:2n,measured:1n};
const vectors=[
  [base,126,'5c242707264fe24f63840a324aa946bc1c6be98ac5f121f3a862ad1f6efac373'],
  [{...base,subject:'ab',request:'c',measured:0n},120,'597c0190298e2ba99dcdb6996db474a314796002985a8064a6a361bdd1ae1b8e'],
  [{...base,subject:'a',request:'bc',measured:0n},120,'76d47f6eb7d7efcc507a3d1ab9882421a072c8e52fa4ae334176ce7eaad4d45c'],
  [{...base,measured:null},118,'a3750d9b98253a6f27ba2dec36e1372d94a988870010cd1ec8b81cc105b70bb4'],
  [{...base,upper:1000000000000n,measured:9223372036854775807n},126,'39a46a6441eb33e5adec4fffa9b8f3a58761716a3c3d872cbe289b109f8388b8'],
  [{...base,subject:'x'.repeat(128),request:'y'.repeat(128),upper:1n,measured:0n},373,'ab5a45c57ef0e58ea480d6f5cb21370901c1c245f4cd5048a1d6a12ea4e412f7']
];
for(const [c,length,expected] of vectors){assert.equal(canonical(c).length,length);assert.equal(mac(c).toString('hex'),expected);}
const changed=[{ledger:Buffer.alloc(32,4)},{subject:'other'},{request:'other'},{digest:Buffer.alloc(32,4)},{upper:3n},{measured:0n},{measured:null}];
const tag=mac(base);for(const p of changed)assert.equal(timingSafeEqual(mac({...base,...p}),tag),false);
const invalid=[{ledger:Buffer.alloc(32)},{ledger:Buffer.alloc(31)},{digest:Buffer.alloc(31)},{subject:''},{subject:'a\n'},{subject:'a\0b'},{subject:'λ'},{request:'x'.repeat(129)},{upper:0n},{upper:1000000000001n},{measured:-1n},{measured:9223372036854775808n},{measured:1}];
for(const p of invalid)assert.throws(()=>canonical({...base,...p}));
assert.equal(timingSafeEqual(createHmac('sha256',Buffer.alloc(32,4)).update(canonical(base)).digest(),tag),false);
console.log(JSON.stringify({vectors:vectors.length,scopeMutations:changed.length,invalid:invalid.length,wrongKey:1}));
