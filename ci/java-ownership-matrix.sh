#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
head=5730e252b1c67f63f532ec68291a6927d1db935c
tree=c4653689938ec7cec5ad2dafe13dfbbbd14bdace
mkdir "$work/java"
git -C "$work/java" init -q
GIT_TERMINAL_PROMPT=0 git -C "$work/java" -c credential.helper= -c http.extraHeader= fetch --depth=1 https://github.com/atto-lang/atto-source.java.git "$head"
git -C "$work/java" checkout --detach FETCH_HEAD
test "$(git -C "$work/java" rev-parse HEAD)" = "$head"
test "$(git -C "$work/java" rev-parse HEAD^{tree})" = "$tree"
test -z "$(git -C "$work/java" status --porcelain)"
echo "JAVA_OWNERSHIP_SOURCE_HEAD=$head TREE=$tree"
root="$work/java/src/test/resources/ownership-matrix"
test "$(git hash-object "$root/manifest.tsv")" = ad57e77352f93172d1dc4b9840ba9d601b276bb9
test "$(git hash-object "$work/java/src/test/java/dev/oreslang/OwnershipSuspensionMatrixTest.java")" = 6646636a0a321dbf537b3e0c4c2de04d038d80db
python3 - "$root" <<'PY'
import pathlib,sys,collections,re
root=pathlib.Path(sys.argv[1])
rows=[line.split("\t") for line in (root/"manifest.tsv").read_text().splitlines()]
assert len(rows)==50 and all(len(r)==3 for r in rows)
names=[r[0] for r in rows]
assert len(set(names))==50
assert set(names)=={p.name for p in root.glob("*.ores") if p.is_file()}
for n,v,e in rows:
    assert re.fullmatch(r"[0-9]{2}-[a-z0-9-]+\.ores",n)
    assert v in ("reject","execute","accept")
    assert bool(e)==(v!="accept")
    assert (root/n).stat().st_size>0
assert collections.Counter(r[1] for r in rows)=={"reject":34,"execute":14,"accept":2}
print("JAVA_OWNERSHIP_FIXTURES=50 REJECT=34 EXECUTE=14 ACCEPT_ONLY=2")
PY
java -version
mvn --version
set +e
(
  cd "$work/java"
  mvn -B -ntp -Dores.runtime.carriers=native -Dtest=OwnershipSuspensionMatrixTest \
    -Dsurefire.failIfNoSpecifiedTests=true -Dores.ownership.matrix.repetitions=3 test
)
status=$?
set -e
report="$work/java/target/surefire-reports/TEST-dev.oreslang.OwnershipSuspensionMatrixTest.xml"
test -f "$report"
python3 - "$report" <<'PY'
import sys, xml.etree.ElementTree as ET
root=ET.parse(sys.argv[1]).getroot()
for case in root.findall("testcase"):
    for tag in ("failure","error","skipped"):
        if case.find(tag) is not None: print("JAVA_OWNERSHIP_FAILED",case.get("name"),tag,case.find(tag).get("message"))
assert (root.get("tests"),root.get("failures"),root.get("errors"),root.get("skipped"))==("50","0","0","0"),root.attrib
cases=root.findall("testcase")
assert len(cases)==50
assert len({(c.get("classname"),c.get("name")) for c in cases})==50
assert all(not any(c.find(tag) is not None for tag in ("failure","error","skipped")) for c in cases)
print("JAVA_OWNERSHIP_MATRIX=50/50")
print("JAVA_OWNERSHIP_EXECUTION_REPETITIONS=3")
PY
test "$status" = 0
git -C "$work/java" diff --exit-code HEAD --
echo "JAVA_OWNERSHIP_MATRIX_REPORT_SHA256=$(sha256sum "$report" | cut -d ' ' -f 1)"
