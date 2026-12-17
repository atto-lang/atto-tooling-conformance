//! Independent bounded UTF-8 byte-edit model for tooling replay.
 //! No Tree-sitter or compiler adapter is invoked by these model tests.
fn apply_edit(source: &str, start: usize, end: usize, replacement: &str)
    -> Result<String, &'static str> {
    const LIMIT: usize = 1024 * 1024;
    if source.len() > LIMIT || start > end || end > source.len() ||
        !source.is_char_boundary(start) || !source.is_char_boundary(end) {
        return Err("invalid source range");
    }
    let size = source.len() - (end - start);
    if replacement.len() > LIMIT - size { return Err("oversized edit"); }
    let mut result = String::with_capacity(size + replacement.len());
    result.push_str(&source[..start]);
    result.push_str(replacement);
    result.push_str(&source[end..]);
    Ok(result)
}

#[test]
fn edits_match_independent_clean_snapshots() {
    let mut text = String::from("é x\n");
    for (start, end, replacement, expected) in [
        (3, 4, "unsafe", "é unsafe\n"),
        (0, 2, "λ", "λ unsafe\n"),
        (3, 9, "", "λ \n"),
        (4, 4, "next", "λ \nnext"),
    ] {
        text = apply_edit(&text, start, end, replacement).unwrap();
        assert_eq!(text, expected);
    }
}

#[test]
fn malformed_or_oversized_edit_is_rejected() {
    let source = "é x";
    for (start, end) in [(1, 2), (0, 1), (4, 3), (0, 5)] {
        assert!(apply_edit(source, start, end, "").is_err());
    }
    assert!(apply_edit(source, 0, 0, &"x".repeat(1024 * 1024)).is_err());
}
