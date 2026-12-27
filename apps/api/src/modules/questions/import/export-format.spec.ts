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

describe("web export with types", () => {
  const zone = (over: object = {}, percent: object = {}) => ({
    isCorrect: true,
    imageId: "img_001",
    imagePath: "images/img_001.jpg",
    percent: { left: 60, top: 40, width: 20, height: 10, ...percent },
    ...over,
  });
  const marking = (...hotspots: object[]) => question({ type: "marking", answers: [], hotspots });

  it("reads every type by its name, whatever the keys are", () => {
    const rows = [answer("A)", "Dura ↔ 1", true), answer("B)", "Pia ↔ 2", true)];
    const { questions, errors, warnings } = read(
      question({ type: "single_choice", hotspots: [] }),
      question({ type: "multiple_choice", answers: [answer("A)", "x", true), answer("B)", "y", true), answer("C)", "z", false)] }),
      question({ type: "matching", answers: rows }),
      question({ type: "correct_sequence", answers: rows, extra: "To'g'ri ketma-ketlik:" }),
      marking(zone()),
    );
    expect(errors).toEqual([]);
    expect(warnings).toEqual([]);
    expect(questions.map((q) => q.type)).toEqual(["SINGLE_CHOICE", "MULTIPLE_CHOICE", "MATCHING", "ORDERING", "HOTSPOT"]);
    expect(questions[3]!.options.map((o) => o.text)).toEqual(["Dura ↔ 1", "Pia ↔ 2"]);
  });

  it("takes the right zones of a marking question, cut at the picture's edge", () => {
    const { questions, errors } = read(marking(zone(), zone({ isCorrect: false }), zone({}, { left: 90, top: -5, width: 25, height: 15 })));
    expect(errors).toEqual([]);
    expect(questions[0]).toMatchObject({
      imageId: picture.id,
      options: [],
      areas: [
        { shape: "rect", left: 60, top: 40, width: 20, height: 10 },
        { shape: "rect", left: 90, top: 0, width: 10, height: 10 },
      ],
    });
  });

  it("leaves out a question without a sure answer", () => {
    const { questions, errors } = read(
      question({ type: null }),
      question({ type: "essay" }),
      marking(),
      marking(zone({ isCorrect: false })),
      marking(zone({}, { left: 120 })),
      marking(zone({ imagePath: "images/other.jpg" })),
      question({ type: "single_choice", answers: [answer("A)", "x", true), answer("B)", "y", true)] }),
    );
    expect(questions).toEqual([]);
    expect(errors.map((e) => e.at)).toEqual([1, 2, 3, 4, 5, 6, 7]);
    expect(errors[0]!.message).toContain("qo'lda tekshiring");
  });

  it("warns about extra text it does not keep", () => {
    expect(read(question({ extra: "See figure 4" })).warnings).toEqual([{ at: 1, message: "Qo'shimcha matn saqlanmaydi: See figure 4" }]);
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
