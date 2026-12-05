import { findDuplicates } from "./duplicates.js";
import { contentHash, normalize } from "./parsed-question.js";
import { parseTextFormat } from "./text-format.js";

describe("normalization and duplicates", () => {
  it("ignores case, spaces, apostrophe shapes and option order", () => {
    expect(normalize("  Oʻzbek   TILI\n")).toBe("o'zbek tili");
    expect(normalize("G‘alla")).toBe(normalize("g'alla"));
    expect(contentHash("Savol?", [{ text: "A" }, { text: "B" }])).toBe(
      contentHash(" savol? ", [{ text: "b" }, { text: "a" }]),
    );
    expect(contentHash("Savol?", [{ text: "A" }])).not.toBe(
      contentHash("Savol!", [{ text: "A" }]),
    );
  });

  it("finds repeats in the file and questions the subject already has", () => {
    const { questions } = parseTextFormat(
      [
        "## Bir?",
        "+a",
        "-b",
        "## Ikki?",
        "+a",
        "-b",
        "## BIR?",
        "-b",
        "+a",
        "## Uch?",
        "+a",
        "-b",
      ].join("\n"),
    );
    const existing = new Set([questions[3]!.contentHash]);
    expect(findDuplicates(questions, existing)).toEqual([
      { at: 7, firstAt: 1 },
      { at: 10, firstAt: null },
    ]);
  });
});
