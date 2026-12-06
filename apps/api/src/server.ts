import "./load-env.js";
import cors from "cors";
import express, { type NextFunction, type Request, type Response } from "express";
import { Prisma, PrismaClient } from "@prisma/client";
import { z } from "zod";
import { allocateSeats, normalizeMarks, scoreAnswers } from "./domain.js";

const prisma = new PrismaClient();
const app = express();
app.use(cors());
app.use(express.json({ limit: "1mb" }));

app.get("/api/health", async (_request, response, next) => {
  try {
    await prisma.$queryRaw`SELECT 1`;
    response.json({ status: "ok", service: "parikshahub-api" });
  } catch (error) {
    next(error);
  }
});

app.post("/api/applications", async (request, response, next) => {
  try {
    const input = z.object({
      fullName: z.string().trim().min(2).max(120),
      email: z.string().trim().email(),
      dateOfBirth: z.coerce.date(),
      preferences: z.array(z.string().trim().min(1)).length(3)
        .refine((preferences) => new Set(preferences).size === 3, "District preferences must be distinct"),
      wheelchair: z.boolean().default(false),
      needsScribe: z.boolean().default(false)
    }).parse(request.body);
    const applicationNumber = `PH-${new Date().getFullYear()}-${crypto.randomUUID().slice(0, 8).toUpperCase()}`;
    const applicant = await prisma.applicant.create({
      data: {
        ...input,
        applicationNumber,
        paymentStatus: "PENDING"
      },
      select: { id: true, applicationNumber: true, fullName: true, paymentStatus: true, appliedAt: true }
    });
    response.status(201).json(applicant);
  } catch (error) {
    next(error);
  }
});

app.get("/api/applications/:applicationNumber", async (request, response, next) => {
  try {
    const applicant = await prisma.applicant.findUnique({
      where: { applicationNumber: request.params.applicationNumber },
      include: { allocation: { include: { centre: true } }, payment: true }
    });
    if (!applicant) {
      response.status(404).json({ error: "Application not found" });
      return;
    }
    response.json({
      applicationNumber: applicant.applicationNumber,
      fullName: applicant.fullName,
      appliedAt: applicant.appliedAt,
      paymentStatus: applicant.paymentStatus,
      payment: applicant.payment ? { status: applicant.payment.status, amountPaise: applicant.payment.amountPaise } : null,
      allocation: applicant.allocation ? {
        centre: applicant.allocation.centre.name,
        district: applicant.allocation.centre.district,
        shift: applicant.allocation.shift,
        valid: !applicant.allocation.centre.cancelled
      } : null
    });
  } catch (error) {
    next(error);
  }
});

app.post("/api/applications/:applicationNumber/payments", async (request, response, next) => {
  try {
    const applicant = await prisma.applicant.findUnique({
      where: { applicationNumber: request.params.applicationNumber },
      select: { id: true, feeWaiver: true, paymentStatus: true }
    });
    if (!applicant) {
      response.status(404).json({ error: "Application not found" });
      return;
    }
    if (applicant.feeWaiver || applicant.paymentStatus === "WAIVED") {
      response.status(409).json({ error: "This application has a full fee waiver" });
      return;
    }
    const payment = await prisma.payment.upsert({
      where: { applicantId: applicant.id },
      update: {},
      create: { applicantId: applicant.id, amountPaise: 50000 }
    });
    response.status(200).json({ paymentId: payment.id, amountPaise: payment.amountPaise, status: payment.status });
  } catch (error) {
    next(error);
  }
});

app.post("/api/payments/:paymentId/callback", async (request, response, next) => {
  try {
    const callback = z.object({
      eventId: z.string().min(1),
      status: z.enum(["SUCCESS", "FAILED"]),
      gatewayRef: z.string().min(1)
    }).parse(request.body);
    let payment: Awaited<ReturnType<typeof prisma.payment.findUniqueOrThrow>>;
    try {
      payment = await prisma.$transaction(async (tx) => {
        const current = await tx.payment.findUnique({ where: { id: request.params.paymentId } });
        if (!current) throw new HttpError(404, "Payment not found");
        const previousEvent = await tx.paymentCallback.findUnique({
          where: { paymentId_eventId: { paymentId: current.id, eventId: callback.eventId } }
        });
        if (previousEvent) return current;
        await tx.paymentCallback.create({
          data: {
            paymentId: current.id,
            eventId: callback.eventId,
            status: callback.status,
            gatewayRef: callback.gatewayRef
          }
        });
        if (callback.status !== "SUCCESS" || current.status === "PAID") return current;
        const transition = await tx.payment.updateMany({
          where: { id: current.id, status: "PENDING" },
          data: { status: "PAID", gatewayRef: callback.gatewayRef }
        });
        if (transition.count === 0) return tx.payment.findUniqueOrThrow({ where: { id: current.id } });
        await tx.applicant.update({
          where: { id: current.applicantId },
          data: { paymentStatus: "PAID" }
        });
        await tx.outboxEvent.create({
          data: {
            type: "payment.confirmed",
            aggregateId: current.applicantId,
            payload: { applicantId: current.applicantId, paymentId: current.id }
          }
        });
        return tx.payment.findUniqueOrThrow({ where: { id: current.id } });
      });
    } catch (error) {
      if (!(error instanceof Prisma.PrismaClientKnownRequestError) || error.code !== "P2002") throw error;
      const callbackReceipt = await prisma.paymentCallback.findUnique({
        where: { paymentId_eventId: { paymentId: request.params.paymentId, eventId: callback.eventId } }
      });
      if (!callbackReceipt) throw error;
      payment = await prisma.payment.findUniqueOrThrow({ where: { id: request.params.paymentId } });
    }
    response.json({ paymentId: payment.id, status: payment.status });
  } catch (error) {
    next(error);
  }
});

app.get("/api/board/overview", async (_request, response, next) => {
  try {
    const [applicants, paid, allocated, centres, sheets, latestRevision] = await Promise.all([
      prisma.applicant.count(),
      prisma.applicant.count({ where: { paymentStatus: { in: ["PAID", "WAIVED"] } } }),
      prisma.allocation.count(),
      prisma.centre.count({ where: { cancelled: false } }),
      prisma.answerSheet.count(),
      prisma.resultRevision.findFirst({ orderBy: { revision: "desc" } })
    ]);
    response.json({
      applicants, paid, allocated, centres, sheets,
      latestRevision: latestRevision ? {
        revision: latestRevision.revision,
        status: latestRevision.status,
        publishAt: latestRevision.publishAt
      } : null
    });
  } catch (error) {
    next(error);
  }
});

app.get("/api/board/applications", async (_request, response, next) => {
  try {
    const applicants = await prisma.applicant.findMany({
      orderBy: [{ appliedAt: "asc" }, { id: "asc" }],
      take: 100,
      select: {
        id: true, applicationNumber: true, fullName: true, appliedAt: true,
        paymentStatus: true, wheelchair: true, needsScribe: true,
        allocation: { include: { centre: { select: { name: true, district: true } } } }
      }
    });
    response.json(applicants);
  } catch (error) {
    next(error);
  }
});

app.post("/api/board/allocate", async (_request, response, next) => {
  try {
    const result = await prisma.$transaction(async (tx) => {
      const applicants = await tx.applicant.findMany({
        where: { paymentStatus: { in: ["PAID", "WAIVED"] } },
        orderBy: [{ appliedAt: "asc" }, { id: "asc" }],
        select: { id: true, appliedAt: true, preferences: true, wheelchair: true, needsScribe: true }
      });
      const centres = await tx.centre.findMany({ orderBy: { id: "asc" } });
      const proposed = allocateSeats(applicants, centres);
      await tx.allocation.deleteMany();
      if (proposed.length) {
        await tx.allocation.createMany({ data: proposed });
      }
      await tx.outboxEvent.create({
        data: {
          type: "allocation.completed",
          aggregateId: "exam",
          payload: { assigned: proposed.length, unassigned: applicants.length - proposed.length }
        }
      });
      return { assigned: proposed.length, unassigned: applicants.length - proposed.length, deterministic: true };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    response.json(result);
  } catch (error) {
    next(error);
  }
});

app.post("/api/board/sheets", async (request, response, next) => {
  try {
    const input = z.object({
      applicationNumber: z.string(),
      shift: z.number().int().min(1).max(3),
      imageKey: z.string().min(1),
      checksum: z.string().min(1),
      answers: z.record(z.string(), z.string().nullable()),
      readable: z.boolean().default(true)
    }).parse(request.body);
    const applicant = await prisma.applicant.findUnique({ where: { applicationNumber: input.applicationNumber } });
    if (!applicant) {
      response.status(404).json({ error: "Application not found" });
      return;
    }
    const allocation = await prisma.allocation.findUnique({ where: { applicantId: applicant.id } });
    if (!allocation || allocation.shift !== input.shift) {
      response.status(409).json({ error: "Sheet does not match an allocated exam shift" });
      return;
    }
    const sheet = await prisma.answerSheet.upsert({
      where: { applicantId_checksum: { applicantId: applicant.id, checksum: input.checksum } },
      update: {},
      create: {
        applicantId: applicant.id,
        shift: input.shift,
        imageKey: input.imageKey,
        checksum: input.checksum,
        answers: input.answers,
        status: input.readable ? "UPLOADED" : "NEEDS_REVIEW"
      }
    });
    response.status(201).json({ sheetId: sheet.id, status: sheet.status });
  } catch (error) {
    next(error);
  }
});

app.post("/api/board/answer-keys", async (request, response, next) => {
  try {
    const input = z.object({
      version: z.number().int().positive(),
      status: z.enum(["PROVISIONAL", "FINAL"]),
      reason: z.string().trim().min(5).max(500),
      questions: z.array(z.object({
        shift: z.number().int().min(1).max(3),
        question: z.number().int().min(1).max(150),
        correct: z.array(z.string().trim().min(1)),
        dropped: z.boolean().default(false)
      })).min(1)
    }).parse(request.body);
    const identities = input.questions.map((question) => `${question.shift}:${question.question}`);
    if (new Set(identities).size !== identities.length) {
      throw new HttpError(400, "Answer key contains duplicate shift/question entries");
    }
    if (input.questions.some((question) => !question.dropped && question.correct.length === 0)) {
      throw new HttpError(400, "A non-dropped question must have at least one correct answer");
    }

    const key = await prisma.$transaction(async (tx) => {
      const latest = await tx.answerKey.findFirst({ orderBy: { version: "desc" } });
      if (latest && input.version <= latest.version) {
        throw new HttpError(409, "Answer-key version must be greater than every existing version");
      }
      if (input.status === "FINAL") {
        await tx.answerKey.updateMany({
          where: { status: "FINAL" },
          data: { status: "SUPERSEDED" }
        });
      }
      const created = await tx.answerKey.create({
        data: {
          version: input.version,
          status: input.status,
          reason: input.reason,
          questions: { create: input.questions }
        }
      });
      await tx.outboxEvent.create({
        data: {
          type: "answer-key.published",
          aggregateId: created.id,
          payload: { version: created.version, status: created.status, reason: created.reason }
        }
      });
      return created;
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    response.status(201).json({ id: key.id, version: key.version, status: key.status, reason: key.reason });
  } catch (error) {
    next(error);
  }
});

app.post("/api/board/score", async (_request, response, next) => {
  try {
    const counts = await prisma.$transaction(async (tx) => {
      const key = await tx.answerKey.findFirst({ where: { status: "FINAL" }, orderBy: { version: "desc" }, include: { questions: true } });
      if (!key) throw new HttpError(409, "No final answer key is available");
      const sheets = await tx.answerSheet.findMany({ where: { status: { in: ["UPLOADED", "SCORED"] } } });
      let scored = 0;
      for (const sheet of sheets) {
        const values = sheet.answers as Record<string, string | null>;
        const result = scoreAnswers(values, key.questions.filter((question) => question.shift === sheet.shift));
        await tx.score.upsert({
          where: { sheetId_answerKeyId_normalizationVer: { sheetId: sheet.id, answerKeyId: key.id, normalizationVer: 1 } },
          update: {},
          create: {
            sheetId: sheet.id, answerKeyId: key.id, rawMark: result.rawMark,
            wrongAnswers: result.wrongAnswers, normalizationVer: 1
          }
        });
        await tx.answerSheet.update({ where: { id: sheet.id }, data: { status: "SCORED" } });
        scored += 1;
      }
      return { scored, awaitingReview: await tx.answerSheet.count({ where: { status: "NEEDS_REVIEW" } }) };
    });
    response.json(counts);
  } catch (error) {
    next(error);
  }
});

app.post("/api/board/results/revisions", async (request, response, next) => {
  try {
    const { publishAt, reason } = z.object({
      publishAt: z.coerce.date(),
      reason: z.string().trim().min(5).max(500)
    }).parse(request.body);
    const revision = await prisma.$transaction(async (tx) => {
      const [applicantCount, scoredCount, latest] = await Promise.all([
        tx.applicant.count({ where: { paymentStatus: { in: ["PAID", "WAIVED"] } } }),
        tx.score.count({ where: { answerKey: { status: "FINAL" }, sheet: { status: "SCORED" } } }),
        tx.resultRevision.findFirst({ orderBy: { revision: "desc" } })
      ]);
      if (scoredCount !== applicantCount) throw new HttpError(409, `Cannot prepare results: ${scoredCount} of ${applicantCount} applicants have scored sheets`);
      const scores = await tx.score.findMany({
        where: { answerKey: { status: "FINAL" } },
        include: { sheet: { include: { applicant: true } } }
      });
      const ranked = normalizeMarks(scores.map((score) => ({
        id: score.sheet.applicant.id,
        rawMark: score.rawMark,
        wrongAnswers: score.wrongAnswers,
        dateOfBirth: score.sheet.applicant.dateOfBirth,
        shift: score.sheet.shift
      })));
      const nextRevision = (latest?.revision ?? 0) + 1;
      const created = await tx.resultRevision.create({
        data: { revision: nextRevision, status: "SCHEDULED", publishAt, reason }
      });
      const scoreByApplicant = new Map(scores.map((score) => [score.sheet.applicantId, score]));
      await tx.result.createMany({
        data: ranked.map((rank) => ({
          revisionId: created.id,
          applicantId: rank.id,
          scoreId: scoreByApplicant.get(rank.id)!.id,
          normalizedMark: rank.normalizedMark,
          rank: rank.rank
        }))
      });
      await tx.outboxEvent.create({
        data: {
          type: "results.scheduled",
          aggregateId: created.id,
          payload: { revision: nextRevision, publishAt: publishAt.toISOString() }
        }
      });
      return created;
    });
    response.status(201).json(revision);
  } catch (error) {
    next(error);
  }
});

app.post("/api/board/results/:revision/publish", async (request, response, next) => {
  try {
    const revisionNumber = Number(request.params.revision);
    const result = await prisma.$transaction(async (tx) => {
      const revision = await tx.resultRevision.findUnique({ where: { revision: revisionNumber } });
      if (!revision) throw new HttpError(404, "Result revision not found");
      if (revision.status === "PUBLISHED") return revision;
      if (revision.publishAt.getTime() > Date.now()) throw new HttpError(409, "The announced publication time has not arrived");
      const staleScores = await tx.result.count({
        where: { revisionId: revision.id, score: { answerKey: { status: { not: "FINAL" } } } }
      });
      if (staleScores > 0) throw new HttpError(409, "This revision uses a superseded answer key; prepare a new revision");
      return tx.resultRevision.update({
        where: { id: revision.id },
        data: { status: "PUBLISHED", publishedAt: new Date() }
      });
    });
    response.json({ revision: result.revision, status: result.status, publishedAt: result.publishedAt });
  } catch (error) {
    next(error);
  }
});

app.get("/api/results/:applicationNumber", async (request, response, next) => {
  try {
    const revision = await prisma.resultRevision.findFirst({
      where: { status: "PUBLISHED", publishAt: { lte: new Date() } },
      orderBy: { revision: "desc" }
    });
    if (!revision) {
      response.status(404).json({ error: "Results have not been published" });
      return;
    }
    const result = await prisma.result.findFirst({
      where: { revisionId: revision.id, applicant: { applicationNumber: request.params.applicationNumber } },
      include: { score: { include: { answerKey: { select: { version: true } } } }, applicant: { select: { applicationNumber: true } } }
    });
    if (!result) {
      response.status(404).json({ error: "Result not found" });
      return;
    }
    const previousRevision = await prisma.resultRevision.findFirst({
      where: { status: "PUBLISHED", publishAt: { lte: new Date() }, revision: { lt: revision.revision } },
      orderBy: { revision: "desc" }
    });
    const previousResult = previousRevision ? await prisma.result.findFirst({
      where: { revisionId: previousRevision.id, applicantId: result.applicantId },
      select: { normalizedMark: true }
    }) : null;
    response.json({
      applicationNumber: result.applicant.applicationNumber,
      mark: result.normalizedMark,
      rawMark: result.score.rawMark,
      rank: result.rank,
      revision: revision.revision,
      revisionReason: revision.reason,
      answerKeyVersion: result.score.answerKey.version,
      normalizationVersion: result.score.normalizationVer,
      previousMark: previousResult?.normalizedMark ?? null
    });
  } catch (error) {
    next(error);
  }
});

app.use((error: unknown, _request: Request, response: Response, _next: NextFunction) => {
  if (error instanceof z.ZodError) {
    response.status(400).json({ error: "Invalid request", details: error.issues });
    return;
  }
  if (error instanceof HttpError) {
    response.status(error.status).json({ error: error.message });
    return;
  }
  if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
    response.status(409).json({ error: "A record with that unique value already exists" });
    return;
  }
  if (error instanceof Prisma.PrismaClientInitializationError) {
    console.error("Database connection failed", error.message);
    response.status(503).json({ error: "Database unavailable. Start PostgreSQL and retry." });
    return;
  }
  console.error(error);
  response.status(500).json({ error: "Internal server error" });
});

const port = Number(process.env.API_PORT ?? 4000);
app.listen(port, () => console.log(`ParikshaHub API listening on http://localhost:${port}`));

class HttpError extends Error {
  constructor(public readonly status: number, message: string) {
    super(message);
  }
}
