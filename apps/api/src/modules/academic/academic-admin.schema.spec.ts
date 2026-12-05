import {
  createTermSchema,
  createUniversitySchema,
  updateUniversitySchema,
} from "./academic-admin.service.js";

describe("academic admin schemas", () => {
  it("accepts lowercase hyphenated slugs only", () => {
    const ok = { slug: "tdta-termiz", name: " TDTA ", city: "Termiz" };
    expect(createUniversitySchema.parse(ok).name).toBe("TDTA");
    for (const slug of [
      "TDTA",
      "tdta termiz",
      "-tdta",
      "tdta-",
      "tdta--termiz",
      "",
    ]) {
      expect(createUniversitySchema.safeParse({ ...ok, slug }).success).toBe(
        false,
      );
    }
    expect(updateUniversitySchema.safeParse({ isActive: true }).success).toBe(
      true,
    );
  });

  it("limits course to 1–7 and semester to 1–2", () => {
    expect(createTermSchema.safeParse({ course: 7, semester: 2 }).success).toBe(
      true,
    );
    expect(createTermSchema.safeParse({ course: 8, semester: 1 }).success).toBe(
      false,
    );
    expect(createTermSchema.safeParse({ course: 1, semester: 3 }).success).toBe(
      false,
    );
    expect(
      createTermSchema.safeParse({ course: 1.5, semester: 1 }).success,
    ).toBe(false);
  });
});
