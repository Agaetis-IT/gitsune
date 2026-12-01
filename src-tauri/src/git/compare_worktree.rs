//! A commit compared with the working tree as it is now (staged or not): the files that differ
//! and the diff of each. Untracked files are not part of it, as with `git diff <commit>`.

use super::cli::{GitError, RunOptions};
use super::commit_detail::{ChangeStatus, FileChange, FileDiff};
use super::ops::{OpCtx, check_paths, diff_of_specs};

/// A commit id given by the interface: hexadecimal only, so it can never be read as an option.
fn check_id(id: &str) -> Result<(), GitError> {
    if (4..=64).contains(&id.len()) && id.chars().all(|c| c.is_ascii_hexdigit()) {
        Ok(())
    } else {
        Err(GitError::other("The commit id is not valid."))
    }
}

/// Reads the output of `git diff --name-status -z`: a status, then one path (two for a rename
/// or a copy), each ended by NUL.
fn parse_name_status(output: &str) -> Vec<FileChange> {
    let mut parts = output.split('\0').filter(|part| !part.is_empty());
    let mut files = Vec::new();
    while let Some(code) = parts.next() {
        let two_paths = code.starts_with('R') || code.starts_with('C');
        let first = parts.next();
        let (old_path, path) = if two_paths {
            (first, parts.next())
        } else {
            (None, first)
        };
        let Some(path) = path else { break };
        let status = match code.chars().next() {
            Some('A') => ChangeStatus::Added,
            Some('D') => ChangeStatus::Deleted,
            Some('R') => ChangeStatus::Renamed,
            Some('C') => ChangeStatus::Copied,
            Some('T') => ChangeStatus::TypeChanged,
            _ => ChangeStatus::Modified,
        };
        files.push(FileChange {
            path: path.to_string(),
            old_path: old_path.map(str::to_string),
            status,
            additions: None,
            deletions: None,
            binary: false,
        });
    }
    files.sort_by(|a, b| a.path.cmp(&b.path));
    files
}

/// The files of the working tree that differ from commit `id`.
pub fn worktree_compare_files(ctx: &OpCtx, id: &str) -> Result<Vec<FileChange>, GitError> {
    check_id(id)?;
    let output = ctx.runner().run(
        ctx.workdir,
        &["diff", "--name-status", "-z", "-M", id, "--"],
        RunOptions::background(),
    )?;
    Ok(parse_name_status(&output.stdout_text()))
}

/// Diff of one file from commit `id` (old side) to the working tree.
pub fn worktree_compare_diff(
    ctx: &OpCtx,
    id: &str,
    path: &str,
    old_path: Option<&str>,
    force: bool,
) -> Result<FileDiff, GitError> {
    check_id(id)?;
    check_paths(&[path.to_string()])?;
    let old_at = old_path.unwrap_or(path);
    diff_of_specs(ctx, path, old_at, &format!("{id}:{old_at}"), None, force)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn name_status_reads_every_kind_of_change() {
        let files = parse_name_status("M\0b.rs\0R087\0old.rs\0new.rs\0A\0a.rs\0D\0gone.rs\0");
        let summary: Vec<_> = files
            .iter()
            .map(|f| (f.path.as_str(), f.old_path.as_deref(), f.status))
            .collect();
        assert_eq!(
            summary,
            [
                ("a.rs", None, ChangeStatus::Added),
                ("b.rs", None, ChangeStatus::Modified),
                ("gone.rs", None, ChangeStatus::Deleted),
                ("new.rs", Some("old.rs"), ChangeStatus::Renamed),
            ]
        );
        assert!(parse_name_status("").is_empty());
    }

    #[test]
    fn ids_that_could_be_options_are_refused() {
        for id in ["--cached", "HEAD", "", "abc"] {
            assert!(check_id(id).is_err(), "{id:?}");
        }
        assert!(check_id("abcdef12").is_ok());
    }
}
