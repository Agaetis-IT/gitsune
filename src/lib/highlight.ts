import hljs from "highlight.js/lib/core";
import type { LanguageFn } from "highlight.js";
import type { DiffHunk } from "./api";

type Loader = () => Promise<{ default: LanguageFn }>;

/** Languages are loaded the first time a file needs them. */
const LANGUAGES: Record<string, Loader> = {
  typescript: () => import("highlight.js/lib/languages/typescript"),
  javascript: () => import("highlight.js/lib/languages/javascript"),
  json: () => import("highlight.js/lib/languages/json"),
  xml: () => import("highlight.js/lib/languages/xml"),
  css: () => import("highlight.js/lib/languages/css"),
  scss: () => import("highlight.js/lib/languages/scss"),
  rust: () => import("highlight.js/lib/languages/rust"),
  markdown: () => import("highlight.js/lib/languages/markdown"),
  yaml: () => import("highlight.js/lib/languages/yaml"),
  bash: () => import("highlight.js/lib/languages/bash"),
  python: () => import("highlight.js/lib/languages/python"),
  java: () => import("highlight.js/lib/languages/java"),
  csharp: () => import("highlight.js/lib/languages/csharp"),
  sql: () => import("highlight.js/lib/languages/sql"),
  ini: () => import("highlight.js/lib/languages/ini"),
  go: () => import("highlight.js/lib/languages/go"),
  c: () => import("highlight.js/lib/languages/c"),
  cpp: () => import("highlight.js/lib/languages/cpp"),
  ruby: () => import("highlight.js/lib/languages/ruby"),
  php: () => import("highlight.js/lib/languages/php"),
  kotlin: () => import("highlight.js/lib/languages/kotlin"),
  swift: () => import("highlight.js/lib/languages/swift"),
  lua: () => import("highlight.js/lib/languages/lua"),
  dockerfile: () => import("highlight.js/lib/languages/dockerfile"),
  perl: () => import("highlight.js/lib/languages/perl"),
  r: () => import("highlight.js/lib/languages/r"),
  scala: () => import("highlight.js/lib/languages/scala"),
  dart: () => import("highlight.js/lib/languages/dart"),
  groovy: () => import("highlight.js/lib/languages/groovy"),
  gradle: () => import("highlight.js/lib/languages/gradle"),
  haskell: () => import("highlight.js/lib/languages/haskell"),
  elixir: () => import("highlight.js/lib/languages/elixir"),
  erlang: () => import("highlight.js/lib/languages/erlang"),
  clojure: () => import("highlight.js/lib/languages/clojure"),
  ocaml: () => import("highlight.js/lib/languages/ocaml"),
  fsharp: () => import("highlight.js/lib/languages/fsharp"),
  objectivec: () => import("highlight.js/lib/languages/objectivec"),
  makefile: () => import("highlight.js/lib/languages/makefile"),
  cmake: () => import("highlight.js/lib/languages/cmake"),
  nginx: () => import("highlight.js/lib/languages/nginx"),
  diff: () => import("highlight.js/lib/languages/diff"),
  graphql: () => import("highlight.js/lib/languages/graphql"),
  protobuf: () => import("highlight.js/lib/languages/protobuf"),
  powershell: () => import("highlight.js/lib/languages/powershell"),
  vbnet: () => import("highlight.js/lib/languages/vbnet"),
  vbscript: () => import("highlight.js/lib/languages/vbscript"),
  less: () => import("highlight.js/lib/languages/less"),
  stylus: () => import("highlight.js/lib/languages/stylus"),
  latex: () => import("highlight.js/lib/languages/latex"),
  nix: () => import("highlight.js/lib/languages/nix"),
  julia: () => import("highlight.js/lib/languages/julia"),
  lisp: () => import("highlight.js/lib/languages/lisp"),
  scheme: () => import("highlight.js/lib/languages/scheme"),
  fortran: () => import("highlight.js/lib/languages/fortran"),
  delphi: () => import("highlight.js/lib/languages/delphi"),
  coffeescript: () => import("highlight.js/lib/languages/coffeescript"),
  livescript: () => import("highlight.js/lib/languages/livescript"),
  handlebars: () => import("highlight.js/lib/languages/handlebars"),
  twig: () => import("highlight.js/lib/languages/twig"),
  django: () => import("highlight.js/lib/languages/django"),
  erb: () => import("highlight.js/lib/languages/erb"),
  haml: () => import("highlight.js/lib/languages/haml"),
  properties: () => import("highlight.js/lib/languages/properties"),
  apache: () => import("highlight.js/lib/languages/apache"),
  awk: () => import("highlight.js/lib/languages/awk"),
  dos: () => import("highlight.js/lib/languages/dos"),
  elm: () => import("highlight.js/lib/languages/elm"),
  crystal: () => import("highlight.js/lib/languages/crystal"),
  d: () => import("highlight.js/lib/languages/d"),
  verilog: () => import("highlight.js/lib/languages/verilog"),
  vhdl: () => import("highlight.js/lib/languages/vhdl"),
  haxe: () => import("highlight.js/lib/languages/haxe"),
  nim: () => import("highlight.js/lib/languages/nim"),
  wasm: () => import("highlight.js/lib/languages/wasm"),
  glsl: () => import("highlight.js/lib/languages/glsl"),
  matlab: () => import("highlight.js/lib/languages/matlab"),
  tcl: () => import("highlight.js/lib/languages/tcl"),
  vim: () => import("highlight.js/lib/languages/vim"),
  prolog: () => import("highlight.js/lib/languages/prolog"),
  coq: () => import("highlight.js/lib/languages/coq"),
  ada: () => import("highlight.js/lib/languages/ada"),
  arduino: () => import("highlight.js/lib/languages/arduino"),
  applescript: () => import("highlight.js/lib/languages/applescript"),
  asciidoc: () => import("highlight.js/lib/languages/asciidoc"),
  puppet: () => import("highlight.js/lib/languages/puppet"),
  smalltalk: () => import("highlight.js/lib/languages/smalltalk"),
  stata: () => import("highlight.js/lib/languages/stata"),
  sas: () => import("highlight.js/lib/languages/sas"),
  vala: () => import("highlight.js/lib/languages/vala"),
  zephir: () => import("highlight.js/lib/languages/zephir"),
  thrift: () => import("highlight.js/lib/languages/thrift"),
  x86asm: () => import("highlight.js/lib/languages/x86asm"),
  llvm: () => import("highlight.js/lib/languages/llvm"),
  wren: () => import("highlight.js/lib/languages/wren"),
  dts: () => import("highlight.js/lib/languages/dts"),
  reasonml: () => import("highlight.js/lib/languages/reasonml"),
  scilab: () => import("highlight.js/lib/languages/scilab"),
  openscad: () => import("highlight.js/lib/languages/openscad"),
  gherkin: () => import("highlight.js/lib/languages/gherkin"),
  pgsql: () => import("highlight.js/lib/languages/pgsql"),
  xquery: () => import("highlight.js/lib/languages/xquery"),
};

const EXTENSIONS: Record<string, string> = {
  ts: "typescript",
  tsx: "typescript",
  mts: "typescript",
  cts: "typescript",
  js: "javascript",
  jsx: "javascript",
  mjs: "javascript",
  cjs: "javascript",
  json: "json",
  html: "xml",
  htm: "xml",
  xml: "xml",
  svg: "xml",
  vue: "xml",
  css: "css",
  scss: "scss",
  rs: "rust",
  md: "markdown",
  yml: "yaml",
  yaml: "yaml",
  sh: "bash",
  bash: "bash",
  zsh: "bash",
  py: "python",
  java: "java",
  cs: "csharp",
  sql: "sql",
  toml: "ini",
  ini: "ini",
  go: "go",
  c: "c",
  h: "c",
  cpp: "cpp",
  cc: "cpp",
  hpp: "cpp",
  rb: "ruby",
  rake: "ruby",
  gemspec: "ruby",
  ru: "ruby",
  php: "php",
  kt: "kotlin",
  kts: "kotlin",
  swift: "swift",
  lua: "lua",
  dockerfile: "dockerfile",
  pl: "perl",
  pm: "perl",
  t: "perl",
  r: "r",
  scala: "scala",
  sc: "scala",
  sbt: "scala",
  dart: "dart",
  groovy: "groovy",
  gvy: "groovy",
  gradle: "gradle",
  hs: "haskell",
  lhs: "haskell",
  ex: "elixir",
  exs: "elixir",
  erl: "erlang",
  hrl: "erlang",
  clj: "clojure",
  cljs: "clojure",
  cljc: "clojure",
  edn: "clojure",
  ml: "ocaml",
  mli: "ocaml",
  fs: "fsharp",
  fsx: "fsharp",
  fsi: "fsharp",
  m: "objectivec",
  mm: "objectivec",
  mk: "makefile",
  mak: "makefile",
  cmake: "cmake",
  nginx: "nginx",
  diff: "diff",
  patch: "diff",
  graphql: "graphql",
  gql: "graphql",
  proto: "protobuf",
  ps1: "powershell",
  psm1: "powershell",
  psd1: "powershell",
  vb: "vbnet",
  vbs: "vbscript",
  less: "less",
  styl: "stylus",
  tex: "latex",
  sty: "latex",
  cls: "latex",
  nix: "nix",
  jl: "julia",
  lisp: "lisp",
  lsp: "lisp",
  cl: "lisp",
  el: "lisp",
  scm: "scheme",
  ss: "scheme",
  rkt: "scheme",
  f90: "fortran",
  f95: "fortran",
  f03: "fortran",
  f08: "fortran",
  for: "fortran",
  f: "fortran",
  pas: "delphi",
  dpr: "delphi",
  coffee: "coffeescript",
  ls: "livescript",
  hbs: "handlebars",
  handlebars: "handlebars",
  mustache: "handlebars",
  twig: "twig",
  jinja: "django",
  jinja2: "django",
  j2: "django",
  erb: "erb",
  haml: "haml",
  properties: "properties",
  htaccess: "apache",
  awk: "awk",
  bat: "dos",
  cmd: "dos",
  elm: "elm",
  cr: "crystal",
  d: "d",
  v: "verilog",
  sv: "verilog",
  svh: "verilog",
  vhd: "vhdl",
  vhdl: "vhdl",
  hx: "haxe",
  nim: "nim",
  wat: "wasm",
  wast: "wasm",
  glsl: "glsl",
  vert: "glsl",
  frag: "glsl",
  matlab: "matlab",
  tcl: "tcl",
  vim: "vim",
  pro: "prolog",
  coq: "coq",
  adb: "ada",
  ads: "ada",
  ino: "arduino",
  applescript: "applescript",
  scpt: "applescript",
  adoc: "asciidoc",
  asciidoc: "asciidoc",
  pp: "puppet",
  st: "smalltalk",
  do: "stata",
  ado: "stata",
  sas: "sas",
  vala: "vala",
  zep: "zephir",
  thrift: "thrift",
  asm: "x86asm",
  s: "x86asm",
  ll: "llvm",
  wren: "wren",
  dts: "dts",
  dtsi: "dts",
  re: "reasonml",
  rei: "reasonml",
  sci: "scilab",
  sce: "scilab",
  scad: "openscad",
  feature: "gherkin",
  psql: "pgsql",
  pgsql: "pgsql",
  xq: "xquery",
  xqy: "xquery",
  xquery: "xquery",
};

/** Well-known files that have no extension (or whose name is the extension). */
const FILE_NAMES: Record<string, string> = {
  gemfile: "ruby",
  rakefile: "ruby",
  guardfile: "ruby",
  podfile: "ruby",
  dockerfile: "dockerfile",
  makefile: "makefile",
  gnumakefile: "makefile",
  "cmakelists.txt": "cmake",
  jenkinsfile: "groovy",
  vagrantfile: "ruby",
  brewfile: "ruby",
  procfile: "yaml",
  ".bashrc": "bash",
  ".zshrc": "bash",
  ".profile": "bash",
  ".htaccess": "apache",
  "nginx.conf": "nginx",
  pipfile: "ini",
  justfile: "makefile",
};

/** Language name for a file path, `null` when we do not highlight it. */
export function languageForPath(path: string): string | null {
  const name = path.split("/").pop() ?? path;
  const byName = FILE_NAMES[name.toLowerCase()];
  if (byName) return byName;
  const dot = name.lastIndexOf(".");
  if (dot <= 0) return null;
  return EXTENSIONS[name.slice(dot + 1).toLowerCase()] ?? null;
}

export function escapeHtml(text: string): string {
  return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

/** Registers a language the first time it is needed; `false` if it cannot be loaded. */
async function loadLanguage(language: string): Promise<boolean> {
  try {
    if (!hljs.getLanguage(language)) {
      hljs.registerLanguage(language, (await LANGUAGES[language]()).default);
    }
    return true;
  } catch {
    return false;
  }
}

/** Turns one line of code into HTML (every character of the input is escaped). */
export type LineHighlighter = (line: string) => string;

/**
 * Highlighter for the language of `path`, or `null` if it is unknown or fails to load.
 * Lines are highlighted one by one, so tokens spanning several lines (block comments,
 * template strings) are not recognised: this is deliberately light.
 */
export async function highlighterFor(path: string): Promise<LineHighlighter | null> {
  const language = languageForPath(path);
  if (!language || !(await loadLanguage(language))) return null;
  return (line) => hljs.highlight(line, { language, ignoreIllegals: true }).value;
}

/** Turns lines of code, read together, into one piece of HTML per line (all escaped). */
export type BlockHighlighter = (lines: readonly string[]) => string[];

/**
 * Cuts highlighted HTML at its line breaks. A token that spans lines (a block comment, a
 * template string) is closed at the end of each line and opened again on the next, so every
 * line is valid HTML on its own.
 */
export function splitHighlighted(html: string): string[] {
  const lines: string[] = [];
  const open: string[] = [];
  let current = "";
  for (const [token] of html.matchAll(/<span[^>]*>|<\/span>|\n|[^<\n]+/g)) {
    if (token === "\n") {
      lines.push(current + "</span>".repeat(open.length));
      current = open.join("");
    } else if (token === "</span>") {
      open.pop();
      current += token;
    } else {
      if (token.startsWith("<span")) open.push(token);
      current += token;
    }
  }
  lines.push(current + "</span>".repeat(open.length));
  return lines;
}

/**
 * Highlighter that reads lines together, so tokens spanning several lines are recognised (as
 * far as the lines given go: a hunk that starts inside a comment cannot know it). `null` when
 * the language is unknown or fails to load.
 */
export async function blockHighlighterFor(path: string): Promise<BlockHighlighter | null> {
  const language = languageForPath(path);
  if (!language || !(await loadLanguage(language))) return null;
  return (lines) => {
    if (lines.length === 0) return [];
    const html = hljs.highlight(lines.join("\n"), { language, ignoreIllegals: true }).value;
    const split = splitHighlighted(html);
    // Never expected; if it happens, plain text is better than a shifted picture.
    return split.length === lines.length ? split : lines.map(escapeHtml);
  };
}

/**
 * The HTML of every line of a diff, read side by side: the old side (context and removed lines)
 * and the new side (context and added lines) of each hunk are highlighted as blocks. Keys are
 * `o<old line number>` and `n<new line number>`.
 */
export function highlightHunks(
  hunks: readonly DiffHunk[],
  highlight: BlockHighlighter,
): Map<string, string> {
  const html = new Map<string, string>();
  for (const hunk of hunks) {
    const old = hunk.lines.filter((line) => line.kind !== "add");
    const now = hunk.lines.filter((line) => line.kind !== "delete");
    highlight(old.map((line) => line.text)).forEach((h, i) => html.set(`o${old[i].oldNo}`, h));
    highlight(now.map((line) => line.text)).forEach((h, i) => html.set(`n${now[i].newNo}`, h));
  }
  return html;
}
