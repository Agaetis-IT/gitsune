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

/// The arguments of `git difftool` for what the user looks at: the changes from `base` to `id`
/// (`base` defaults to the parent of `id`), or, without `id`, those of the working tree (against
/// the index, or `staged`: the index against HEAD). `path` narrows it to one file. The tool is
/// the one set in the git configuration of the user.
pub fn difftool_args(
    base: Option<&str>,
    id: Option<&str>,
    staged: bool,
    path: Option<&str>,
) -> Result<Vec<String>, String> {
    let mut args: Vec<String> = ["difftool", "--no-prompt"].map(String::from).to_vec();
    match (base, id) {
        (_, Some(id)) => {
            check_rev(id)?;
            match base {
                Some(base) => {
                    check_rev(base)?;
                    args.push(base.to_string());
                }
                None => args.push(format!("{id}^")),
            }
            args.push(id.to_string());
        }
        (Some(_), None) => return Err("a comparison needs two commits".to_string()),
        (None, None) if staged => args.push("--cached".to_string()),
        (None, None) => {}
    }
    args.push("--".to_string());
    if let Some(path) = path {
        check_repo_path(path)?;
        args.push(path.to_string());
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
        let args = |base, id, staged, path| difftool_args(base, id, staged, path).unwrap();
        assert_eq!(
            args(None, Some(abc), false, Some("a b.rs")),
            [
                "difftool",
                "--no-prompt",
                "abcdef1234^",
                "abcdef1234",
                "--",
                "a b.rs"
            ]
        );
        assert_eq!(
            args(Some("1234abcd"), Some(abc), false, None),
            ["difftool", "--no-prompt", "1234abcd", "abcdef1234", "--"]
        );
        assert_eq!(
            args(None, None, true, Some("x.rs")),
            ["difftool", "--no-prompt", "--cached", "--", "x.rs"]
        );
        assert_eq!(
            args(None, None, false, None),
            ["difftool", "--no-prompt", "--"]
        );
    }

    #[test]
    fn difftool_refuses_anything_that_could_be_an_option_or_leave_the_repository() {
        for id in ["--output=/tmp/x", "main", "zz11zz", "ab", ""] {
            assert!(
                difftool_args(None, Some(id), false, None).is_err(),
                "{id:?}"
            );
        }
        assert!(difftool_args(Some("--x"), Some("abcdef12"), false, None).is_err());
        assert!(difftool_args(Some("abcdef12"), None, false, None).is_err());
        for path in ["", "../x", "/etc/passwd", "a/../../b", "a\nb"] {
            assert!(
                difftool_args(None, None, false, Some(path)).is_err(),
                "{path:?}"
            );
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
