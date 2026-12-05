import { describe, expect, it } from "vitest";
import { examTotalFor } from "./exam-rules.js";

describe("exam rules", () => {
  it("total is questions × 1.2 without float drift", () => {
    expect(examTotalFor(25)).toBe(30);
    expect(examTotalFor(26)).toBe(31.2);
    expect(examTotalFor(33)).toBe(39.6);
  });
});
