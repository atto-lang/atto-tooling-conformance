#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
head=2e1c276bee6e58a4c48c4c6d5e0119499bc06085
mkdir -p "$work/include/oreslang/runtime"
for entry in \
  BoundedActorPort.hpp:184ec44e01e444d545e3391163d4b0f1234a834f \
  ActorMailboxCompletion.hpp:4852904241455d4e800c3c43657923fbda3ad54a \
  PreallocatedSelectiveSlots.hpp:8a1706f699e955f2c2f6d37cc7f327015661f0c5; do
  name="${entry%%:*}"; hash="${entry#*:}"
  dst="$work/include/oreslang/runtime/$name"
  if [[ ${1:-} == "" ]]; then
    curl --fail --silent --show-error --location --max-time 60 "https://raw.githubusercontent.com/atto-lang/atto-source.llvm/$head/src/main/cpp/oreslang/runtime/$name" -o "$dst"
  else
    cp -- "$1/$name" "$dst"
  fi
  test "$(git hash-object "$dst")" = "$hash"
  echo "NATIVE_SOURCE_HEAD=$head BLOB=$hash FILE=$name"
done
cargo +1.85.1 build --locked --release
total=0
for cxx in g++ clang++; do
  "$cxx" --version | sed -n '1p'
  "$cxx" -std=c++17 -O1 -g -Wall -Wextra -Wpedantic -Werror -fno-omit-frame-pointer -fsanitize=address,undefined -pthread -I"$work/include" probes/native/BoundedActorPortHistory.cpp -o "$work/probe"
  echo "NATIVE_PROBE_SHA256=$(sha256sum "$work/probe" | cut -d ' ' -f 1)"
  out="$work/$cxx"
  ASAN_OPTIONS=detect_leaks=1:halt_on_error=1 UBSAN_OPTIONS=halt_on_error=1 timeout 120s "$work/probe" "$out"
  count=0
  for history in "$out/"*.history; do
    result="$(target/release/atto-tooling-conformance --mailbox-history-v1 < "$history")"
    [[ "$result" == LINEARIZABLE:* ]]
    count=$((count+1))
  done
  test "$count" = 66
  reject() {
    set +e
    target/release/atto-tooling-conformance --mailbox-history-v1 < "$1" 2> "$work/error"
    status=$?
    set -e
    test "$status" = 2
    grep -Fx 'NONLINEARIZABLE: no real-time-respecting serialization' "$work/error"
  }
  sed 's/graceful - denied/graceful - ok/' "$out/retained.history" > "$work/early"
  reject "$work/early"
  sed 's/retire 11 denied/retire 11 ok/' "$out/retained.history" > "$work/duplicate"
  reject "$work/duplicate"
  sed 's/^native-port-history-v1 /proxy-mailbox-history-v1 /' "$out/sparse.history" > "$work/wrong"
  reject "$work/wrong"
  echo "NATIVE_PORT_REPLAY=$cxx:66/66"
  echo "NATIVE_PORT_MUTATIONS=$cxx:3/3"
  total=$((total+count))
done
test "$total" = 132
echo "NATIVE_PORT_TOTAL_REPLAY=132/132"
