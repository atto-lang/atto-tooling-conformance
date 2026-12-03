#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
source_head=45e398b80aeda8360a6f2e7af409072aead3a382
source_blob=a6d8199bce454b3cf4a2bcc308c2070ead043cd7
path=src/main/java/dev/oreslang/runtime/LogicalActorProxyMailboxV1.java
if [[ ${1:-} == "" ]]; then
  curl --fail --silent --show-error --location --max-time 60     "https://raw.githubusercontent.com/atto-lang/atto-source.java/$source_head/$path"     -o "$work/LogicalActorProxyMailboxV1.java"
else
  cp -- "$1" "$work/LogicalActorProxyMailboxV1.java"
fi
test "$(git hash-object "$work/LogicalActorProxyMailboxV1.java")" = "$source_blob"
echo "JAVA_SOURCE_HEAD=$source_head JAVA_SOURCE_BLOB=$source_blob"
javac -version
javac --release 21 -d "$work/classes" "$work/LogicalActorProxyMailboxV1.java" probes/java/ProxyMailboxHistoryProbe.java
java -cp "$work/classes" dev.oreslang.runtime.ProxyMailboxHistoryProbe "$work/histories"
cargo +1.85.1 build --locked --release
count=0
for history in "$work/histories/"*.history; do
  result="$(target/release/atto-tooling-conformance --mailbox-history-v1 < "$history")"
  [[ "$result" == LINEARIZABLE:* ]]
  count=$((count+1))
done
test "$count" = 65
# Negative control modifies a real, completed, sequential FIFO history.
sed 's/begin:11/begin:12/' "$work/histories/fifo.history" > "$work/mutant.history"
set +e
target/release/atto-tooling-conformance --mailbox-history-v1 < "$work/mutant.history" 2> "$work/mutant.err"
status=$?
set -e
test "$status" = 2
grep -Fx 'NONLINEARIZABLE: no real-time-respecting serialization' "$work/mutant.err"
echo "JAVA_PROXY_HISTORY_REPLAY=65/65"
echo "JAVA_PROXY_FIFO_MUTATION=REJECTED"
