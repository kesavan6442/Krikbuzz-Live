# Krikbuzz Live — Architecture

## 1. System Architecture Diagram

```mermaid
flowchart TB
    subgraph Clients["Clients"]
        UI["React 18 + Vite + Bootstrap 5\n(Axios REST + Socket.IO Client)"]
        WS["Native WebSocket Clients\n(/ws?matchId=<id>&since=<seq>)"]
    end

    LB["Load Balancer\n(HTTP + WebSocket Upgrade)"]

    subgraph Backend["Stateless Node.js + Express Backend (2+ Instances)"]
        API_A["Instance A (PORT 5000)\nExpress + ws + Socket.IO"]
        API_B["Instance B (PORT 5001)\nExpress + ws + Socket.IO"]
        SIM["Per-Match Ball Simulator\n(ballSimulator.js, 3s loop)"]
    end

    subgraph Data["Shared State & Real-Time Transport"]
        REDIS["Redis Pub/Sub (Optional G1)\nkrikbuzz:events + @socket.io/redis-adapter"]
        MONGO[("MongoDB + Mongoose\n(Local or Atlas)")]
    end

    AI["Google Gemini REST API\n(gemini-3.5-flash-lite + Fallbacks)"]

    UI -->|"REST + JWT / Socket.IO"| LB
    WS -->|"Native WS (/ws)"| LB
    LB --> API_A
    LB --> API_B
    API_A <-->|"pub / sub / ioSub"| REDIS
    API_B <-->|"pub / sub / ioSub"| REDIS
    API_A --> MONGO
    API_B --> MONGO
    SIM -->|"atomic nextSeq + lease"| MONGO
    SIM --> API_A
    API_A -->|"async non-blocking"| AI
    API_B -->|"async non-blocking"| AI
```

---

## 2. Exact Required Endpoints & Real-Time Contract

All required contract endpoints and message formats are preserved exactly:

| Contract | Endpoint / Format | Auth | Exact Behavior |
| --- | --- | --- | --- |
| Health | `GET /api/health` | Public | Returns `{ "status": "ok", "service", "instanceId", "database", "redis", "timestamp" }` |
| Signup | `POST /api/auth/signup` | Public | Body `{ email, password, name }` → always assigns `role: "fan"`, returns `{ "token", "user" }` |
| Login | `POST /api/auth/login` | Public | Body `{ email, password }` → returns `{ "token", "user" }` |
| List Matches | `GET /api/matches` | Public | Returns all matches with status, format, venue, score, overs, target, and result |
| Ball History | `GET /api/matches/:id/balls?since=<seq>` | Public | Returns `{ "balls": [...] }` with every ball where `seq > since`, sorted ascending |
| Native WebSocket | `/ws?matchId=<id>&since=<seq>` | Public | Streams `{ "type": "ball", "seq": <int>, "data": {...} }` in strictly increasing `seq` order |
| Predictions | `POST /api/matches/:id/predictions` | Bearer JWT | Body `{ innings, over, bucket }` where `bucket` is `"0-5"`, `"6-10"`, or `"11+"` |
| Leaderboard | `GET /api/matches/:id/leaderboard` | Public | Returns ranked players (`rank`, `name`, `totalPoints`) |
| Fan Chat | `POST /api/matches/:id/chat` | Bearer JWT | Body `{ text }` → `422` if moderated, `429` if > 5 msgs / 10s, broadcasts live |
| Ask the Match | `POST /api/matches/:id/ask` | Public | Body `{ question }` → returns `{ "answer": "..." }` grounded in MongoDB facts |
| Simulate Ball | `POST /api/matches/:id/simulate` | Admin JWT | Triggers one simulated delivery immediately (`401` unauth, `403` fan) |

Additional supporting endpoints: `GET /api/auth/me`, `GET /api/matches/:id`, `GET /api/matches/:id/summaries`, `GET /api/matches/:id/scorecard`, `GET /api/matches/:id/predictions/me`, `GET /api/matches/:id/chat`, `GET /api/matches/:id/chat/ai-recap`, `GET /api/matches/:id/ai-prediction-hint`, `GET /api/matches/:id/ai-pulse`, `GET /api/matches/:id/ai-coach`, and `/api/admin/*` (protected by `authMiddleware` + `adminMiddleware`).

---

## 3. Data Model (MongoDB + Mongoose)

### `User` (`backend/models/User.js`)
| Field | Type / Rules | Purpose |
| --- | --- | --- |
| `name` | `String`, required, 2–60 chars | Display name on chat & leaderboard |
| `email` | `String`, required, **unique**, lowercase | Login identifier |
| `password` | `String`, required, `select: false` | `bcryptjs` hash (never returned in queries) |
| `role` | `"fan"` \| `"admin"`, default `"fan"` | Enforced server-side by `adminMiddleware` |
| `createdAt` | `Date`, default `Date.now` | Audit timestamp |

### `Match` (`backend/models/Match.js`)
| Field | Type / Rules | Purpose |
| --- | --- | --- |
| `matchId` | `String`, required, **unique** | Public URL/WS key (e.g., `demo`) |
| `name`, `teamA`, `teamB`, `venue` | `String` | Match metadata |
| `format` | `"T20"` \| `"ODI"` \| `"Test"`, default `"T20"` | Match format badge & filtering |
| `status` | `"upcoming"` \| `"live"` \| `"completed"` | Lifecycle state & simulator guard |
| `startTime`, `result` | `Date` (`null`), `String` (`""`) | Schedule & final result text |
| `totalOvers`, `innings` | `Number` (default `20`), `1` \| `2` | Format limit & active innings |
| `battingTeam`, `bowlingTeam` | `String`, required | Active batting/bowling sides |
| `runs`, `wickets`, `legalBalls`, `runRate` | `Number` (defaults `0`) | Live scoreboard snapshot |
| `nextSeq` | `Number`, default `0` | Atomic `$inc` counter for ball `seq` |
| `inningsStartSeq` | `Number`, default `0` | Marks where current innings began (prevents old cycle mixing) |
| `cycle` | `Number`, default `1` | Incremented when `demo` loops a new match |
| `firstInningsScore`, `target` | `Number` \| `null` | Real chase metrics during Innings 2 |
| `inningsSummaries`, `latestBall` | `[Object]`, `Object` \| `null` | Fast scoreboard & summary snapshots |
| `simulatorLockUntil` | `Date` \| `null` | MongoDB lease preventing double-ticking across instances |

### `Ball` (`backend/models/Ball.js`)
- Fields: `matchId`, `seq` (`>= 1`), `innings` (`1` \| `2`), `over`, `ball`, `batsman`, `bowler`, `runs` (off bat), `extras`, `extraType` (`null` \| `"wide"` \| `"noball"` \| `"bye"` \| `"legbye"`), `isWicket`, `wicketType` (`null` \| `"bowled"` \| `"caught"` \| `"lbw"` \| `"run out"` \| `"stumped"`), `commentary`, `createdAt`.
- **Indexes:**
  - `{ matchId: 1, seq: 1 }` (**unique**) — guarantees zero duplicate sequence numbers and fast `?since=<seq>` replay.
  - `{ matchId: 1, innings: 1, over: 1 }` — speeds up over locking, scoring, and scorecard aggregation.

### `Prediction` (`backend/models/Prediction.js`)
- Fields: `userId` (`ObjectId` → `User`), `matchId`, `cycle` (default `1`), `innings` (`1` \| `2`), `over`, `bucket` (`"0-5"` \| `"6-10"` \| `"11+"`), `actualRuns` (`null` until scored), `points` (default `0`), `status` (`"pending"` \| `"scored"`), `createdAt`.
- **Indexes:**
  - `{ userId: 1, matchId: 1, cycle: 1, innings: 1, over: 1 }` (**unique**) — prevents duplicate predictions even under concurrent HTTP requests, while allowing looped `demo` cycles to play cleanly.
  - `{ matchId: 1, cycle: 1, innings: 1, over: 1, status: 1 }` — speeds up over-end scoring and leaderboard aggregation.

### `Chat` (`backend/models/Chat.js`)
- Fields: `userId` (`ObjectId` → `User`), `matchId`, `username`, `text` (max `300` chars), `createdAt`.
- **Index:** `{ matchId: 1, createdAt: -1 }` — fast load of the latest 50 messages per match.

### `InningsSummary` (`backend/models/InningsSummary.js`) — G2
- Fields: `matchId`, `cycle` (default `1`), `innings` (`1` \| `2`), `team`, `score`, `overs`, `runRate`, `highlights` (strictly 3 strings: `[batting, bowling, key moment]`), `status` (`"generating"` \| `"completed"` \| `"fallback"`), `source` (`"pending"` \| `"gemini"` \| `"fallback"`), `generatedAt`.
- **Index:** `{ matchId: 1, cycle: 1, innings: 1 }` (**unique**) — atomically claims summary generation and physically blocks duplicate records.

---

## 4. Dual Real-Time WebSocket Architecture (Single & Multi-Instance G1)

Both Socket.IO and native WebSocket share the exact same Node.js `http.Server` port:
- `new WebSocketServer({ noServer: true })` handles HTTP `upgrade` requests **only** when `url.pathname === "/ws"`.
- Socket.IO handles `/socket.io/` upgrades independently with rooms `match:<id>` and `lobby`.

When `REDIS_URL` is configured, `backend/services/redisPubSub.js` creates three dedicated connections:
1. **`publisher`** — publishes native `/ws` events to `krikbuzz:events` and serves Socket.IO adapter publishing.
2. **`subscriber`** — subscribes to `krikbuzz:events` (JSON strings) and invokes `deliverLocalNativeEvent()` on every instance.
3. **`ioSubscriber`** — dedicated to `@socket.io/redis-adapter` (buffer-mode `pSubscribe`/`subscribe`).

**Zero-duplicate delivery rule (`backend/sockets/socketHandler.js`):**
- **Socket.IO (`match:<id>`, `lobby`):** the originating instance emits via `io.to(...).emit(...)` **once**; `@socket.io/redis-adapter` relays it to all other instances automatically.
- **Native WebSocket (`/ws`):** the originating instance publishes `{ event, matchId, payload, originInstanceId }` to `krikbuzz:events`; every instance delivers only to its local `nativeClientsByMatch.get(matchId)` clients while preserving `replaying`, `liveBuffer`, and `lastSentSeq`.
- **Single-instance dev (`REDIS_URL` unset):** `getRedisStatus()` reports `"disabled"` and both layers broadcast locally once.

On `SIGINT`/`SIGTERM`, `gracefulShutdown()` in `backend/server.js` stops all simulators (`stopAllSimulators()`), closes `/ws` and Socket.IO sockets (`closeSockets()`), closes the HTTP server, quits all Redis clients (`closeRedisPubSub()`), and disconnects MongoDB (10s safety exit timeout).

---

## 5. Reconnection & Race-Condition-Free Replay

When a client connects to `/ws?matchId=demo&since=10`:

1. **Register & buffer first:** Add client to `nativeClientsByMatch` with `replaying = true`, `lastSentSeq = 10`, and `liveBuffer = []` **before** querying MongoDB.
2. **Replay from DB:** Query `Ball.find({ matchId: "demo", seq: { $gt: 10 } }).sort({ seq: 1 }).lean()` and send every missed ball while advancing `lastSentSeq`.
3. **Buffer live balls during replay:** If ball `15` arrives during the DB query, it goes into `liveBuffer` instead of overtaking `11..14`.
4. **Flush & deduplicate:** Sort `liveBuffer` by `seq`, send only items where `seq > lastSentSeq`, clear the buffer, and set `replaying = false`.
5. **Stream live:** Send every subsequent ball with `seq > lastSentSeq`.

Result: **Zero missed balls, zero duplicates, strictly ordered delivery.**

---

## 6. Safe Sequence Allocation, Prediction Locking & Atomic Scoring

- **Restart-safe `seq`:** `ensureDemoMatch()` syncs `Match.nextSeq` against the highest `Ball.seq` in MongoDB on startup. Every simulated delivery allocates `seq` atomically via `Match.findOneAndUpdate({ matchId }, { $inc: { nextSeq: 1 } }, { new: true })`.
- **Simulator lease:** `tryAcquireSimulatorLease()` sets `simulatorLockUntil` in MongoDB so two instances don't double-tick the same match.
- **Prediction locking:** Rejects requests if `innings < match.innings`, `match.legalBalls > (over - 1) * 6`, or any ball (even a wide) already exists in the current innings cycle (`seq > inningsStartSeq`).
- **Duplicate prevention:** Unique index `{ userId, matchId, cycle, innings, over }` returns MongoDB error `11000` → HTTP `409`.
- **Atomic scoring:** `scoreOverPredictions()` computes `runs + extras` and updates each record with `Prediction.findOneAndUpdate({ _id, status: "pending" }, { $set: { actualRuns, points, status: "scored" } })`, preventing double-awarded points.

---

## 7. AI Integration & Fallback Strategy (`backend/services/aiService.js`)

**MongoDB and backend calculations are always the single source of truth.**

- **`generateBallCommentary` (M6a):** Live score updates never wait for Gemini. Factual fallback commentary is saved and broadcast first; Gemini runs asynchronously in `setImmediate()` and pushes a `commentary` update once complete.
- **`moderateChatMessage` (M5):** Fast deterministic blocklist runs first, then Gemini safety classification. If Gemini is unavailable, the deterministic filter decides (`runFallbackModeration`) — abusive messages are never silently approved.
- **`answerMatchQuestion` (M6b):** `computeMatchFacts()` calculates batting, bowling, extras, chase metrics, and recent deliveries from MongoDB; Gemini must answer strictly from that JSON and refuse unavailable or off-topic questions.
- **`generateInningsSummary` (G2):** Atomically claimed via `InningsSummary` unique index on innings end; generates exactly 3 grounded highlights with `buildFallbackInningsHighlights()` fallback.
- **Additional AI helpers:** `generatePredictionHint`, `generateMatchPulse`, `generateChatRecap`, `generateCoachTip` — all grounded in real MongoDB data with deterministic fallbacks.

---

## 8. Key Technical Trade-offs

| Decision | Why We Chose It | Trade-off | Production Upgrade Path |
| --- | --- | --- | --- |
| **Dual `ws` + Socket.IO** on one HTTP server | Satisfies exact `/ws?matchId=<id>&since=<seq>` contract while giving React Socket.IO rooms & auto-reconnect | Slightly more socket code than using one library | Keep shared fan-out layer; use Redis Pub/Sub (already wired in G1) |
| **Three Redis clients** (`publisher`, `subscriber`, `ioSubscriber`) | Separates JSON string channel `krikbuzz:events` from `@socket.io/redis-adapter` binary buffer subscriptions | 3 TCP connections per Node instance | Lightweight for Redis; keep `REDIS_URL` optional for local dev |
| **Direct REST `fetch` for Gemini** (`gemini-3.5-flash-lite`) | Zero extra SDK dependencies, transparent HTTP errors, easy to explain in interviews | Manual timeout/JSON parsing | Queue heavy commentary bursts via BullMQ |
| **In-memory `Map` for chat rate limiting** (5 msgs / 10s) | Simple and beginner-friendly for single-instance deployment | Per-process state resets on restart and doesn't share across nodes | Move sliding window counter to Redis (`INCR` + `EXPIRE` / Lua script) |
| **Embedded simulator in Node process** with MongoDB lease | Zero extra worker service needed for hackathon/demo hosting | Shares event loop with API/WS traffic | Move simulator to a dedicated worker process with leader election |
| **`cycle` + `inningsStartSeq` on `Match`** | Allows `demo` to loop forever without dropping old balls or breaking unique indexes | Slightly wider compound indexes | Archive old cycles to cold storage when ball history grows large |

---

## 9. Scaling to 100,000 Concurrent Fans

1. **Horizontal WebSocket Fan-Out (G1 Ready):** Run multiple stateless Node.js instances behind a WebSocket-capable load balancer with Redis Pub/Sub (`REDIS_URL`) and `@socket.io/redis-adapter`.
2. **Distributed Rate Limiting:** Move chat rate limits from in-memory `Map` to Redis so `5 msgs / 10s` holds accurately across all instances.
3. **Reconnect Storm Protection:** Use MongoDB replica set read secondaries for `/balls?since=` spikes and cache recent ball windows + leaderboards in Redis with short TTLs.
4. **Dedicated Simulator Worker:** Run `ballSimulator.js` in a single separate worker service rather than inside every web instance.
5. **Async AI Queue & Quotas:** Offload commentary, summaries, and moderation spikes to a rate-limited queue (e.g., BullMQ) with retries and circuit breaking to fallbacks.
6. **Health Checks & OS Tuning:** Use `GET /api/health` (checking `database` and `redis`), raise OS file descriptor limits (`ulimit -n`), and rely on `gracefulShutdown()` for zero-downtime rolling deploys.
