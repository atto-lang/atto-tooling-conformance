#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
root="$(pwd)"
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
head=6c840cdb0cff5e2ddab066136d7ada1a8aa14ba2
tree=6c9add685c3cc74f62d7f4d4e045cc42edb3affe
mkdir "$work/java"
git -C "$work/java" init -q
# Public source; no cross-organization token, credentials, or private checkout.
GIT_TERMINAL_PROMPT=0 git -C "$work/java" -c credential.helper= -c http.extraHeader= fetch --depth=1 https://github.com/atto-lang/atto-source.java.git "$head"
git -C "$work/java" checkout --detach FETCH_HEAD
test "$(git -C "$work/java" rev-parse HEAD)" = "$head"
test "$(git -C "$work/java" rev-parse HEAD^{tree})" = "$tree"
test -z "$(git -C "$work/java" status --porcelain)"
echo "JAVA_RESOURCE_SOURCE_HEAD=$head TREE=$tree"
test_path=src/test/java/dev/oreslang/runtime/ResourceFenceWitnessTest.java
test ! -e "$work/java/$test_path"
cp probes/java/ResourceFenceWitnessTest.java "$work/java/$test_path"
test "$(git -C "$work/java" status --porcelain)" = "?? $test_path"
echo "JAVA_RESOURCE_TEST_BLOB=$(git hash-object probes/java/ResourceFenceWitnessTest.java)"
java -version
mvn --version
(
  cd "$work/java"
  mvn -B -ntp -Dtest=ResourceFenceWitnessTest -Dsurefire.failIfNoSpecifiedTests=true \
    -Datto.resource.witness.dir="$work/histories" test
)
test -f "$work/java/target/surefire-reports/TEST-dev.oreslang.runtime.ResourceFenceWitnessTest.xml"
python3 - "$work/java/target/surefire-reports/TEST-dev.oreslang.runtime.ResourceFenceWitnessTest.xml" <<'PY'
import sys, xml.etree.ElementTree as ET
r=ET.parse(sys.argv[1]).getroot()
assert (r.attrib.get("tests"),r.attrib.get("failures"),r.attrib.get("errors"),r.attrib.get("skipped")) == ("1","0","0","0"),r.attrib
PY
git -C "$work/java" diff --exit-code HEAD --
cargo +1.85.1 build --locked --release
count=0
for history in "$work/histories/"*.history; do
  test "$(target/release/atto-tooling-conformance --resource-v1 < "$history")" = 'valid resource v1: 10 events'
  count=$((count+1))
done
test "$count" = 8
python3 - "$work/histories/java-resource-0.history" "$work" <<'PY'
import pathlib,sys
rows=[x.split() for x in pathlib.Path(sys.argv[1]).read_text().splitlines()]
out=pathlib.Path(sys.argv[2])
assert len(rows)==10 and rows[7][4]=="release" and rows[8][4]=="release"
def mutate(name,index,modify):
    copy=[r[:] for r in rows]
    modify(copy[index])
    (out/name).write_text("\n".join(" ".join(r) for r in copy)+"\n")
mutate("early",7,lambda r:r.__setitem__(slice(4,6),["reclaim","0"]))
mutate("duplicate",8,lambda r:r.__setitem__(5,rows[7][5]))
mutate("stale",7,lambda r:r.__setitem__(3,str(int(r[3])+1 if int(r[3])<2**64-1 else int(r[3])-1)))
PY
reject() {
  set +e
  target/release/atto-tooling-conformance --resource-v1 < "$work/$1" 2> "$work/error"
  status=$?
  set -e
  test "$status" = 2
  grep -Fx "$2" "$work/error"
}
reject early 'line 8: invalid resource transition'
reject duplicate 'line 9: invalid resource transition'
reject stale 'line 8: stale or future generation'
echo "JAVA_RESOURCE_REPLAY=8/8"
echo "JAVA_RESOURCE_MUTATIONS=3/3"
