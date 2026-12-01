use std::io::{self, Read};
use std::process::ExitCode;

fn rows(input: &str) -> impl Iterator<Item = (usize, Vec<&str>)> {
    input.lines().enumerate().filter_map(|(i, line)| {
        let line = line.trim();
        (!line.is_empty() && !line.starts_with('#'))
            .then(|| (i + 1, line.split_ascii_whitespace().collect()))
    })
}
fn number<T: std::str::FromStr>(value: &str, line: usize) -> Result<T, String> {
    value
        .parse()
        .map_err(|_| format!("line {line}: invalid number {value}"))
}

use std::collections::BTreeMap;
#[derive(PartialEq, Eq)]
struct Row<'a> {
    tick: u64,
    actor: &'a str,
    kind: &'a str,
    cause: Option<usize>,
}
fn parse(input: &str) -> Result<Vec<Row<'_>>, String> {
    let mut result = Vec::new();
    let mut ids = BTreeMap::new();
    let mut last = 0;
    for (line, f) in rows(input) {
        let ["v1", tick, id, actor, kind, cause] = f.as_slice() else {
            return Err(format!("line {line}: invalid event"));
        };
        let tick: u64 = number(tick, line)?;
        let id: u64 = number(id, line)?;
        let cause = if *cause == "-" {
            None
        } else {
            let cause: u64 = number(cause, line)?;
            Some(
                *ids.get(&cause)
                    .ok_or_else(|| format!("line {line}: unknown cause"))?,
            )
        };
        if tick < last
            || id == 0
            || !matches!(*kind, "send" | "receive" | "timer")
            || !actor
                .bytes()
                .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'.' | b'_' | b'-'))
            || ids.insert(id, result.len()).is_some()
        {
            return Err(format!("line {line}: invalid event identity or order"));
        }
        last = tick;
        result.push(Row {
            tick,
            actor,
            kind,
            cause,
        });
    }
    Ok(result)
}
fn run(input: &str, _args: &[String]) -> Result<String, String> {
    let (a, b) = input
        .split_once("\n---\n")
        .ok_or("missing stream separator")?;
    let (a, b) = (parse(a)?, parse(b)?);
    let first = a.iter().zip(&b).position(|(a, b)| a != b);
    if let Some(index) = first.or_else(|| (a.len() != b.len()).then_some(a.len().min(b.len()))) {
        return Err(format!("first normalized difference at event {index}"));
    }
    Ok(format!("equivalent: {} events\n", a.len()))
}

fn main() -> ExitCode {
    let args: Vec<String> = std::env::args().skip(1).collect();
    let mut input = String::new();
    let result = io::stdin()
        .read_to_string(&mut input)
        .map_err(|error| format!("stdin: {error}"))
        .and_then(|_| run(&input, &args));
    match result {
        Ok(output) => {
            print!("{output}");
            ExitCode::SUCCESS
        }
        Err(error) => {
            eprintln!("{error}");
            ExitCode::from(2)
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn example() {
        assert_eq!(
            run(include_str!("../examples/input.txt"), &[]).unwrap(),
            "equivalent: 2 events\n"
        );
    }
    #[test]
    fn rejects_bad_input() {
        assert!(run("v1 0 1 a send -\n---\nv1 0 1 a timer -", &[]).is_err());
    }
}
