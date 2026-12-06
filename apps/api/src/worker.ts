import "./load-env.js";
import { Queue, Worker, type Job } from "bullmq";
import IORedis from "ioredis";
import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();
const connection = new IORedis(process.env.REDIS_URL ?? "redis://localhost:6379", {
  maxRetriesPerRequest: null
});
const queue = new Queue("parikshahub.events.v1", {
  connection,
  defaultJobOptions: {
    attempts: 5,
    backoff: { type: "exponential", delay: 1000 },
    removeOnComplete: false,
    removeOnFail: false
  }
});

const consumer = new Worker("parikshahub.events.v1", async (job: Job) => {
  const event = job.data as { id: string; type: string };
  await prisma.eventReceipt.upsert({
    where: { eventId: event.id },
    update: {},
    create: { eventId: event.id, eventType: event.type, consumer: "audit-projection-v1" }
  });
}, { connection, concurrency: 8 });

consumer.on("failed", (job, error) => {
  console.error(`Queue job ${job?.id ?? "unknown"} failed: ${error.message}`);
});

let publishing = false;
async function publishOutbox() {
  if (publishing) return;
  publishing = true;
  try {
    const events = await prisma.outboxEvent.findMany({
      where: { publishedAt: null },
      orderBy: { occurredAt: "asc" },
      take: 100
    });
    for (const event of events) {
      await queue.add(event.type, {
        id: event.id,
        type: event.type,
        version: event.version,
        aggregateId: event.aggregateId,
        occurredAt: event.occurredAt.toISOString(),
        payload: event.payload
      }, { jobId: event.id });
      await prisma.outboxEvent.update({
        where: { id: event.id },
        data: { publishedAt: new Date(), attempts: { increment: 1 } }
      });
    }
  } catch (error) {
    console.error("Outbox publisher failed; events remain available for retry.", error);
  } finally {
    publishing = false;
  }
}

console.log("ParikshaHub outbox publisher and Redis queue worker started.");
void publishOutbox();
const timer = setInterval(() => void publishOutbox(), 1000);

async function shutdown() {
  clearInterval(timer);
  await consumer.close();
  await queue.close();
  await connection.quit();
  await prisma.$disconnect();
}

process.once("SIGINT", () => void shutdown());
process.once("SIGTERM", () => void shutdown());
