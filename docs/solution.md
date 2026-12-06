# ParikshaHub — solution and scope

## What this prototype chooses to prove

The brief describes a distributed, high-volume examination platform. A credible minimum is not a set of screens that imply guarantees they do not have. This repository implements a runnable vertical slice with the domain rules most likely to corrupt money, seats or marks:

1. A persisted application and one reusable payment intent per applicant. Duplicate callback event IDs are ignored; successful confirmation and the outbox event commit together.
2. Stable application-time ordering, per-centre/per-shift capacity, district preference traversal, and wheelchair/scribe seat constraints in a deterministic allocator.
3. Checksum-based duplicate sheet ingestion, explicit unreadable-sheet review status, versioned answer key records, deterministic scoring, normalization, and numbered scheduled result revisions gated by publication time.
4. An outbox publisher, Redis/BullMQ queue and idempotent event-receipt consumer demonstrate durable event handoff and retries.

This is a development prototype with demo users and records. It is **not safe for production or public deployment**. In particular, administration endpoints have no authentication; there is no candidate identity verification; a reference number is not an authorization factor.

## Requirements derived from the brief

| Requirement | Prototype decision |
|---|---|
| Payment callback retries and gateway disagreement | A unique payment row per applicant, callback-event deduplication and terminal success. Demo applications cannot self-assert fee waiver; only pre-seeded demo applicants have one. Eligibility review, status-query reconciliation and real gateway charging are not implemented. |
| District preferences and accommodation | Evaluate each candidate's district preferences in order and choose the first available center/shift with required capacity. A candidate who cannot be accommodated remains unassigned. |
| Repeatable allocation | Sort by application timestamp then immutable ID; order centers by ID; write the complete run in a serializable transaction. Concurrent allocation conflict/retry orchestration is not implemented. |
| Sheet retransmission | Unique applicant/checksum prevents an identical upload from creating another sheet record. The image key is metadata only; no object store or resumable upload exists. |
| Mark provenance | Score rows reference a sheet, key version and normalization version; answer keys and result revisions are versioned records. |
| Publication time | A result revision is prepared in advance. The public result endpoint returns only the latest published revision whose time is reached. A scheduled publisher/clock abstraction is not implemented; an operator must call the publish endpoint after the deadline. |
| Event delivery | Transactional outbox is polled into BullMQ. The event ID is the queue job ID; the consumer receipt is unique by event ID. This is a demonstration, not a complete event-driven service topology. |
| Privacy | Candidate lookup selects only application status, seat and result fields. It is still not authorized and must not be used with real data. |

## Conflicts, assumptions and unresolved questions

- **“At the exact minute” vs. reliable publication:** the prototype enforces “not before” and requires an operator action; it does not promise a distributed scheduler will publish at the exact wall-clock instant. Production needs a scheduler with a defined clock source, health checks and a pre-published read model.
- **Fairness vs. preferences:** “by district preference, then by application time” does not fully specify cross-district contention or centre/shift choice. This implementation processes candidates in application-time order and traverses each candidate's preference list, assigning the first feasible slot. Confirm the intended fairness policy with the board.
- **Accessibility capacity:** a centre has independent total, step-free and scribe seat ceilings per shift. The brief does not define whether scribe seats overlap step-free seats or how an accommodation shortage should be escalated.
- **Payment authority:** when callback and status query disagree, the brief does not define a source-of-truth or reversal policy. The prototype treats a success callback as confirmation and does not model refunds/charge reversals.
- **Scoring completeness:** this demo permits a small 10-question seeded key; the final-key score endpoint does not implement key revision/re-score orchestration or attendance reconciliation.
- **Privacy and identity:** role-based login, candidate verification, operator approval, retention and audit-access policy are required before any public deployment.

## Architecture

```text
 React + Vite
      | HTTP /api
 Express + TypeScript API
      | Prisma transactions       | outbox polling
 PostgreSQL ----------------------+
      |                             v
      |                         BullMQ queue
      |                             |
      +----------------------- Redis
                                    |
                              audit-projection worker
```

The API owns the current prototype domain schema; it is not yet a set of independently owned service databases. PostgreSQL is the source of truth. Outbox rows are committed with domain changes and the publisher marks each row after enqueue; queue IDs make the enqueue operation deduplicable across a publisher crash. The demo worker records receipts idempotently. Failed queue jobs use exponential retry and remain available for inspection.

### Boundaries

- **Web:** board overview, application register, allocation action and candidate status lookup.
- **API:** application/payment simulator endpoints, allocation, sheet metadata ingestion, scoring and result revision/read endpoints.
- **Worker:** outbox polling, Redis queue publication and idempotent event receipt projection.
- **PostgreSQL:** applications, payments, centres, assignments, answer keys, sheet metadata, scores, revisions, results, outbox and event receipts.
- **Redis:** BullMQ broker/queue only. It is not authoritative state.

### Short decision records

**ADR-1 — PostgreSQL as the authority.** Unique constraints and transactions protect payment intent uniqueness, allocation ownership, score provenance and result revision uniqueness. Redis is rebuildable infrastructure, not a substitute for durable state.

**ADR-2 — Transactional outbox.** Do not update domain state and publish directly to the broker in separate operations. Store the event in the same database transaction; an independent publisher retries delivery.

**ADR-3 — Deterministic greedy allocation for the demo.** Use explicit stable sort keys and fixed traversal. This is easy to explain and test, but the board must approve the fairness policy before scale-out.

**ADR-4 — Keep unsupported guarantees explicit.** No deployment, identity stack, object storage or external vendor is added without a working implementation and test. The exposed unauthenticated demo endpoints are local-only.

## Scenario status

“Partial” means only the described narrow mechanism exists; it is not a claim that the full assessment scenario passes. No scenario runner currently exercises end-to-end faults.

| # | Status | Notes |
|---:|---|---|
| 1 | Partial | Payment intent reuse and callback event dedupe; no gateway timeout/status reconciliation or callback integration test. |
| 2 | Partial | Stable allocator and capacity/accommodation unit test; no 900k scale run or full random-action property test. |
| 3 | Not implemented | Cancellation/reassignment/card invalidation/notifications absent. |
| 4 | Not implemented | Admit-card worker, object storage and recovery absent. |
| 5 | Not implemented | Candidate photo update/card priority absent. |
| 6 | Not implemented | Card generation status and download path absent. |
| 7 | Partial | Duplicate checksum is idempotent; no resumable object upload/hub simulator. |
| 8 | Partial | Unreadable sheets are marked `NEEDS_REVIEW`; no human review UI or completion gate. |
| 9 | Not implemented | Objection payment/refund ledger absent. |
| 10 | Partial | Publishing a newer final key supersedes the old one; the score action re-scores readable sheets and result preparation re-normalizes from that key. The run is synchronous, does not fan out at scale, and has no end-to-end correction test. |
| 11 | Not implemented | No bulk scoring queue or crash-recovery scenario. |
| 12 | Partial | Result reads use persisted result rows and enforce publication timestamp; no schedule automation, load test or cache/read replica. |
| 13 | Not implemented | No SMS/WhatsApp vendor simulator or notification ledger. |
| 14 | Not implemented | No post-publication correction fan-out. |
| 15 | Not implemented | No attendance event/reconciliation model. |
| 16 | Partial | Unreadable sheet gets a review status; corrupt-image detection and dead-letter alerts absent. |
| 17 | Partial | Queue envelope carries version 1; old/new schema compatibility is not implemented. |
| 18 | Not implemented | No event-sourced rebuild of the merit list. |

## Known limitations and AI use

- No authentication or authorization, no production secrets handling and no real candidate data.
- No object storage; `imageKey` is only a database field.
- Allocation endpoint replaces the full assignment set and has no cancellation/reallocation policy or conflict retry.
- The database schema is a monolith; independently deployed service ownership and read-model rebuilds are future work.
- Queue consumer is an audit receipt projection only. Notifications, DLQs/alert routing and replay tooling are not implemented.
- Result publication is operator-triggered, scoring is synchronous and demo-sized; no high-volume/load claims are made.
- The user requested an implementation from the assessment brief. AI assistance was used to scaffold and implement this slice; package build and focused tests are the verification performed. Review all source and design decisions before submission and be ready to explain them.
