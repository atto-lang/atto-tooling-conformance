import { apply_edit } from './edit-replay-model.mjs';
function verify_edits(apply) {
  let count = 0;
  const check = (condition, why) => { if (!condition) throw Error(why); count++; };
  const reject = (snapshot, edit) => {
    let failed = false;
    try { apply(snapshot, edit); } catch(e) { failed = e instanceof RangeError; }
    check(failed, 'invalid edit accepted');
  };
  const chars = ['a','é','😀','\n','中'];
  const offsets = [0,1,3,7,8,11];
  const snapshot = Object.freeze({revision:7,source:chars.join('')});
  for (let i = 0; i < offsets.length; i++) for (let j = i; j < offsets.length; j++) {
    for (const replacement of ['', 'x', '🦀']) {
      const r = apply(snapshot,{base_revision:7,start_byte:offsets[i],end_byte:offsets[j],replacement});
      check(r.revision === 8 && r.source === chars.slice(0,i).join('') + replacement + chars.slice(j).join(''), 'edit equivalence');
    }
  }
  const valid = {base_revision:7,start_byte:1,end_byte:3,replacement:'z'};
  for (const patch of [{base_revision:6},{start_byte:2},{end_byte:4},{start_byte:-1},{end_byte:12},{start_byte:7,end_byte:3},{start_byte:1.5},{replacement:'\ud800'},{replacement:5},{end_byte:'3'}]) reject(snapshot,{...valid,...patch});
  reject({revision:7,source:'\udc00'},valid);
  reject({revision:7,source:'a'.repeat(1024*1024)}, {...valid,start_byte:0,end_byte:0});
  reject({revision:7,source:'é'.repeat(524289)},valid);
  reject({revision:Number.MAX_SAFE_INTEGER,source:''},{...valid,base_revision:Number.MAX_SAFE_INTEGER,start_byte:0,end_byte:0});
  const next = apply(snapshot,valid);
  reject(next,valid);
  check(snapshot.source === chars.join('') && snapshot.revision === 7,'input mutation');
  return count;
}
console.log('passed assertions:',verify_edits(apply_edit));
