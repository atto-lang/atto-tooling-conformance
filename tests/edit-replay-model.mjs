// Host reference model only; no parser or compiler invocation.
export function apply_edit(snapshot, edit) {
  const limit = 1024 * 1024;
  function boundaries(value) {
    if (typeof value !== 'string' || value.length > limit) throw new RangeError('source limit');
    const offsets = new Map([[0, 0]]);
    let bytes = 0;
    for (let i = 0; i < value.length;) {
      const cp = value.codePointAt(i);
      if (cp >= 0xd800 && cp <= 0xdfff) throw new RangeError('unpaired surrogate');
      i += cp > 0xffff ? 2 : 1;
      bytes += cp < 0x80 ? 1 : cp < 0x800 ? 2 : cp < 0x10000 ? 3 : 4;
      if (bytes > limit) throw new RangeError('source limit');
      offsets.set(bytes, i);
    }
    return {offsets, bytes};
  }
  if (!snapshot || !edit || !Number.isSafeInteger(snapshot.revision) || snapshot.revision < 0 ||
      snapshot.revision === Number.MAX_SAFE_INTEGER || edit.base_revision !== snapshot.revision)
    throw new RangeError('stale or invalid revision');
  const old = boundaries(snapshot.source), replacement = boundaries(edit.replacement);
  const start = edit.start_byte, end = edit.end_byte;
  if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start > end ||
      !old.offsets.has(start) || !old.offsets.has(end)) throw new RangeError('invalid UTF-8 byte range');
  if (old.bytes - (end - start) + replacement.bytes > limit) throw new RangeError('result limit');
  return {revision: snapshot.revision + 1,
    source: snapshot.source.slice(0,old.offsets.get(start)) + edit.replacement + snapshot.source.slice(old.offsets.get(end))};
}
