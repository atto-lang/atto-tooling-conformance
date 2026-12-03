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
echo "JAVA_RW_LOAN_SOURCE_HEAD=$head BLOB=$blob"
javac -version
javac --release 21 -d "$work/classes" "$work/ActorReadWriteLoans.java" probes/java/ReadWriteLoanDifferential.java
node formal/rw-loan-reference.mjs > "$work/vectors"
test "$(wc -l < "$work/vectors")" -eq 59049
timeout 120s java -cp "$work/classes" dev.oreslang.runtime.ReadWriteLoanDifferential "$work/vectors"
# First vector starts with a successful read. Corrupt that outcome only.
sed '1s/ok:1:0/busy/' "$work/vectors" > "$work/mutant"
set +e
timeout 120s java -cp "$work/classes" dev.oreslang.runtime.ReadWriteLoanDifferential "$work/mutant" > "$work/mutant-out" 2> "$work/mutant-err"
status=$?
set -e
test "$status" = 1
grep -F 'RW_LOAN_MISMATCH 00000 step 0' "$work/mutant-err"
echo 'JAVA_RW_LOAN_MUTATION=REJECTED'
