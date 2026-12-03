#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
head=99c065de1717cbe485a36749371e5eabc6300d5b
blob=4a1d9063d7894a72233e9fc4d755acbfd8d91fb7
if [[ ${1:-} == "" ]]; then
  curl --fail --silent --show-error --location --max-time 60 "https://raw.githubusercontent.com/atto-lang/atto-source.java/$head/src/main/java/dev/oreslang/runtime/ActorReadWriteLoans.java" -o "$work/ActorReadWriteLoans.java"
else
  cp -- "$1" "$work/ActorReadWriteLoans.java"
fi
test "$(git hash-object "$work/ActorReadWriteLoans.java")" = "$blob"
echo "JAVA_RW_CONCURRENT_SOURCE=$head BLOB=$blob"
javac -version
javac --release 21 -d "$work/classes" "$work/ActorReadWriteLoans.java" probes/java/ConcurrentReadWriteLoanProbe.java
timeout 120s java -cp "$work/classes" dev.oreslang.runtime.ConcurrentReadWriteLoanProbe "$work/observed"
node formal/rw-loan-concurrent-replay.mjs "$work/observed"
# Force a validly shaped but impossible retained-state summary (2 readers and a writer).
sed '1s/ [0-2]:[0-2]:[01]$/ 2:2:1/' "$work/observed" > "$work/mutant"
set +e
node formal/rw-loan-concurrent-replay.mjs "$work/mutant" > "$work/mutant-out" 2> "$work/mutant-error"
status=$?
set -e
test "$status" = 1
grep -F 'NONLINEARIZABLE_RW_HISTORY 0' "$work/mutant-error"
echo "JAVA_RW_CONCURRENT_MUTATION=REJECTED"
