import type { AuthorCount } from "./api";

/** The trailer git hosts read to credit a commit to several people. */
export const coAuthorLine = (author: Pick<AuthorCount, "name" | "email">): string =>
  `Co-authored-by: ${author.name} <${author.email}>`;

const TRAILER = /^[A-Za-z-]+: .+$/;

/**
 * The description with a `Co-authored-by` line for `author` at its end. Trailers must be in the
 * last paragraph, so a blank line separates them from the text unless the description already
 * ends with trailers. Adding someone already credited changes nothing.
 */
export function addCoAuthor(body: string, author: Pick<AuthorCount, "name" | "email">): string {
  const line = coAuthorLine(author);
  const trimmed = body.replace(/\s+$/, "");
  if (trimmed.split("\n").some((existing) => existing.trim() === line)) return body;
  if (trimmed === "") return line;
  const last = trimmed.split("\n").pop() ?? "";
  return TRAILER.test(last) ? `${trimmed}\n${line}` : `${trimmed}\n\n${line}`;
}
