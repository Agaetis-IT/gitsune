/** A line that can be added to the `.gitignore` of the root for a file, and how it reads. */
export interface IgnoreChoice {
  pattern: string;
  label: string;
}

/**
 * A name as a `.gitignore` pattern matching only itself: the glob characters (`*`, `?`, `[`,
 * `]`, `\`) are escaped, and so are a leading `!` or `#` and trailing spaces, which git would
 * otherwise read as a negation, a comment or nothing.
 */
export function escapeIgnore(name: string): string {
  const escaped = name.replace(/[*?[\]\\]/g, (c) => `\\${c}`).replace(/^[!#]/, (c) => `\\${c}`);
  return escaped.replace(/ +$/, (spaces) => spaces.replace(/ /g, "\\ "));
}

/**
 * What a file can be ignored by: the file itself, every file with its extension, and the folder
 * it is in. Patterns that name a path start with `/` so they only match from the root. An
 * untracked folder (listed as `dir/`) is offered as itself only.
 */
export function ignoreChoices(path: string): IgnoreChoice[] {
  const escapedPath = path.split("/").map(escapeIgnore).join("/");
  if (path.endsWith("/")) {
    return [{ pattern: `/${escapedPath}`, label: `Ignore the folder ${path}` }];
  }
  const slash = path.lastIndexOf("/");
  const name = path.slice(slash + 1);
  const dot = name.lastIndexOf(".");
  const choices: IgnoreChoice[] = [{ pattern: `/${escapedPath}`, label: `Ignore ${name}` }];
  if (dot > 0 && dot < name.length - 1) {
    const ext = name.slice(dot + 1);
    choices.push({ pattern: `*.${escapeIgnore(ext)}`, label: `Ignore every *.${ext} file` });
  }
  if (slash > 0) {
    const dir = path.slice(0, slash);
    choices.push({
      pattern: `/${escapedPath.slice(0, escapedPath.lastIndexOf("/"))}/`,
      label: `Ignore the folder ${dir}/`,
    });
  }
  return choices;
}
