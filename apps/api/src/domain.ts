export type CandidateForAllocation = {
  id: string;
  appliedAt: Date;
  preferences: string[];
  wheelchair: boolean;
  needsScribe: boolean;
};

export type CentreForAllocation = {
  id: string;
  district: string;
  seatsPerShift: number;
  accessibleSeatsPerShift: number;
  scribeSeatsPerShift: number;
  cancelled: boolean;
};

export type SeatAssignment = {
  applicantId: string;
  centreId: string;
  shift: number;
  preference: number;
};

export function allocateSeats(
  candidates: CandidateForAllocation[],
  centres: CentreForAllocation[],
  shifts = 3
): SeatAssignment[] {
  const orderedCandidates = [...candidates].sort(
    (a, b) => a.appliedAt.getTime() - b.appliedAt.getTime() || a.id.localeCompare(b.id)
  );
  const orderedCentres = [...centres].sort((a, b) => a.id.localeCompare(b.id));
  const occupancy = new Map<string, { total: number; accessible: number; scribe: number }>();
  const assignments: SeatAssignment[] = [];

  for (const candidate of orderedCandidates) {
    let assigned: SeatAssignment | undefined;
    for (let preferenceIndex = 0; preferenceIndex < candidate.preferences.length && !assigned; preferenceIndex += 1) {
      const district = candidate.preferences[preferenceIndex];
      for (let shift = 1; shift <= shifts && !assigned; shift += 1) {
        for (const centre of orderedCentres) {
          if (centre.cancelled || centre.district !== district) continue;
          const key = `${centre.id}:${shift}`;
          const used = occupancy.get(key) ?? { total: 0, accessible: 0, scribe: 0 };
          if (used.total >= centre.seatsPerShift) continue;
          if (candidate.wheelchair && used.accessible >= centre.accessibleSeatsPerShift) continue;
          if (candidate.needsScribe && used.scribe >= centre.scribeSeatsPerShift) continue;
          used.total += 1;
          if (candidate.wheelchair) used.accessible += 1;
          if (candidate.needsScribe) used.scribe += 1;
          occupancy.set(key, used);
          assigned = {
            applicantId: candidate.id,
            centreId: centre.id,
            shift,
            preference: preferenceIndex + 1
          };
          break;
        }
      }
    }
    if (assigned) assignments.push(assigned);
  }

  return assignments;
}

export type KeyEntry = { question: number; correct: string[]; dropped: boolean };

export function scoreAnswers(
  answers: Record<string, string | null>,
  key: KeyEntry[]
): { rawMark: number; wrongAnswers: number } {
  let rawMark = 0;
  let wrongAnswers = 0;
  for (const item of key) {
    if (item.dropped) {
      rawMark += 1;
      continue;
    }
    const answer = answers[String(item.question)];
    if (answer == null || answer === "") continue;
    if (item.correct.includes(answer)) rawMark += 1;
    else {
      rawMark -= 0.25;
      wrongAnswers += 1;
    }
  }
  return { rawMark, wrongAnswers };
}

export function normalizeMarks(
  marks: Array<{ id: string; rawMark: number; wrongAnswers: number; dateOfBirth: Date; shift: number }>
): Array<{ id: string; normalizedMark: number; rank: number }> {
  if (marks.length === 0) return [];
  const overallMean = marks.reduce((sum, mark) => sum + mark.rawMark, 0) / marks.length;
  const overallStd = standardDeviation(marks.map((mark) => mark.rawMark), overallMean);
  const groups = new Map<number, number[]>();
  for (const mark of marks) {
    const group = groups.get(mark.shift) ?? [];
    group.push(mark.rawMark);
    groups.set(mark.shift, group);
  }
  const shiftStats = new Map<number, { mean: number; std: number }>();
  for (const [shift, values] of groups) {
    const mean = values.reduce((sum, value) => sum + value, 0) / values.length;
    shiftStats.set(shift, { mean, std: standardDeviation(values, mean) });
  }
  const ranked = marks.map((mark) => {
    const stats = shiftStats.get(mark.shift)!;
    const normalized = stats.std === 0 ? overallMean : ((mark.rawMark - stats.mean) / stats.std) * overallStd + overallMean;
    return { ...mark, normalizedMark: Math.round((normalized + Number.EPSILON) * 100) / 100 };
  });
  ranked.sort(
    (a, b) =>
      b.normalizedMark - a.normalizedMark ||
      a.wrongAnswers - b.wrongAnswers ||
      a.dateOfBirth.getTime() - b.dateOfBirth.getTime() ||
      a.id.localeCompare(b.id)
  );
  return ranked.map((item, index) => ({ id: item.id, normalizedMark: item.normalizedMark, rank: index + 1 }));
}

function standardDeviation(values: number[], mean: number): number {
  return Math.sqrt(values.reduce((sum, value) => sum + (value - mean) ** 2, 0) / values.length);
}
