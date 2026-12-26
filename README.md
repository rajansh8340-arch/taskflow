# QueueFlow — Distributed Job Queue Management System

QueueFlow is a full-stack distributed job queue and background processing platform built with Node.js, TypeScript, Express, BullMQ, Redis, MongoDB, Socket.IO, and React.

It demonstrates production-oriented system design concepts including priority queuing, scheduled/delayed execution, exponential/fixed retry policies, Dead Letter Queue (DLQ) recovery, worker heartbeats and failure detection, idempotency protection, queue pause/resume controls, real-time WebSocket updates, and time-filtered analytics.

---

## Architecture

```text
┌───────────────────────────┐      REST + Cookies (JWT)      ┌────────────────────────────────────┐
│  React + TypeScript SPA   │ ─────────────────────────────▶ │  Express + TypeScript API Server   │
│  (Vite, TanStack Query)   │ ◀───────────────────────────── │  - Auth, RBAC, Rate Limiting, Zod  │
│  - Dark/Light SaaS UI     │      Socket.IO WebSockets      │  - BullMQ Producer & Queue Admin   │
└───────────────────────────┘                                │  - Redis Pub/Sub -> Socket Relay   │
                                                             └──────────┬───────────────┬─────────┘
                                                                        │               │
                                                        MongoDB (Atlas) │               │ Redis (BullMQ + Pub/Sub)
                                                        Source of Record│               │ Queue & Events
                                                                        ▼               ▼
                                                             ┌────────────────────────────────────┐
                                                             │  Independent Worker Process(es)    │
                                                             │  - BullMQ Consumer (concurrency=5) │
                                                             │  - Idempotency & Cancel Guards     │
                                                             │  - Heartbeats + DLQ Transitions    │
                                                             └────────────────────────────────────┘
```

### Design Principles
- **MongoDB as System of Record, Redis/BullMQ as Scheduler**: Redis handles low-latency priority queues, delayed scheduling, retries, and Pub/Sub; MongoDB persists full searchable job history, execution logs, and worker telemetry.
- **Horizontally Scalable Workers**: `worker/` runs independently from `server/` (`docker compose up --scale worker=3` or multiple local processes) with heartbeat-based liveness detection and automatic stale `running` job recovery.
- **Realtime Event Relay**: Workers publish `job:updated`, `job:completed`, `job:failed`, `worker:updated`, and `stats:updated` to Redis Pub/Sub (`queueflow:realtime`), which the API relays over Socket.IO without tight coupling between workers and HTTP pods.

---

## Core Features

1. **Advanced Job Management (`/jobs`)**: Paginated table, search by Job ID / name / handler type, filter by status, priority, and date range, sort by creation or execution time, inline retry/cancel, and full execution history.
2. **4-Tier Priority Queue**: `critical` (`1`) > `high` (`3`) > `normal` (`5`, also normalizes legacy `medium`) > `low` (`10`) on a single shared BullMQ sorted priority queue.
3. **Scheduled Jobs (`/scheduled`)**: Schedule jobs via delay or exact future date/time (`runAt`), monitor live next-execution countdowns, reschedule/edit payload or priority (`PATCH /api/jobs/:id`), or cancel before execution.
4. **Dead Letter Queue (`/dlq`)**: Captures jobs that exhausted retries with `failReason`, attempt counters, and `lastFailedAt`, supporting inspection plus single and bulk requeue.
5. **Real-Time Monitoring**: Live Socket.IO status pill, instant dashboard/table/worker updates, and toast notifications on completion, retry/DLQ failure, and queue state changes.
6. **Worker Monitoring (`/workers`)**: Dedicated telemetry view showing worker ID, host/PID, health (`healthy` / `degraded` / `offline`), active slot utilization (`activeJobs / concurrency`), uptime, heartbeat age, and recent job activity.
7. **Analytics & Reports (`/analytics`)**: Interactive charts and breakdowns for `Today`, `Last 7 Days`, `Last 30 Days`, and `Custom Range` — outcomes over time, average processing latency trend, priority distribution, throughput (`/hr`), and per-worker performance.
8. **Execution Logs & Debugging (`/jobs/:id`)**: Visual lifecycle stepper, attempt progress bar, copyable JSON payload/result, backoff metadata, and structured execution logs searchable by keyword, level (`info`/`warn`/`error`), and event.
9. **Queue Controls (`/queue`)**: Live BullMQ + Redis ping health, Pause/Resume queue toggle, bulk retry failed jobs, and cleanup of completed/failed/cancelled jobs with confirmation dialogs.
10. **SaaS UI/UX**: Responsive sidebar + topbar navigation, persisted Dark & Light themes, loading skeletons, empty/error states, confirmation dialogs, and toast notifications.
11. **Reliability & Security**: JWT access + rotating refresh tokens in `httpOnly` cookies (plus `Bearer` header support), Zod runtime validation, centralized error handling, auth & general API rate limiting, `Idempotency-Key` deduplication, configurable exponential/fixed backoff, and worker failure recovery.

---

## Tech Stack

| Layer | Technology |
|---|---|
| Frontend | React 18, TypeScript, Vite, Tailwind CSS, TanStack Query, React Router, Axios, Socket.IO Client |
| Backend API | Node.js, Express, TypeScript, Zod, Pino, Helmet, Express Rate Limit, Swagger (`swagger-jsdoc`) |
| Database | MongoDB + Mongoose |
| Queue & Realtime | Redis + BullMQ (`jobs-queue`), `ioredis`, Redis Pub/Sub, Socket.IO |
| Testing | Jest, Supertest, `mongodb-memory-server`, Vitest, React Testing Library |
| Deployment | Docker, Docker Compose, Nginx |

---

## Repository Structure

```text
queueflow-main/
├── client/          # React + TypeScript dashboard SPA
├── server/          # Express + TypeScript API service, Swagger docs, Jest tests
├── worker/          # Independent BullMQ worker process
├── docker/          # docker-compose.yml for Mongo, Redis, API, Worker, Client
└── README.md
```

---

## Local Setup

### Prerequisites
- Node.js 20+
- MongoDB (local or MongoDB Atlas `mongodb+srv://...`)
- Redis 5.0+ (local, Docker, or Upstash/Redis Cloud `redis://` / `rediss://`)

### 1. Install Dependencies
```bash
cd server && npm ci
cd ../worker && npm ci
cd ../client && npm ci
```

### 2. Configure Environment Variables
Copy the example files:
```bash
cp server/.env.example server/.env
cp worker/.env.example worker/.env
cp client/.env.example client/.env
```

#### `server/.env`
| Variable | Description | Default / Example |
|---|---|---|
| `NODE_ENV` | Runtime mode (`development`, `production`, `test`) | `development` |
| `PORT` | API HTTP port | `5000` |
| `MONGO_URI` | MongoDB connection string | `mongodb://localhost:27017/queueflow` |
| `REDIS_URL` | Optional full Redis URI (`redis://` or `rediss://`) | *(empty; overrides host/port)* |
| `REDIS_HOST` / `REDIS_PORT` | Redis host & port when `REDIS_URL` is unset | `localhost` / `6379` |
| `REDIS_USERNAME` / `REDIS_PASSWORD` / `REDIS_TLS` | Optional Redis ACL & TLS flags | *(empty / `false`)* |
| `JWT_ACCESS_SECRET` / `JWT_REFRESH_SECRET` | Secrets for signing JWTs | *(change in production)* |
| `JWT_ACCESS_EXPIRES_IN` / `JWT_REFRESH_EXPIRES_IN` | Token lifetimes | `15m` / `7d` |
| `CLIENT_URL` | Allowed CORS origin for SPA & Socket.IO | `http://localhost:5173` |
| `COOKIE_SECURE` | Optional override for `Secure` auth cookies | `false` on HTTP |
| `LOG_LEVEL` | Pino log level | `info` |

#### `worker/.env`
`NODE_ENV`, `MONGO_URI`, `REDIS_URL` (or `REDIS_HOST`/`REDIS_PORT`/`REDIS_USERNAME`/`REDIS_PASSWORD`/`REDIS_TLS`), `API_URL`, `WORKER_CONCURRENCY`, `LOG_LEVEL`.

#### `client/.env`
`VITE_API_URL=http://localhost:5000`

### 3. Seed Demo Data (Optional)
Populate sample completed, failed, dead-letter, and scheduled jobs via CLI (or click **Seed Sample Data** / **Run Demo Burst** inside the Dashboard):
```bash
cd server && npm run seed
```
Demo account created by CLI seed: `demo@queueflow.dev` / `password123`.

### 4. Start All Services
Run in three terminals:
```bash
cd server && npm run dev
cd worker && npm run dev
cd client && npm run dev
```
- Frontend UI: `http://localhost:5173`
- API Health: `http://localhost:5000/health`
- Swagger API Docs: `http://localhost:5000/api-docs`

---

## Run with Docker Compose

```bash
cd docker
docker compose up --build
```

Scale workers horizontally:
```bash
cd docker
docker compose up --build --scale worker=3
```

---

## API Reference (Summary)

### Authentication (`/api/auth`)
- `POST /api/auth/register` — Register user and set `qf_access_token` / `qf_refresh_token` cookies
- `POST /api/auth/login` — Authenticate and receive user + cookies + access token
- `POST /api/auth/refresh` — Rotate refresh token and issue new tokens
- `POST /api/auth/logout` — Revoke refresh token and clear cookies
- `GET /api/auth/me` — Get current authenticated user

### Jobs, Scheduling & DLQ (`/api/jobs`)
- `POST /api/jobs` — Create/enqueue/schedule job (`name`, `type`, `payload`, `priority`, `delayMs`/`runAt`, `maxAttempts`, `backoffType`, `backoffDelayMs`, `idempotencyKey` or `Idempotency-Key` header)
- `GET /api/jobs` — List jobs (`search` by ID/name/type, `status`, `priority`, `from`, `to`, `sortBy`, `sortOrder`, `page`, `limit`)
- `GET /api/jobs/scheduled` — List upcoming scheduled jobs sorted by `runAt`
- `GET /api/jobs/dlq` — List dead-letter jobs with search & pagination
- `POST /api/jobs/dlq/retry-all` — Requeue all eligible dead-letter jobs
- `GET /api/jobs/:id` — Get job details + searchable/filterable logs (`logSearch`, `logLevel`, `logEvent`)
- `PATCH /api/jobs/:id` — Edit/reschedule eligible `pending`/`scheduled` jobs
- `POST /api/jobs/:id/cancel` — Cancel eligible job and remove from BullMQ
- `POST /api/jobs/:id/retry` — Manually retry a `failed` or `dead_letter` job
- `DELETE /api/jobs/:id` — Delete non-running job and its logs

### Queue Controls (`/api/queue`)
- `GET /api/queue/health` — BullMQ counts, paused state, Redis ping latency, Mongo status counts
- `POST /api/queue/pause` — Pause BullMQ queue consumption
- `POST /api/queue/resume` — Resume BullMQ queue consumption
- `POST /api/queue/retry-failed` — Retry all failed and dead-letter jobs
- `POST /api/queue/clean` — Clean eligible `completed`, `failed`, or `cancelled` jobs (`olderThanMinutes`)

### Workers (`/api/workers`) & Analytics (`/api/analytics`)
- `GET /api/workers` — List workers with health (`healthy`/`degraded`/`offline`), uptime, workload, and recent jobs
- `POST /api/workers/heartbeat` — Worker heartbeat endpoint
- `GET /api/analytics/dashboard` — Live dashboard summary counts, success rate, average latency
- `GET /api/analytics/overview` — Date-filtered overview (`range=today|7d|30d|custom&from=...&to=...`), throughput, priority distribution
- `GET /api/analytics/timeseries` — Hourly/daily job outcomes and average processing latency
- `GET /api/analytics/workers` — Per-worker execution counts, success rate, and average duration
- `POST /api/analytics/seed-demo` — Seed realistic demo jobs for the current user

### Socket.IO Events
- `job:created`, `job:updated`, `job:completed`, `job:failed`, `worker:updated`, `stats:updated`, `queue:updated`

---

## Testing

### Backend API, Reliability & Analytics Tests (`server`)
```bash
cd server
npm test
```
Uses `mongodb-memory-server` and Supertest to run auth, job management, scheduling, DLQ, queue controls, analytics, Redis config, and worker failure recovery tests without requiring external services.

### Live BullMQ + Redis Queue Verification (`server`)
With a running Redis instance configured in `server/.env`:
```bash
cd server
npm run verify:queue
```
Tests live priority ordering (`critical` dequeued before `low`), retry attempts, and pause/resume on an isolated temporary queue.

### Frontend Component Tests (`client`)
```bash
cd client
npm test
```

---

## UI Screens

- **Dashboard (`/dashboard`)**: Live KPI cards, 14-day throughput chart, queue highlights, worker status, recent jobs feed, **Seed Sample Data**, and **Run Demo Burst**.
- **Jobs (`/jobs`)**: Full management table with ID/name/type search, status/priority/date filters, sorting, and inline retry/cancel.
- **Create Job (`/jobs/new`)**: Quick presets, 4-level priority selector, immediate/delay/datetime scheduling, backoff policy, and idempotency key generator.
- **Job Detail (`/jobs/:id`)**: Visual lifecycle stepper, attempt progress, copyable JSON, and searchable/filterable execution logs.
- **Scheduled Jobs (`/scheduled`)**: Upcoming jobs with live execution countdowns and reschedule modal.
- **Dead Letter Queue (`/dlq`)**: Exhausted jobs with error banners, inspection links, and single/bulk requeue.
- **Workers (`/workers`)**: Per-worker health badges, concurrency workload bars, uptime, heartbeats, and recent job activity.
- **Queue Controls (`/queue`)**: Pause/resume toggle, Redis latency & BullMQ counters, bulk retry, and cleanup controls.
- **Analytics (`/analytics`)**: Interactive timeframe charts for outcomes, processing latency, priority split, and worker performance.
