import "../src/load-env.js";
import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

async function main() {
  const centres = [
    { code: "SG-001", name: "Saptagiri Government College", district: "North", seatsPerShift: 60, accessibleSeatsPerShift: 6, scribeSeatsPerShift: 3 },
    { code: "SG-002", name: "Riverbank Model School", district: "Central", seatsPerShift: 45, accessibleSeatsPerShift: 5, scribeSeatsPerShift: 2 },
    { code: "SG-003", name: "Hillview Public Institute", district: "South", seatsPerShift: 36, accessibleSeatsPerShift: 4, scribeSeatsPerShift: 2 }
  ];

  for (const centre of centres) {
    await prisma.centre.upsert({
      where: { code: centre.code },
      update: centre,
      create: centre
    });
  }

  const sample = [
    { applicationNumber: "PH-2026-0001", fullName: "Aarav Sharma", email: "aarav@example.test", dateOfBirth: new Date("2000-02-14"), preferences: ["North", "Central", "South"] },
    { applicationNumber: "PH-2026-0002", fullName: "Diya Patel", email: "diya@example.test", dateOfBirth: new Date("1999-11-02"), preferences: ["Central", "North", "South"], wheelchair: true },
    { applicationNumber: "PH-2026-0003", fullName: "Kabir Rao", email: "kabir@example.test", dateOfBirth: new Date("2001-06-21"), preferences: ["South", "Central", "North"], needsScribe: true }
  ];

  for (const { applicationNumber, ...data } of sample) {
    await prisma.applicant.upsert({
      where: { applicationNumber },
      update: {},
      create: { applicationNumber, ...data, paymentStatus: "WAIVED", feeWaiver: true }
    });
  }

  await prisma.answerKey.upsert({
    where: { version: 1 },
    update: {},
    create: {
      version: 1,
      status: "FINAL",
      questions: {
        create: Array.from({ length: 10 }, (_, index) => ({
          shift: 1,
          question: index + 1,
          correct: [String.fromCharCode(65 + (index % 4))]
        }))
      }
    }
  });

  console.log("Seeded 3 demo applicants, 3 centres and answer-key version 1.");
}

main()
  .catch((error: unknown) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => prisma.$disconnect());
