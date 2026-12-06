# ParikshaHub

ParikshaHub is a runnable full-stack prototype for the Algohire Software Engineer take-home. It demonstrates exam application intake, payment callbacks, deterministic seat allocation, OMR scoring and result publication. It is intentionally a small, explainable slice of the examination lifecycle—not a claim that all 18 assessment scenarios are implemented or load-tested for 9 lakh applicants.

## Run locally

**Prerequisite:** Docker Desktop (or Docker Engine) with Compose.

```powershell
docker compose up --build
```

Open the frontend at [http://localhost:5173](http://localhost:5173) and the API health check at [http://localhost:4000/api/health](http://localhost:4000/api/health). Compose starts PostgreSQL, Redis, the Express API, a Redis/BullMQ event worker and the Vite frontend. The API applies database migrations and inserts demo data on startup.

Demo references: `PH-2026-0001`, `PH-2026-0002`, and `PH-2026-0003`. They represent fictional, fee-waived candidates. New demo applications are fee-pending; eligibility review for waivers is not implemented. From **Applications**, submit the simulated payment for a pending application; from **Centre allocation**, run the deterministic allocator. The candidate portal can look up those references.

## Development

The API, worker, seed script and migration command load settings from the repository-root `.env` file. If it is absent, they use `.env.example` defaults. Copy the example to `.env` when you need custom local settings.

```powershell
Copy-Item .env.example .env
docker compose up -d postgres redis
npm install
npm run db:generate
npm run db:migrate
npm run db:seed
npm run dev
```

The frontend is served on port 5173 and proxies `/api` to port 4000. To scale the queue worker in Compose, use `docker compose up --scale worker=2 worker`. To stop or restart one component, use `docker compose stop worker` / `docker compose restart api`.

## Checks

```powershell
npm test
npm run build
```

The automated tests cover deterministic/capacity-safe allocation, accommodation seat limits, scoring rules, dropped/multiple-answer questions and merit tie-breaks. There is no end-to-end scenario runner or load-test harness yet.

## Architecture and documents

- [Solution and scope decisions](docs/solution.md)
- [OpenAPI interface](docs/openapi.yaml)
- [Event and queue catalogue](docs/events.md)
- [Operations notes](docs/operations.md)

The API persists state in PostgreSQL. Writes that must be atomically coupled to event publication also insert an outbox row in the same transaction. The worker forwards those events to a versioned BullMQ queue in Redis and records idempotent receipts. The current consumer is an audit projection, not a notification or scan-processing service.

## Security and delivery status

This is a local demo with **no authentication/authorization**, a public candidate-reference lookup, demo credentials, and simulated payment callbacks. Do not expose it to the public internet or enter real candidate data. No production URL or walkthrough video has been created. Object storage, real PDF admit cards, vendor/hub simulators, SMS/WhatsApp notifications, deployment, full load testing and most failure scenarios remain out of scope; see the scenario matrix and known limitations in the solution document.
