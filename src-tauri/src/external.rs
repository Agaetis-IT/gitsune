//! Opening things outside the application: web pages, an editor, a terminal. How each is started
//! on each system is in [`crate::platform`]; this module checks what is asked.

use std::path::{Component, Path, PathBuf};

/// An address the application may open: `https` only, without spaces or control characters, so a
/// crafted value cannot pass an option to `open` or reach a local file or another program.
pub fn check_web_url(url: &str) -> Result<(), String> {
    let rest = url
        .strip_prefix("https://")
        .ok_or_else(|| "only https addresses are opened".to_string())?;
    if rest.is_empty()
        || rest.starts_with('/')
        || url.chars().any(|c| c.is_whitespace() || c.is_control())
    {
        return Err("the address is not valid".to_string());
    }
    Ok(())
}

/// A path inside the working directory: relative, without `..`, and existing (what is opened
/// must be there).
pub fn inside_workdir(workdir: &Path, relative: &str) -> Result<PathBuf, String> {
    let path = Path::new(relative);
    let safe = path
        .components()
        .all(|part| matches!(part, Component::Normal(_) | Component::CurDir));
    if relative.is_empty() || path.is_absolute() || !safe {
        return Err("the path is not inside the repository".to_string());
    }
    let full = workdir.join(path);
    if !full.exists() {
        return Err(format!("{relative} does not exist"));
    }
    Ok(full)
}

/// A commit id as typed in a command line: hexadecimal only, so it can never be an option.
fn check_rev(rev: &str) -> Result<(), String> {
    if (4..=64).contains(&rev.len()) && rev.chars().all(|c| c.is_ascii_hexdigit()) {
        Ok(())
    } else {
        Err("the commit id is not valid".to_string())
    }
}

/// A path of the repository, which may no longer exist (a deleted file): relative, without `..`
/// or control characters.
fn check_repo_path(relative: &str) -> Result<(), String> {
    let path = Path::new(relative);
    let safe = path
        .components()
        .all(|part| matches!(part, Component::Normal(_) | Component::CurDir));
    if relative.is_empty() || path.is_absolute() || !safe || relative.chars().any(char::is_control)
    {
        Err("the path is not inside the repository".to_string())
    } else {
        Ok(())
    }
}

/// What a `git difftool` shows.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum DiffSides<'a> {
    /// From commit (or tree) `base` to commit `id`.
    Commits { base: &'a str, id: &'a str },
    /// From commit `id` to the working tree.
    CommitToWorktree(&'a str),
    /// The working tree against the index, or (`staged`) the index against HEAD.
    Worktree { staged: bool },
}

/// The arguments of `git difftool` for `sides`, narrowed to `paths` (both names of a renamed
/// file, so that each side finds it). The tool is the one of the git configuration of the user.
pub fn difftool_args(sides: DiffSides<'_>, paths: &[&str]) -> Result<Vec<String>, String> {
    let mut args: Vec<String> = ["difftool", "--no-prompt"].map(String::from).to_vec();
    match sides {
        DiffSides::Commits { base, id } => {
            check_rev(base)?;
            check_rev(id)?;
            args.extend([base.to_string(), id.to_string()]);
        }
        DiffSides::CommitToWorktree(id) => {
            check_rev(id)?;
            args.push(id.to_string());
        }
        DiffSides::Worktree { staged: true } => args.push("--cached".to_string()),
        DiffSides::Worktree { staged: false } => {}
    }
    args.push("--".to_string());
    for path in paths {
        check_repo_path(path)?;
        if !args.iter().any(|arg| arg == path) {
            args.push((*path).to_string());
        }
    }
    Ok(args)
}

pub fn open_url(url: &str) -> Result<(), String> {
    check_web_url(url)?;
    crate::platform::launch(&crate::platform::open_url(
        crate::platform::Os::current(),
        url,
    ))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_plain_https_addresses_are_opened() {
        assert!(check_web_url("https://github.com/a/b/compare/x?expand=1").is_ok());
        for bad in [
            "http://github.com",
            "file:///etc/passwd",
            "-a Calculator",
            "https://",
            "https:///x",
            "https://a b.com",
            "https://a.com/\n",
            "javascript:alert(1)",
        ] {
            assert!(check_web_url(bad).is_err(), "{bad}");
        }
    }

    #[test]
    fn difftool_arguments_cover_commits_comparisons_and_the_working_tree() {
        let abc = "abcdef1234";
        let args = |sides, paths: &[&str]| difftool_args(sides, paths).unwrap();
        assert_eq!(
            args(
                DiffSides::Commits {
                    base: "1234abcd",
                    id: abc
                },
                &["old.rs", "a b.rs"]
            ),
            [
                "difftool",
                "--no-prompt",
                "1234abcd",
                abc,
                "--",
                "old.rs",
                "a b.rs"
            ]
        );
        assert_eq!(
            args(DiffSides::CommitToWorktree(abc), &["x.rs", "x.rs"]),
            ["difftool", "--no-prompt", abc, "--", "x.rs"]
        );
        assert_eq!(
            args(DiffSides::Worktree { staged: true }, &["x.rs"]),
            ["difftool", "--no-prompt", "--cached", "--", "x.rs"]
        );
        assert_eq!(
            args(DiffSides::Worktree { staged: false }, &[]),
            ["difftool", "--no-prompt", "--"]
        );
    }

    #[test]
    fn difftool_refuses_anything_that_could_be_an_option_or_leave_the_repository() {
        for id in ["--output=/tmp/x", "main", "zz11zz", "ab", ""] {
            assert!(
                difftool_args(DiffSides::CommitToWorktree(id), &[]).is_err(),
                "{id:?}"
            );
            let sides = DiffSides::Commits {
                base: id,
                id: "abcdef12",
            };
            assert!(difftool_args(sides, &[]).is_err(), "{id:?}");
        }
        for path in ["", "../x", "/etc/passwd", "a/../../b", "a\nb"] {
            let sides = DiffSides::Worktree { staged: false };
            assert!(difftool_args(sides, &[path]).is_err(), "{path:?}");
        }
    }

    #[test]
    fn paths_stay_inside_the_repository() {
        let dir = tempfile::TempDir::new().unwrap();
        std::fs::create_dir(dir.path().join("src")).unwrap();
        std::fs::write(dir.path().join("src/a.rs"), "").unwrap();
        assert!(inside_workdir(dir.path(), "src/a.rs").is_ok());
        assert!(inside_workdir(dir.path(), "./src").is_ok());
        for bad in ["", "../x", "src/../../x", "/etc/passwd", "missing.txt"] {
            assert!(inside_workdir(dir.path(), bad).is_err(), "{bad:?}");
        }
    }
}
