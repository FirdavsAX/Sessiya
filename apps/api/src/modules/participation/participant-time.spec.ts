import { participantClock, participantTime } from "./participant-time.js";

const at = (min: number) => new Date(Date.UTC(2026, 11, 20, 9, 0) + min * 60_000);
// 09:00–11:00, 60 minutes each
const schedule = { startsAt: at(0), endsAt: at(120), durationMinutes: 60 };

describe("participantTime", () => {
  it("starts an early joiner's time with the assessment", () => {
    expect(participantTime(schedule, at(-30))).toEqual({ startedAt: at(0), deadlineAt: at(60) });
  });

  it("gives the full duration while it fits before the end", () => {
    expect(participantTime(schedule, at(30))).toEqual({ startedAt: at(30), deadlineAt: at(90) });
    expect(participantTime(schedule, at(60))).toEqual({ startedAt: at(60), deadlineAt: at(120) });
  });

  it("gives a late joiner only the time left before the end", () => {
    expect(participantTime(schedule, at(100))).toEqual({ startedAt: at(100), deadlineAt: at(120) });
    expect(participantTime(schedule, at(119.99))?.deadlineAt).toEqual(at(120));
  });

  it("refuses joining at or after the end", () => {
    expect(participantTime(schedule, at(120))).toBeNull();
    expect(participantTime(schedule, at(500))).toBeNull();
  });
});

describe("participantClock", () => {
  const time = { startedAt: at(100), deadlineAt: at(120) };

  it("waits with all the time before the start", () => {
    expect(participantClock({ startedAt: at(0), deadlineAt: at(60) }, at(-5))).toEqual({
      state: "WAITING",
      allottedSeconds: 3600,
      remainingSeconds: 3600,
    });
  });

  it("counts down while active", () => {
    expect(participantClock(time, at(110))).toEqual({ state: "ACTIVE", allottedSeconds: 1200, remainingSeconds: 600 });
  });

  it("stops at the deadline", () => {
    expect(participantClock(time, at(120))).toEqual({ state: "TIME_UP", allottedSeconds: 1200, remainingSeconds: 0 });
  });
});
