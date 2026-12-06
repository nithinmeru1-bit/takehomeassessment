import { describe, expect, it } from "vitest";
import { allocateSeats, normalizeMarks, scoreAnswers } from "./domain.js";

describe("allocation invariants", () => {
  it("is deterministic, capacity safe, and reserves accessibility seats", () => {
    const candidates = [
      { id: "b", appliedAt: new Date("2026-01-02"), preferences: ["North", "South"], wheelchair: false, needsScribe: false },
      { id: "a", appliedAt: new Date("2026-01-01"), preferences: ["North", "South"], wheelchair: true, needsScribe: true },
      { id: "c", appliedAt: new Date("2026-01-03"), preferences: ["North", "South"], wheelchair: true, needsScribe: false }
    ];
    const centres = [
      { id: "north", district: "North", seatsPerShift: 1, accessibleSeatsPerShift: 1, scribeSeatsPerShift: 1, cancelled: false },
      { id: "south", district: "South", seatsPerShift: 2, accessibleSeatsPerShift: 1, scribeSeatsPerShift: 1, cancelled: false }
    ];

    const first = allocateSeats(candidates, centres);
    expect(allocateSeats(candidates, centres)).toEqual(first);
    expect(first).toHaveLength(3);
    expect(first.find((seat) => seat.applicantId === "a")?.centreId).toBe("north");
    const occupancy = new Map<string, number>();
    for (const seat of first) {
      const key = `${seat.centreId}:${seat.shift}`;
      occupancy.set(key, (occupancy.get(key) ?? 0) + 1);
    }
    expect(occupancy.get("north:1")).toBeLessThanOrEqual(1);
    expect(occupancy.get("south:1") ?? 0).toBeLessThanOrEqual(2);
  });

  it("preserves capacity and accommodation limits across generated input sequences", () => {
    let seed = 41;
    const random = () => {
      seed = (seed * 48271) % 2147483647;
      return seed / 2147483647;
    };
    const centres = ["North", "Central", "South"].map((district, index) => ({
      id: `centre-${index}`,
      district,
      seatsPerShift: 7,
      accessibleSeatsPerShift: 2,
      scribeSeatsPerShift: 2,
      cancelled: false
    }));

    for (let run = 0; run < 40; run += 1) {
      const candidates = Array.from({ length: 60 }, (_, index) => {
        const districts = ["North", "Central", "South"];
        return {
          id: `run-${run}-candidate-${index}`,
          appliedAt: new Date(2026, 0, 1, 0, index),
          preferences: districts.sort(() => random() - 0.5),
          wheelchair: random() < 0.2,
          needsScribe: random() < 0.15
        };
      });
      const assignments = allocateSeats(candidates, centres, 2);
      expect(allocateSeats(candidates, centres, 2)).toEqual(assignments);
      expect(new Set(assignments.map((item) => item.applicantId)).size).toBe(assignments.length);

      for (const centre of centres) {
        for (let shift = 1; shift <= 2; shift += 1) {
          const occupants = assignments
            .filter((seat) => seat.centreId === centre.id && seat.shift === shift)
            .map((seat) => candidates.find((candidate) => candidate.id === seat.applicantId)!);
          expect(occupants.length).toBeLessThanOrEqual(centre.seatsPerShift);
          expect(occupants.filter((candidate) => candidate.wheelchair).length).toBeLessThanOrEqual(centre.accessibleSeatsPerShift);
          expect(occupants.filter((candidate) => candidate.needsScribe).length).toBeLessThanOrEqual(centre.scribeSeatsPerShift);
        }
      }
    }
  });
});

describe("scoring and ranking", () => {
  it("awards dropped questions, accepts multiple answers and penalizes wrong answers", () => {
    expect(scoreAnswers(
      { "1": "B", "2": "C", "3": "A" },
      [
        { question: 1, correct: ["A", "B"], dropped: false },
        { question: 2, correct: ["D"], dropped: false },
        { question: 3, correct: [], dropped: true }
      ]
    )).toEqual({ rawMark: 1.75, wrongAnswers: 1 });
  });

  it("re-scores the same answers against a revised key and a dropped question", () => {
    const answers = { "1": "A", "2": "B" };
    const provisional = scoreAnswers(answers, [
      { question: 1, correct: ["A"], dropped: false },
      { question: 2, correct: ["B"], dropped: false }
    ]);
    const revised = scoreAnswers(answers, [
      { question: 1, correct: ["D"], dropped: false },
      { question: 2, correct: [], dropped: true }
    ]);
    expect(provisional).toEqual({ rawMark: 2, wrongAnswers: 0 });
    expect(revised).toEqual({ rawMark: 0.75, wrongAnswers: 1 });
  });

  it("uses wrong answers and then date of birth for ties", () => {
    const result = normalizeMarks([
      { id: "later", rawMark: 10, wrongAnswers: 0, dateOfBirth: new Date("2000-01-01"), shift: 1 },
      { id: "older", rawMark: 10, wrongAnswers: 0, dateOfBirth: new Date("1999-01-01"), shift: 1 },
      { id: "wrong", rawMark: 10, wrongAnswers: 1, dateOfBirth: new Date("1990-01-01"), shift: 1 }
    ]);
    expect(result.map((candidate) => candidate.id)).toEqual(["older", "later", "wrong"]);
  });
});
