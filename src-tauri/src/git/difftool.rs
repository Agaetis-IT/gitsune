//! What `git difftool` needs to know about a repository before it is started.

use super::cli::RunOptions;
use super::ops::OpCtx;

/// The tree of an empty commit: what a root commit is compared with.
pub const EMPTY_TREE: &str = "4b825dc642cb6eb9a060e54bf8d69288fbee4904";

/// The first parent of commit `id`, or the empty tree for a root commit.
pub fn parent_or_empty_tree(ctx: &OpCtx, id: &str) -> String {
    let spec = format!("{id}^");
    ctx.runner()
        .run_raw(
            ctx.workdir,
            &["rev-parse", "--verify", "--quiet", &spec],
            RunOptions::background(),
        )
        .ok()
        .filter(|output| output.code == 0)
        .map(|output| output.stdout_text().trim().to_string())
        .filter(|parent| !parent.is_empty())
        .unwrap_or_else(|| EMPTY_TREE.to_string())
}

/// Whether the git configuration names a diff tool (`diff.tool`, or `merge.tool`, which
/// `git difftool` falls back to). Without one, git guesses, and may start a terminal tool such as
/// vimdiff that nobody can see.
pub fn diff_tool_configured(ctx: &OpCtx) -> bool {
    ["diff.tool", "merge.tool"].iter().any(|key| {
        ctx.runner()
            .run_raw(
                ctx.workdir,
                &["config", "--get", key],
                RunOptions::background(),
            )
            .is_ok_and(|output| output.code == 0 && !output.stdout_text().trim().is_empty())
    })
}
