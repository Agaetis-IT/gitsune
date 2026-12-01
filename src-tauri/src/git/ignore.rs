//! Adding a pattern to the `.gitignore` at the root of the working tree.

use std::fs;
use std::io::Write;

use super::cli::GitError;
use super::ops::OpCtx;
use super::status::WorkingStatus;

/// A pattern is one line: no line break, no NUL, not empty, and not a comment.
fn check_pattern(pattern: &str) -> Result<(), GitError> {
    let trimmed = pattern.trim();
    if trimmed.is_empty() || trimmed.starts_with('#') || pattern.contains(['\n', '\r', '\0']) {
        return Err(GitError::other("The pattern is not valid."));
    }
    Ok(())
}

/// The text to append to a `.gitignore` that currently holds `current`: the pattern on a line
/// of its own, after a line break if the file does not end with one. `None` when the exact
/// line is already there.
fn appended(current: &str, pattern: &str) -> Option<String> {
    // Written as it is: a trailing `\ ` is an escaped space that trimming would break.
    if current
        .lines()
        .any(|line| line.trim_end_matches('\r') == pattern)
    {
        return None;
    }
    let separator = if current.is_empty() || current.ends_with('\n') {
        ""
    } else {
        "\n"
    };
    Some(format!("{separator}{pattern}\n"))
}

/// Appends `pattern` to the `.gitignore` of the root (created when missing).
pub fn add_to_gitignore(ctx: &OpCtx, pattern: &str) -> Result<WorkingStatus, GitError> {
    check_pattern(pattern)?;
    let _write = ctx.stores.begin_write()?;
    let file = ctx.workdir.join(".gitignore");
    let current = match fs::read(&file) {
        Ok(bytes) => String::from_utf8_lossy(&bytes).into_owned(),
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => String::new(),
        Err(error) => return Err(GitError::other(format!("cannot read .gitignore: {error}"))),
    };
    if let Some(text) = appended(&current, pattern) {
        fs::OpenOptions::new()
            .create(true)
            .append(true)
            .open(&file)
            .and_then(|mut out| out.write_all(text.as_bytes()))
            .map_err(|error| GitError::other(format!("cannot write .gitignore: {error}")))?;
    }
    ctx.status()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn patterns_go_on_a_line_of_their_own_and_only_once() {
        assert_eq!(appended("", "*.log").as_deref(), Some("*.log\n"));
        assert_eq!(appended("target/\n", "*.log").as_deref(), Some("*.log\n"));
        assert_eq!(appended("target/", "*.log").as_deref(), Some("\n*.log\n"));
        assert_eq!(appended("a\n*.log\n", "*.log"), None);
        assert_eq!(appended("a\r\n*.log\r\n", "*.log"), None);
        assert_eq!(appended("", "/name\\ ").as_deref(), Some("/name\\ \n"));
    }

    #[test]
    fn only_one_line_patterns_are_accepted() {
        for bad in ["", "  ", "# note", "a\nb", "a\0b", "a\rb"] {
            assert!(check_pattern(bad).is_err(), "{bad:?}");
        }
        assert!(check_pattern("/build/").is_ok());
    }
}
