import { parseJsonFormat } from "./json-format.js";
import { parseTextFormat } from "./text-format.js";

const doc = (questions: unknown[], format = "sessiya.questions.v1") =>
  JSON.stringify({ format, questions });

describe("JSON format parser", () => {
  it("reads the docs/07 sample and gives the same hash as the text format", () => {
    const json = doc([
      {
        topic: "Hujayra organoidlari",
        type: "MULTIPLE_CHOICE",
        text: "Mitoxondriya strukturasida farqlanadi:",
        difficulty: "MEDIUM",
        keywords: ["mitoxondriya"],
        explanation: "Ikki membrana.",
        options: [
          { text: "tashqi membrana", correct: true },
          { text: "ichki membrana", correct: true },
          { text: "nukleoidlar", correct: false },
        ],
      },
    ]);
    const { questions, errors, warnings } = parseJsonFormat(json);
    expect(errors).toEqual([]);
    expect(warnings).toEqual([
      { at: 1, message: "Hozircha saqlanmaydi: difficulty, keywords" },
    ]);
    expect(questions[0]).toMatchObject({
      at: 1,
      topic: "Hujayra organoidlari",
      type: "MULTIPLE_CHOICE",
    });

    const text = parseTextFormat(
      "## Mitoxondriya strukturasida farqlanadi:\n-nukleoidlar\n+ichki membrana\n+tashqi membrana",
    );
    expect(text.questions[0]!.contentHash).toBe(questions[0]!.contentHash);
  });

  it("reports a broken file once", () => {
    expect(parseJsonFormat("{").errors).toEqual([
      { at: 0, message: "JSON o'qib bo'lmadi: fayl tuzilishi buzilgan" },
    ]);
    expect(
      parseJsonFormat('{"format":"sessiya.questions.v1"}').errors[0]!.at,
    ).toBe(0);
    expect(parseJsonFormat(doc([], "v2")).errors[0]!.message).toMatch(/format/);
  });

  it("reports broken questions by number and keeps the others", () => {
    const { questions, errors } = parseJsonFormat(
      doc([
        {
          text: "A",
          options: [
            { text: "x", correct: true },
            { text: "y", correct: false },
          ],
        },
        { text: "B", options: [{ text: "x", correct: "yes" }] },
        {
          text: "C",
          type: "SINGLE_CHOICE",
          options: [
            { text: "x", correct: true },
            { text: "y", correct: true },
          ],
        },
        {
          text: "D",
          options: [
            { text: "x", correct: false },
            { text: "y", correct: false },
          ],
        },
      ]),
    );
    expect(questions.map((q) => q.at)).toEqual([1]);
    expect(errors.map((e) => e.at)).toEqual([2, 3, 4]);
  });
});
