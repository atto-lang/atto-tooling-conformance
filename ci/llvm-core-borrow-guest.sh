#!/usr/bin/env bash
# Real compiler qualification of the existing six-case candidate manifest.
set -euo pipefail
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
head=83fa45555f95b49852f87c40f6b8ee9186c9b601
tree=e9cf4c065d5b7adc9e9e224d420244711ba9698c
src="$work/llvm"
git init -q "$src"
GIT_TERMINAL_PROMPT=0 git -C "$src" -c credential.helper= -c http.extraHeader= fetch --depth=1 https://github.com/atto-lang/atto-source.llvm.git "$head"
git -C "$src" checkout --detach FETCH_HEAD
test "$(git -C "$src" rev-parse HEAD)" = "$head"
test "$(git -C "$src" rev-parse HEAD^{tree})" = "$tree"
test -z "$(git -C "$src" status --porcelain)"
echo "LLVM_BORROW_SOURCE_HEAD=$head TREE=$tree"
cd "$src"
manifest=tests/fixtures/core-borrow-v1/manifest.json
test "$(git hash-object "$manifest")" = 051784d5c6fca931ce450bde49e72b1002a1997f
node --input-type=module - "$manifest" <<'JS'
import fs from 'node:fs';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
const m=JSON.parse(fs.readFileSync(process.argv[2],'utf8'));
assert.equal(m.schema,'atto.core.borrow-checker-guest-candidate-v1');
assert.equal(m.cases.length,6);
const expected=new Map([
 ['pass/read-loan.atto',['aead454081e5b3ea694cbedcf02b6813bd9f1037',42,null]],
 ['pass/write-loan.atto',['cfdd50415dd0da35bb892dc6f48793eacf19c034',42,null]],
 ['fail/read-loan.atto',['427df953200ba6f2f0679d548c7c15e8fb701f96',null,'E_BORROW']],
 ['fail/write-loan.atto',['fe4d678bd282c9af3331cfd778c78c7d6628bf16',null,'E_BORROW']],
 ['fail/take.atto',['3874d4012c85f5e522458944949ffa9f2a3da22c',null,'E_MOVED']],
 ['fail/suspension.atto',['9b25e1005b9b5436cbb011df7eace1ccab94961f',null,'E_LOAN_SUSPEND']]
]);
for(const c of m.cases){
 const p=c.path;
 assert.ok(p.startsWith('tests/fixtures/core-borrow-v1/'));
 const key=p.slice('tests/fixtures/core-borrow-v1/'.length);
 assert.ok(expected.has(key),key);
 const [sha,exit,error]=expected.get(key);expected.delete(key);
 assert.equal(c.git_blob_sha,sha);
 assert.equal(c.expected_exit,exit);assert.equal(c.expected_error,error);
 assert.equal(c.expected,exit===42?'EXECUTE_GUEST_EXIT_42':'REJECT_BEFORE_CODEGEN');
 assert.equal(c.requires_compiler_borrow_provenance,true);
 assert.ok(fs.lstatSync(p).isFile()&&!fs.lstatSync(p).isSymbolicLink());
 const bytes=fs.readFileSync(p);
 assert.equal(createHash('sha1').update('blob '+bytes.length+'\0').update(bytes).digest('hex'),sha);
 console.log('LLVM_BORROW_FIXTURE_BLOB='+sha+' '+p);
}
assert.equal(expected.size,0);
JS
llvm-config --version
clang --version | sed -n '1p'
rustc --version
cmake -G Ninja -S . -B "$work/build" -DCMAKE_BUILD_TYPE=Release \
  -DBUILD_TESTING=ON -DLLVM_DIR="$(llvm-config --cmakedir)"
cmake --build "$work/build" --target oreslang-llvmc oreslang-no-gc-ir-audit-build --parallel 2
export ORESLANG_LLVMC="$work/build/oreslang-llvmc"
export ORES_NO_GC_IR_AUDIT="$work/build/oreslang-no-gc-ir-audit"
test -x "$ORESLANG_LLVMC"
test -x "$ORES_NO_GC_IR_AUDIT"
sha256sum "$ORESLANG_LLVMC" "$ORES_NO_GC_IR_AUDIT"
pass=0; fail=0
# Two positive fixtures x two optimization levels, actual native executable.
for name in read-loan write-loan; do
  for level in 0 2; do
    artifact="$work/$name-O$level"
    if ORESLANG_LLVM_AOT_OPT_LEVEL="$level" timeout 120s bash scripts/compile-aot.sh \
        "tests/fixtures/core-borrow-v1/pass/$name.atto" "$artifact" > "$artifact.log" 2>&1 && [[ -x "$artifact" ]]; then
      sha256sum "$artifact"
      set +e
      timeout 30s "$artifact" > "$artifact.out" 2> "$artifact.err"
      rc=$?
      set -e
      if [[ "$rc" == 42 ]]; then
        echo "LLVM_BORROW_PASS guest=$name O$level exit=42"
        pass=$((pass+1)); continue
      fi
      echo "LLVM_BORROW_FAIL guest=$name O$level exit=$rc"
      cat "$artifact.err"
    else
      echo "LLVM_BORROW_FAIL guest=$name O$level compile_or_link"
      cat "$artifact.log"
    fi
    fail=$((fail+1))
  done
done
# Exact checker code required; syntax/unknown-callee failure cannot qualify.
for entry in read-loan:E_BORROW write-loan:E_BORROW take:E_MOVED suspension:E_LOAN_SUSPEND; do
  name="${entry%%:*}"; code="${entry#*:}"
  ir="$work/negative-$name.ll"; log="$work/negative-$name.stderr"
  set +e
  timeout 120s "$ORESLANG_LLVMC" --target=host "tests/fixtures/core-borrow-v1/fail/$name.atto" > "$ir" 2> "$log"
  rc=$?
  set -e
  if [[ "$rc" -gt 0 && "$rc" -lt 124 && ! -s "$ir" ]] &&
     grep -Eq "(^|[^[:alnum:]_])$code([^[:alnum:]_]|$)" "$log" &&
     ! grep -Eiq 'parse error|syntax error|unknown (callee|function|keyword)|unrecognized (token|keyword)' "$log"; then
    echo "LLVM_BORROW_PASS reject=$name diagnostic=$code IR=0"
    pass=$((pass+1))
  else
    echo "LLVM_BORROW_FAIL reject=$name expected=$code status=$rc IR_BYTES=$(wc -c < "$ir")"
    cat "$log"
    fail=$((fail+1))
  fi
done
git diff --exit-code HEAD --
echo "LLVM_BORROW_EXECUTIONS_PASS=$pass FAIL=$fail EXPECTED=8"
test "$pass" = 8 && test "$fail" = 0
