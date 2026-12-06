# Operations

## Local topology

`docker compose up --build` runs PostgreSQL, Redis, API, worker and Vite frontend. PostgreSQL is durable in the named `postgres_data` volume. Redis is a queue service and may be rebuilt from outbox state; this prototype does not implement a full replay/repair command. API health checks PostgreSQL connectivity. The worker retries event jobs five times with exponential backoff. Compose can run multiple worker copies using `docker compose up --scale worker=2 worker`.

This repository is not deployed publicly. It has no production URL, TLS configuration, identity provider, secrets manager, object storage, alerting or production sizing numbers. The API and frontend are development servers inside Compose.

## Release-day capacity plan (not measured)

The assessment cites 9 lakh admit-card downloads in 48 hours (about 5.2 requests/second averaged across 48 hours) and 20 lakh result lookups in one hour (about 556 requests/second averaged across that hour, before peaks). This repository has no load-test results and makes no throughput guarantee.

For production, serve immutable PDFs from S3-compatible storage/CDN and serve a precomputed, indexed result read model independently from scoring workers. Place API replicas behind a load balancer; scale scoring, admit generation, outbox publication and notification queues independently. Apply admission control and bounded queues rather than allowing vendor backlogs to consume API capacity. Instrument queue age/depth, failed jobs, outbox lag, database pool saturation, read latency, publication readiness and notification delivery per channel.

## Correctness and recovery

- Keep PostgreSQL as money, allocation, key, score and revision authority. Reconcile payment callbacks with gateway status before terminal accounting in a production gateway adapter.
- Make admission-card objects immutable/versioned. QR verification must resolve current validity from a durable read model, not trust embedded claims alone.
- Gate result publication on a complete final-key scoring run and atomic read-model activation. Preserve the prior revision and write correction reason/audit records.
- Keep outbox rows until durable broker handoff is confirmed; alert on oldest unpublished row. Use consumer idempotency records, bounded retries and a dead-letter workflow with operator replay.
- The current demo does not implement these production controls and must remain local.

## Rough cost

No responsible monthly estimate is possible from this local-only prototype: cloud region, managed PostgreSQL/Redis sizing, object retention, CDN egress, SMS/WhatsApp pricing, uptime target and deployment platform are unspecified. Obtain those inputs and run representative benchmarks before estimating.
