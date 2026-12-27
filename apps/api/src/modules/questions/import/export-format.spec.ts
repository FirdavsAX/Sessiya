import { parseJsonFormat } from "./json-format.js";

const picture = { id: "a0000000-0000-4000-8000-000000000001", sha256: "f".repeat(64) };
const images = new Map([["images/img_001.jpg", picture]]);
const answer = (key: string, text: string, isCorrect: boolean) => ({ key, text, isCorrect, images: [] });
const question = (over: object) => ({
  id: "q_008",
  number: "8",
  question: "Which structure is labelled 12?",
  images: [{ id: "img_001", path: "images/img_001.jpg", source: "https://example.test/1" }],
  answers: [answer("A)", "Cerebellum", false), answer("B)", "Pons✓", true)],
  extra: "",
  ...over,
});
const read = (...list: object[]) => parseJsonFormat(JSON.stringify(list), images);

describe("web export", () => {
  it("reads a question with its image and id, without the page's tick", () => {
    const { questions, errors } = read(question({}));
    expect(errors).toEqual([]);
    expect(questions[0]).toMatchObject({
      at: 1,
      sourceId: "q_008",
      imageId: picture.id,
      type: "SINGLE_CHOICE",
      options: [
        { text: "Cerebellum", correct: false },
        { text: "Pons", correct: true },
      ],
    });
  });

  it("reads numbered rows as pairs or as the right order (D142)", () => {
    const { questions, errors } = read(
      question({ images: [], answers: [answer("1.", "Forebrain ↔ Telencephalon", true), answer("2.", "Midbrain ↔ Mesencephalon", true)] }),
      question({ images: [], answers: [answer("1.", "Dura mater", true), answer("2.", "Pia mater", true)] }),
    );
    expect(errors).toEqual([]);
    expect(questions).toMatchObject([
      { type: "MATCHING", options: [{ prompt: "Forebrain", text: "Telencephalon" }, { prompt: "Midbrain", text: "Mesencephalon" }] },
      { type: "ORDERING", options: [{ text: "Dura mater", correct: true }, { text: "Pia mater", correct: true }] },
    ]);
  });

  it("leaves out what it cannot read and keeps the rest", () => {
    const { questions, errors, warnings } = read(
      question({ answers: [] }),
      question({ answers: [answer("1.", "Forebrain ↔ Telencephalon", true), answer("2.", "Midbrain", true)] }),
      question({ images: [{ path: "images/other.jpg" }] }),
      question({ question: "The table shows the mass. Which row is right?" }),
      { id: 5 },
    );
    expect(questions.map((q) => q.at)).toEqual([4]);
    expect(errors.map((e) => e.at)).toEqual([1, 2, 3, 5]);
    expect(errors[2]!.message).toBe("Rasm yuklanmagan: images/other.jpg");
    expect(warnings).toEqual([{ at: 4, message: "Savolda jadval tilga olingan, lekin faylda jadval yo'q" }]);
  });
});

describe("images in the JSON format", () => {
  const doc = (q: object) =>
    parseJsonFormat(
      JSON.stringify({
        format: "sessiya.questions.v1",
        questions: [{ text: "Nima?", options: [{ text: "x", correct: true }, { text: "y", correct: false }], ...q }],
      }),
      images,
    );

  it("allows no text only with an image", () => {
    expect(doc({ text: "", image: "images/img_001.jpg" }).questions[0]).toMatchObject({ text: "", imageId: picture.id });
    expect(doc({ text: "" }).errors[0]!.message).toBe("Savol matni bo'sh");
  });

  it("tells apart the same question about different images", () => {
    expect(doc({ image: "images/img_001.jpg" }).questions[0]!.contentHash).not.toBe(doc({}).questions[0]!.contentHash);
  });
});

describe("matching and ordering in the JSON format (D142)", () => {
  const doc = (q: object) =>
    parseJsonFormat(JSON.stringify({ format: "sessiya.questions.v1", questions: [{ text: "Nima?", ...q }] }));
  const error = (q: object) => doc(q).errors[0]?.message;

  it("needs the list of its type", () => {
    expect(error({ type: "ORDERING", options: [{ text: "x", correct: true }] })).toContain("turga mos emas");
    expect(error({ items: ["x", "y"] })).toContain("turga mos emas");
  });

  it("refuses rows whose place would be unclear, and more than an answer can hold", () => {
    const pairs = (...rows: [string, string][]) => ({ type: "MATCHING", pairs: rows.map(([left, right]) => ({ left, right })) });
    expect(error(pairs(["a", "1"], ["a", "2"]))).toBe("Juftlikning chap tomoni takrorlangan");
    expect(error(pairs(["a", "1"], ["b", "1"]))).toContain("Variant takrorlangan");
    expect(error(pairs(["a", "1"], ["", "2"]))).toBe("Juftlikning chap tomoni bo'sh");
    expect(error({ type: "ORDERING", items: Array.from({ length: 11 }, (_, i) => `q${i}`) })).toContain("ko'pi bilan 10");
  });
});
