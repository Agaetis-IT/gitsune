/** A line that can be added to the `.gitignore` of the root for a file, and how it reads. */
export interface IgnoreChoice {
  pattern: string;
  label: string;
}

/**
 * What a file can be ignored by: the file itself, every file with its extension, and the folder
 * it is in. Patterns that name a path start with `/` so they only match from the root.
 */
export function ignoreChoices(path: string): IgnoreChoice[] {
  const slash = path.lastIndexOf("/");
  const name = path.slice(slash + 1);
  const dot = name.lastIndexOf(".");
  const choices: IgnoreChoice[] = [{ pattern: `/${path}`, label: `Ignore ${name}` }];
  if (dot > 0 && dot < name.length - 1) {
    const ext = name.slice(dot + 1);
    choices.push({ pattern: `*.${ext}`, label: `Ignore every *.${ext} file` });
  }
  if (slash > 0) {
    const dir = path.slice(0, slash);
    choices.push({ pattern: `/${dir}/`, label: `Ignore the folder ${dir}/` });
  }
  return choices;
}
