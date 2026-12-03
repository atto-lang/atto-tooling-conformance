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
  PreallocatedSelectiveSlots.hpp:8a1706f699e955f2c2f6d37cc7f327015661f0c5 \
  ActorGroupLifecycle.hpp:c1035f44484d51535a4501474eb44dc75030eaaf \
  PriorityActorInbox.hpp:848a0cbc6f31a274056a09482ea5cf74162b17bb; do
  name="${entry%%:*}"; hash="${entry#*:}"
  dst="$work/include/oreslang/runtime/$name"
  if [[ ${1:-} == "" ]]; then
    curl --fail --silent --show-error --location --max-time 60 "https://raw.githubusercontent.com/atto-lang/atto-source.llvm/$head/src/main/cpp/oreslang/runtime/$name" -o "$dst"
  else
    cp -- "$1/$name" "$dst"
  fi
  test "$(git hash-object "$dst")" = "$hash"
  echo "RESOURCE_NATIVE_SOURCE_HEAD=$head BLOB=$hash FILE=$name"
done
cargo +1.85.1 build --locked --release
total=0
for cxx in g++ clang++; do
  "$cxx" --version | sed -n '1p'
  "$cxx" -std=c++17 -O1 -g -Wall -Wextra -Wpedantic -Werror -fno-omit-frame-pointer -fsanitize=address,undefined -pthread -I"$work/include" probes/native/ResourceFenceHistory.cpp -o "$work/probe"
  echo "RESOURCE_NATIVE_ARTIFACT_SHA256=$(sha256sum "$work/probe" | cut -d ' ' -f 1)"
  out="$work/$cxx"
  ASAN_OPTIONS=detect_leaks=1:halt_on_error=1 UBSAN_OPTIONS=halt_on_error=1 timeout 120s "$work/probe" "$out"
  count=0
  for history in "$out/"*.history; do
    result="$(target/release/atto-tooling-conformance --resource-v1 < "$history")"
    test "$result" = 'valid resource v1: 20 events'
    count=$((count+1))
  done
  test "$count" = 16
  reject() {
    set +e
    target/release/atto-tooling-conformance --resource-v1 < "$1" 2> "$work/error"
    status=$?
    set -e
    test "$status" = 2
    grep -Fx "$2" "$work/error"
  }
  # All mutations are based on a completed real-runtime witness.
  sed 's/^resource-v1 8 actor.77 1 release 1$/resource-v1 8 actor.77 1 reclaim 0/' "$out/resource-0.history" > "$work/early"
  reject "$work/early" 'line 8: invalid resource transition'
  sed 's/^resource-v1 9 actor.77 1 release 2$/resource-v1 9 actor.77 1 release 1/' "$out/resource-0.history" > "$work/duplicate"
  reject "$work/duplicate" 'line 9: invalid resource transition'
  sed 's/^resource-v1 18 actor.77 2 release 1$/resource-v1 18 actor.77 1 release 1/' "$out/resource-0.history" > "$work/stale"
  reject "$work/stale" 'line 18: stale or future generation'
  echo "NATIVE_RESOURCE_REPLAY=$cxx:16/16"
  echo "NATIVE_RESOURCE_MUTATIONS=$cxx:3/3"
  total=$((total+count))
done
test "$total" = 32
echo "NATIVE_RESOURCE_TOTAL_REPLAY=32/32"
