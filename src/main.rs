mod input;
mod lifecycle;
mod mailbox_history;
mod resource_history;
use std::io;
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
    let mut offset = 0;
    let mut separator = None;
    for line in input.split_inclusive('\n') {
        if line.trim_end_matches(['\r', '\n']) == "---"
            && separator.replace((offset, offset + line.len())).is_some()
        {
            return Err("expected exactly one stream separator".into());
        }
        offset += line.len();
    }
    let (before, after) = separator.ok_or("missing stream separator")?;
    let (a, b) = (parse(&input[..before])?, parse(&input[after..])?);
    let first = a.iter().zip(&b).position(|(a, b)| a != b);
    if let Some(index) = first.or_else(|| (a.len() != b.len()).then_some(a.len().min(b.len()))) {
        return Err(format!("first normalized difference at event {index}"));
    }
    Ok(format!("equivalent: {} events\n", a.len()))
}

fn main() -> ExitCode {
    let args = std::env::args_os()
        .skip(1)
        .map(|arg| arg.into_string().map_err(|_| "arguments must be UTF-8"))
        .collect::<Result<Vec<_>, _>>();
    let args = match args {
        Ok(args) => args,
        Err(e) => {
            eprintln!("{e}");
            return ExitCode::from(2);
        }
    };
    if !args.is_empty() && !(args.len() == 1 && matches!(args[0].as_str(), "--lifecycle-v2" | "--mailbox-history-v1" | "--resource-v1")) {
        eprintln!("unexpected arguments");
        return ExitCode::from(2);
    }
    let result = input::text(io::stdin().lock(), 1024 * 1024)
        .map_err(|error| format!("stdin: {error}"))
        .and_then(|input| {
            if args.is_empty() {
                run(&input, &args)
            } else if args[0] == "--lifecycle-v2" {
                lifecycle::validate(&input)
            } else if args[0] == "--mailbox-history-v1" {
                mailbox_history::validate(&input)
            } else {
                resource_history::validate(&input)
            }
        });
    match result {
        Ok(output) => {
            use std::io::Write;
            match std::io::stdout().lock().write_all(output.as_bytes()) {
                Ok(()) => ExitCode::SUCCESS,
                Err(error) if error.kind() == std::io::ErrorKind::BrokenPipe => ExitCode::SUCCESS,
                Err(error) => {
                    eprintln!("stdout: {error}");
                    ExitCode::from(2)
                }
            }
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
