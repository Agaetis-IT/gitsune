import DOMPurify from "dompurify";
import { Marked } from "marked";

const parser = new Marked({ gfm: true, breaks: false });
// Raw HTML written in the notes is shown as text, never rendered.
parser.use({
  renderer: {
    html: ({ text }) => text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;"),
  },
});

const ALLOWED_TAGS = [
  "h1",
  "h2",
  "h3",
  "h4",
  "h5",
  "h6",
  "p",
  "br",
  "hr",
  "ul",
  "ol",
  "li",
  "strong",
  "em",
  "del",
  "code",
  "pre",
  "blockquote",
  "a",
  "table",
  "thead",
  "tbody",
  "tr",
  "th",
  "td",
  "input",
];

/**
 * Turns the Markdown of a release into safe HTML: headings, lists, emphasis, code, quotes,
 * tables and links. Raw HTML, images, styles and every address that is not `https` are dropped,
 * so the result can go into `v-html`.
 */
export function renderMarkdown(source: string): string {
  const html = parser.parse(source, { async: false });
  return DOMPurify.sanitize(html, {
    ALLOWED_TAGS,
    ALLOWED_ATTR: ["href", "title", "type", "checked", "disabled"],
    ALLOWED_URI_REGEXP: /^https:\/\//i,
  });
}

/**
 * The address of a link clicked inside rendered notes, when it may be opened in the system
 * browser (`https` only); otherwise `null`.
 */
export function linkTarget(target: EventTarget | null): string | null {
  const anchor = (target as Element | null)?.closest?.("a");
  const href = anchor?.getAttribute("href") ?? "";
  return /^https:\/\/[^\s]+$/i.test(href) ? href : null;
}
