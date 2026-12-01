//! The commits that changed one file, following its renames (`git log --follow`).

use serde::Serialize;

use super::cli::{GitError, RunOptions};
use super::commit_detail::ChangeStatus;
use super::ops::{OpCtx, check_paths};

/// Commits listed at most.
const MAX_ENTRIES: usize = 500;

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct FileHistoryEntry {
    pub id: String,
    pub summary: String,
    pub author: String,
    /// Author time, seconds since the Unix epoch.
    pub time: i64,
    /// The path of the file in that commit (it changes across renames).
    pub path: String,
    /// The path before the commit, when the commit renamed or copied the file.
    pub old_path: Option<String>,
    pub status: ChangeStatus,
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct FileHistory {
    pub entries: Vec<FileHistoryEntry>,
    /// More commits changed the file than are listed.
    pub truncated: bool,
}

const RECORD: char = '\u{1e}';
const FIELD: char = '\u{1f}';

fn status_of(code: &str) -> ChangeStatus {
    match code.chars().next() {
        Some('A') => ChangeStatus::Added,
        Some('D') => ChangeStatus::Deleted,
        Some('R') => ChangeStatus::Renamed,
        Some('C') => ChangeStatus::Copied,
        Some('T') => ChangeStatus::TypeChanged,
        _ => ChangeStatus::Modified,
    }
}

/// Reads records written with `--format=%x1e%H%x1f%an%x1f%at%x1f%s --name-status`.
fn parse(output: &str) -> Vec<FileHistoryEntry> {
    output
        .split(RECORD)
        .filter_map(|record| {
            let mut lines = record.lines();
            let header = lines.next()?;
            let mut fields = header.splitn(4, FIELD);
            let (id, author, time, summary) = (
                fields.next()?,
                fields.next()?,
                fields.next()?,
                fields.next()?,
            );
            let change = lines.find(|line| !line.trim().is_empty())?;
            let parts: Vec<&str> = change.split('\t').collect();
            let (old_path, path) = match parts.as_slice() {
                [_, old, new] => (Some((*old).to_string()), (*new).to_string()),
                [_, path] => (None, (*path).to_string()),
                _ => return None,
            };
            Some(FileHistoryEntry {
                id: id.to_string(),
                summary: summary.to_string(),
                author: author.to_string(),
                time: time.parse().unwrap_or_default(),
                path,
                old_path,
                status: status_of(parts[0]),
            })
        })
        .collect()
}

/// The commits that changed `path` (as it is named now), newest first.
pub fn file_history(ctx: &OpCtx, path: &str) -> Result<FileHistory, GitError> {
    check_paths(&[path.to_string()])?;
    let limit = format!("-n{}", MAX_ENTRIES + 1);
    let output = ctx.runner().run(
        ctx.workdir,
        &[
            "-c",
            "core.quotePath=false",
            "log",
            "--follow",
            "--format=%x1e%H%x1f%an%x1f%at%x1f%s",
            "--name-status",
            &limit,
            "--",
            path,
        ],
        RunOptions::background(),
    )?;
    let mut entries = parse(&output.stdout_text());
    let truncated = entries.len() > MAX_ENTRIES;
    entries.truncate(MAX_ENTRIES);
    Ok(FileHistory { entries, truncated })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_commits_with_their_path_and_renames() {
        let output = "\u{1e}aaa\u{1f}Sam Sample\u{1f}1700000000\u{1f}Rename it\n\nR090\told name.rs\tnew name.rs\n\
                      \u{1e}bbb\u{1f}Eve Example\u{1f}1600000000\u{1f}Add: with a colon\n\nA\told name.rs\n";
        let entries = parse(output);
        assert_eq!(entries.len(), 2);
        assert_eq!(entries[0].path, "new name.rs");
        assert_eq!(entries[0].old_path.as_deref(), Some("old name.rs"));
        assert_eq!(entries[0].status, ChangeStatus::Renamed);
        assert_eq!(entries[1].summary, "Add: with a colon");
        assert_eq!(entries[1].time, 1_600_000_000);
        assert_eq!(entries[1].status, ChangeStatus::Added);
        assert!(parse("").is_empty());
    }
}
