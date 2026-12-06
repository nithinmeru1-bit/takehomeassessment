# Events and queues

The API writes event records to PostgreSQL `OutboxEvent` inside the same transaction as the state change. The worker polls unpublished rows, enqueues them to BullMQ, then records `publishedAt`. Queue names are versioned. The current worker stores a unique `EventReceipt` and has no business side effects beyond that projection.

## Queue policy

| Queue | Envelope | Producer | Consumer | Retry / duplicate handling |
|---|---|---|---|---|
| `parikshahub.events.v1` | `{ id, type, version, aggregateId, occurredAt, payload }` | PostgreSQL outbox publisher | `audit-projection-v1` worker | Five attempts, exponential backoff from 1 second; failed BullMQ jobs retained. Event ID is the job ID; consumer receipt is unique on `eventId`. |

## Event catalogue

All current events have envelope `version: 1`. Payloads are JSON objects. Consumers must treat `id` as the idempotency key and must not infer order from arrival time.

| Type | Payload | Producer | Consumer |
|---|---|---|---|
| `payment.confirmed` | `{ applicantId: string, paymentId: string }` | Payment callback transaction | Audit projection |
| `allocation.completed` | `{ assigned: number, unassigned: number }` | Allocation transaction | Audit projection |
| `answer-key.published` | `{ version: number, status: "PROVISIONAL" \| "FINAL", reason: string }` | Answer-key publication transaction | Audit projection |
| `results.scheduled` | `{ revision: number, publishAt: ISO-8601 string }` | Result revision transaction | Audit projection |

No department endpoint or signed department notification is implemented. A production department receiver should verify an HMAC signature over the exact request body with a per-department secret, enforce timestamp/replay limits, persist the event ID before acknowledging, and expose an authenticated cursor-based replay endpoint. Secret rotation and delivery receipts require a separate versioned interface.
