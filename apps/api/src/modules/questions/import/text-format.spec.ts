import { parseTextFormat } from "./text-format.js";

const SAMPLE = `﻿# Hujayra organoidlari

## Mitoxondriya strukturasida farqlanadi:
+tashqi membrana
+ichki membrana
+kristalar
-nukleoidlar
> Mitoxondriyada ikki membrana bor.
> Kristalar ichki membranada.

## Hujayraning energiya
stansiyasi qaysi organoid?
+ mitoxondriya
- ribosoma
- lizosoma

# Yadro
## Yadroda nima saqlanadi?\r
+DNK\r
-glikogen\r
`;

describe("text format parser", () => {
  it("reads the docs/07 sample: topics, multi-line text, types and explanations", () => {
    const { questions, errors, warnings } = parseTextFormat(SAMPLE);
    expect(errors).toEqual([]);
    expect(warnings).toEqual([]);
    expect(
      questions.map((q) => [q.at, q.topic, q.type, q.options.length]),
    ).toEqual([
      [3, "Hujayra organoidlari", "MULTIPLE_CHOICE", 4],
      [11, "Hujayra organoidlari", "SINGLE_CHOICE", 3],
      [18, "Yadro", "SINGLE_CHOICE", 2],
    ]);
    expect(questions[0]!.explanation).toBe(
      "Mitoxondriyada ikki membrana bor.\nKristalar ichki membranada.",
    );
    expect(questions[1]!.text).toBe(
      "Hujayraning energiya\nstansiyasi qaysi organoid?",
    );
    expect(questions[1]!.options[0]).toEqual({
      text: "mitoxondriya",
      correct: true,
    });
    expect(questions[2]!.explanation).toBeNull();
  });

  it("allows questions without a topic", () => {
    const { questions } = parseTextFormat("## A?\n+x\n-y\n");
    expect(questions[0]!.topic).toBeNull();
  });

  it("reports each broken question with its line number and keeps the others", () => {
    const file = [
      "+orphan", //                   1: before any question
      "## No correct answer", //      2
      "-a",
      "-b",
      "## One option", //             5
      "+a",
      "## Repeated option", //        7
      "+Oʻzbek",
      "-o'zbek",
      "## Unknown line", //           10
      "+a",
      "stray text", //                12
      "-b",
      "## Option after explanation", // 14
      "+a",
      "> why",
      "-b", //                        17
      "##", //                        18: empty text
      "+a",
      "-b",
      "## Fine", //                   21
      "+a",
      "-b",
    ].join("\n");
    const { questions, errors } = parseTextFormat(file);
    expect(questions.map((q) => q.at)).toEqual([21]);
    expect(errors.map((e) => e.at)).toEqual([1, 2, 5, 7, 12, 17, 18]);
    expect(errors[1]!.message).toBe("To'g'ri javob yo'q");
    expect(errors[2]!.message).toBe("Variantlar 2 tadan kam");
    expect(errors[3]!.message).toMatch(/takrorlangan/);
  });

  it("refuses more than 5000 questions", () => {
    const file = Array.from(
      { length: 5001 },
      (_, i) => `## Q${i}\n+a\n-b`,
    ).join("\n");
    const { questions, errors } = parseTextFormat(file);
    expect(questions).toHaveLength(5001);
    expect(errors[0]).toMatchObject({ at: 0 });
  });
});
