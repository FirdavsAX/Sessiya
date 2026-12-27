// Runs against a real database: set TEST_DATABASE_URL (CI does). Skipped otherwise.
import { BadGatewayException, BadRequestException } from "@nestjs/common";
import sharp from "sharp";
import { DbFixture, testImages } from "../../test/db-fixtures.js";
import { AttemptsService } from "../attempts/attempts.service.js";
import { QuestionImportService } from "../questions/question-import.service.js";
import { QuestionsAdminService } from "../questions/questions-admin.service.js";
import type { ImagesService } from "./images.service.js";

const url = process.env.TEST_DATABASE_URL;

/** A new picture each time: the red channel and the size make its hash unique. */
const picture = (width: number, height: number) =>
  sharp({ create: { width, height, channels: 3, background: { r: 200, g: 10, b: 10 } } })
    .withMetadata({ exif: { IFD0: { ImageDescription: `${Date.now()}-${Math.random()}` } } })
    .jpeg()
    .toBuffer();

describe.skipIf(!url)("Question images (database)", () => {
  let db: DbFixture;
  let images: ImagesService;
  let importer: QuestionImportService;
  let questions: QuestionsAdminService;
  const made: string[] = [];
  const stored = vi.fn(async (_url: string, _init: RequestInit) => new Response());
  const upload = async (source: Buffer) => {
    const image = await images.upload(source);
    made.push(image.id);
    return image;
  };

  beforeAll(() => {
    db = new DbFixture(url!);
    images = testImages(db.prisma);
    importer = new QuestionImportService(db.prisma, images);
    questions = new QuestionsAdminService(db.prisma, images, importer);
  });
  beforeEach(() => {
    stored.mockClear();
    vi.stubGlobal("fetch", stored);
  });
  afterEach(() => vi.unstubAllGlobals());
  afterAll(async () => {
    const { prisma } = db;
    await prisma.question.updateMany({ where: { imageId: { in: made } }, data: { imageId: null } });
    await prisma.questionImage.deleteMany({ where: { id: { in: made } } });
    await db.cleanup();
  });

  it("stores a large picture once, as a WebP of at most 1280 px", async () => {
    const source = await picture(2000, 1000);
    const first = await upload(source);
    expect(first).toMatchObject({ width: 1280, height: 640 });
    expect(first.url).toContain(`/test-images/questions/${first.id}.webp?X-Amz-`);
    expect((await images.upload(source)).id).toBe(first.id);

    expect(stored).toHaveBeenCalledTimes(1);
    const [, init] = stored.mock.calls[0]!;
    expect(init.method).toBe("PUT");
    expect((await sharp(Buffer.from(init.body as Uint8Array)).metadata()).format).toBe("webp");
  });

  it("refuses other files, and keeps no row when the storage fails", async () => {
    await expect(images.upload(Buffer.from("<!DOCTYPE html>"))).rejects.toBeInstanceOf(BadRequestException);
    stored.mockResolvedValueOnce(new Response("no", { status: 403 }));
    const source = await picture(30, 20);
    await expect(images.upload(source)).rejects.toBeInstanceOf(BadGatewayException);
    await expect(upload(source)).resolves.toMatchObject({ width: 30, height: 20 });
  });

  it("goes from the import to the student, and a fix keeps or changes it", async () => {
    const admin = await db.user("ADMIN");
    const student = await db.user();
    const subject = await db.subject();
    const [a, b] = [await upload(await picture(40, 40)), await upload(await picture(50, 50))];
    const item = (image: string) => ({
      id: `q_${image}`,
      text: "Rasmda nima?",
      image,
      options: [{ text: "x", correct: true }, { text: "y", correct: false }],
    });
    const file = {
      originalname: "savollar.json",
      buffer: Buffer.from(JSON.stringify({ format: "sessiya.questions.v1", questions: [item("a.jpg"), item("b.jpg"), item("c.jpg")] })),
      images: { "a.jpg": a.id, "b.jpg": b.id },
    };

    const preview = await importer.preview(subject.id, file);
    expect(preview).toMatchObject({ valid: 2, duplicates: [], errors: [{ at: 3 }] });
    expect(preview.questions[0]!.image).toEqual({ url: a.url, width: 40, height: 40 });
    await expect(importer.preview(subject.id, { ...file, images: { "a.jpg": subject.id } })).rejects.toBeInstanceOf(BadRequestException);

    expect(await importer.commit(subject.id, file, [], admin.id)).toMatchObject({ created: 2, skippedErrors: 1 });
    const { items } = await questions.list(subject.id, {});
    expect(items.map((q) => [q.sourceId, q.image?.id])).toEqual([["q_a.jpg", a.id], ["q_b.jpg", b.id]]);

    const attempts = new AttemptsService(db.prisma, images);
    const { id } = await attempts.start({
      userId: student.id,
      subjectId: subject.id,
      mode: "PRACTICE",
      questionIds: [items[0]!.id],
      config: { totalPoints: 1 },
    });
    await db.grant(student.id, subject.id);
    expect((await attempts.view(student.id, id)).questions[0]!.image).toEqual({ url: a.url, width: 40, height: 40 });

    const fix = { text: "Bu nima?", options: [{ text: "x", correct: true }, { text: "z", correct: false }] };
    const kept = await questions.fix(items[0]!.id, fix, admin);
    expect(kept).toMatchObject({ sourceId: "q_a.jpg", image: { id: a.id } });
    const changed = await questions.fix(kept.id, { ...fix, imageId: b.id }, admin);
    expect(changed.image?.id).toBe(b.id);
    expect((await questions.fix(changed.id, { ...fix, imageId: null }, admin)).image).toBeNull();
  });
});
