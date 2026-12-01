import { describe, expect, it } from "vitest";
import { addCoAuthor, coAuthorLine } from "./coAuthors";

const sam = { name: "Sam Sample", email: "sam@example.com" };
const eve = { name: "Eve Example", email: "eve@example.com" };

describe("addCoAuthor", () => {
  it("writes the trailer git hosts read", () => {
    expect(coAuthorLine(sam)).toBe("Co-authored-by: Sam Sample <sam@example.com>");
  });

  it("starts an empty description with the trailer", () => {
    expect(addCoAuthor("", sam)).toBe(coAuthorLine(sam));
  });

  it("leaves a blank line after the text, but none between trailers", () => {
    const once = addCoAuthor("Explain the change.\n", sam);
    expect(once).toBe(`Explain the change.\n\n${coAuthorLine(sam)}`);
    expect(addCoAuthor(once, eve)).toBe(`${once}\n${coAuthorLine(eve)}`);
  });

  it("does not take a sentence with a colon for a trailer", () => {
    expect(addCoAuthor("Fix the parser.\nNote: see the issue", sam)).toBe(
      `Fix the parser.\nNote: see the issue\n\n${coAuthorLine(sam)}`,
    );
    expect(addCoAuthor("Text\n\nSigned-off-by: Eve <eve@example.com>", sam)).toBe(
      `Text\n\nSigned-off-by: Eve <eve@example.com>\n${coAuthorLine(sam)}`,
    );
  });

  it("does not credit the same person twice", () => {
    const once = addCoAuthor("", sam);
    expect(addCoAuthor(once, sam)).toBe(once);
  });
});
