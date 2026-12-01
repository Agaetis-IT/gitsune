//! Commits whose changes add or remove some text (`git log -S`) or touch lines matching a regular
//! expression (`git log -G`): a search in the content of the diffs, not in the messages.

use super::cli::{GitError, RunOptions};
use super::ops::OpCtx;

/// The `git log` arguments of a content search. The text is attached to its option, so it can
/// never be read as an option of its own.
fn log_args(text: &str, regex: bool, limit: usize) -> Result<Vec<String>, GitError> {
    if text.is_empty() || text.contains('\0') {
        return Err(GitError::other("The text to search for is not valid."));
    }
    let pickaxe = if regex {
        format!("-G{text}")
    } else {
        format!("-S{text}")
    };
    Ok(vec![
        "log".to_string(),
        // What the graph shows: not the stash nor the app's own snapshots (`refs/gitsune/`).
        "--branches".to_string(),
        "--remotes".to_string(),
        "--tags".to_string(),
        "HEAD".to_string(),
        "--format=%H".to_string(),
        format!("-n{limit}"),
        pickaxe,
        "--".to_string(),
    ])
}

/// The ids of the commits, newest first, whose diff adds or removes `text` (or, with `regex`,
/// changes a line matching it). At most `limit`.
pub fn commits_changing(
    ctx: &OpCtx,
    text: &str,
    regex: bool,
    limit: usize,
) -> Result<Vec<String>, GitError> {
    let args = log_args(text, regex, limit)?;
    let args: Vec<&str> = args.iter().map(String::as_str).collect();
    let output = ctx
        .runner()
        .run(ctx.workdir, &args, RunOptions::background())?;
    Ok(output
        .stdout_text()
        .lines()
        .map(str::trim)
        .filter(|line| !line.is_empty())
        .map(str::to_string)
        .collect())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_text_stays_attached_to_its_option() {
        let args = log_args("--output=x", false, 10).unwrap();
        assert_eq!(args[7], "-S--output=x");
        assert_eq!(log_args("fn \\w+", true, 10).unwrap()[7], "-Gfn \\w+");
        assert!(log_args("", false, 10).is_err());
    }
}
