import {
  createSubjectSchema,
  moveTopicSchema,
  updateSubjectSchema,
} from "./subjects-admin.service.js";

describe("subject admin schemas", () => {
  it("needs a name and a positive whole price; settings fall back to the database defaults", () => {
    const parsed = createSubjectSchema.parse({
      name: " Anatomiya ",
      priceAmount: 50_000,
    });
    expect(parsed).toEqual({ name: "Anatomiya", priceAmount: 50_000 });
    for (const priceAmount of [0, -1, 1.5, "50000"]) {
      expect(
        createSubjectSchema.safeParse({ name: "A", priceAmount }).success,
      ).toBe(false);
    }
    expect(createSubjectSchema.safeParse({ priceAmount: 1 }).success).toBe(
      false,
    );
  });

  it("turns an empty code or description into null", () => {
    expect(updateSubjectSchema.parse({ code: " ", description: "" })).toEqual({
      code: null,
      description: null,
    });
    expect(updateSubjectSchema.parse({ code: "ANAT-1" })).toEqual({
      code: "ANAT-1",
    });
  });

  it("keeps settings in their ranges", () => {
    const ok = {
      examQuestionCount: 100,
      examTotalPoints: 200,
      examPassPercent: 100,
      examTimeLimitMinutes: 180,
      examMaxMultipleChoice: 50,
      freeSampleCount: 0,
    };
    expect(updateSubjectSchema.safeParse(ok).success).toBe(true);
    for (const bad of [
      { examQuestionCount: 4 },
      { examTotalPoints: 0 },
      { examPassPercent: 101 },
      { examTimeLimitMinutes: 181 },
      { examMaxMultipleChoice: -1 },
      { freeSampleCount: 51 },
    ]) {
      expect(updateSubjectSchema.safeParse(bad).success).toBe(false);
    }
  });

  it("moves topics up or down only", () => {
    expect(moveTopicSchema.safeParse({ direction: "up" }).success).toBe(true);
    expect(moveTopicSchema.safeParse({ direction: "left" }).success).toBe(
      false,
    );
  });
});
