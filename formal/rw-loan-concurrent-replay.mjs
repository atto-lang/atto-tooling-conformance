// Independent real-time serialization checker for the restricted three-call race.
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
const orders=[[0,1,2],[0,2,1],[1,0,2],[1,2,0],[2,0,1],[2,1,0]];
function checkLine(line,index) {
  const fields=line.split(" ");
  assert.equal(fields.length,6);
  assert.equal(fields[0],String(index));
  assert.equal(fields[1],String(index%4));
  const mode=index%4;
  const ops=fields.slice(2,5).map((field,id)=>{
    const [i,inv,resp,...result]=field.split(":");
    assert.equal(i,String(id));
    assert.match(inv,/^[1-6]$/);assert.match(resp,/^[1-6]$/);
    assert.ok(+inv<+resp);
    const outcome=result.join(":");
    assert.match(outcome,id===2?/^sealed$/:/^(busy|closed|ok:[12])$/);
    return {inv:+inv,resp:+resp,outcome};
  });
  assert.equal(ops.flatMap(o=>[o.inv,o.resp]).sort((a,b)=>a-b).join(","),"1,2,3,4,5,6");
  assert.match(fields[5],/^[0-2]:[0-2]:[01]$/);
  const witnesses=orders.filter(order=>{
    if(ops.some((a,i)=>ops.some((b,j)=>a.resp<b.inv&&order.indexOf(i)>order.indexOf(j))))return false;
    let closed=false,readers=0,writers=0,epoch=0;
    for(const id of order){
      let expected;
      if(id===2){closed=true;expected="sealed";}
      else if(closed)expected="closed";
      else {
        const write=Boolean(mode&(1<<id));
        if(writers||(write&&readers))expected="busy";
        else {if(write)writers++;else readers++;expected="ok:"+(++epoch);}
      }
      if(ops[id].outcome!==expected)return false;
    }
    return fields[5]===`${readers+writers}:${readers}:${writers}`;
  });
  assert.ok(witnesses.length,`NONLINEARIZABLE_RW_HISTORY ${index}`);
}
const lines=readFileSync(process.argv[2],"utf8").trimEnd().split("\n");
assert.equal(lines.length,256);
lines.forEach(checkLine);
console.log("JAVA_RW_CONCURRENT_REPLAY=256/256");
