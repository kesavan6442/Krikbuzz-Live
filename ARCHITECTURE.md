# Krikbuzz Live — Architecture

## 1. High-Level Architecture

```text
+-----------------------------------+
|  React + Vite + Bootstrap 5 UI    |
|  (Home, MatchDetails, Auth, Dash) |
+-------+-------------------+-------+
        | REST (Axios + JWT)| Socket.IO (/socket.io/)
        v                   v
+-----------------------------------+       +-------------------------+
|   Node.js HTTP Server (Port 5000) |<----->| Native WS Clients (/ws) |
|   Express API + ws + Socket.IO    |       | ?matchId=demo&since=10  |
+----+-------------+-----------+----+       +-------------------------+
     |             |           |
     v             v           v
+----------+ +-----------+ +--------------+
| MongoDB  | | Simulator | |  AI Service  |
| Mongoose | | (3s loop) | |  Gemini API  |
+----------+ +-----------+ |  + Fallback  |
                           +--------------+
```

## 2. Database Models & Indexes

- **User:** `name`, `email` (unique, lowercase), `password` (`select: false`, bcrypt hashed), `role` (`fan` | `admin`), `createdAt`.
- **Match:** `matchId` (unique string, e.g. `demo`), teams, `status`, `venue`, `totalOvers`, `innings`, `battingTeam`, `bowlingTeam`, `runs`, `wickets`, `legalBalls`, `runRate`, `nextSeq` (atomic counter), `latestBall`, `simulatorLockUntil`.
- **Ball:** `matchId`, `seq`, `innings`, `over`, `ball`, `batsman`, `bowler`, `runs`, `extras`, `extraType`, `isWicket`, `wicketType`, `commentary`, `createdAt`.
  - Unique index: `{ matchId: 1, seq: 1 }` — guarantees zero duplicate sequence numbers.
  - Index: `{ matchId: 1, innings: 1, over: 1 }` — speeds up prediction scoring and over summaries.
- **Prediction:** `userId`, `matchId`, `innings`, `over`, `bucket` (`0-5` | `6-10` | `11+`), `actualRuns`, `points`, `status` (`pending` | `scored`).
  - Unique index: `{ userId: 1, matchId: 1, innings: 1, over: 1 }` — prevents duplicate predictions even under simultaneous HTTP requests.
  - Index: `{ matchId: 1, innings: 1, over: 1, status: 1 }` — speeds up over-end scoring.
- **Chat:** `userId`, `matchId`, `username`, `text`, `createdAt`.
  - Index: `{ matchId: 1, createdAt: -1 }` — speeds up loading recent messages.

## 3. Dual Real-Time WebSocket Architecture (Single & Multi-Instance G1)

Both Socket.IO and native WebSocket share the exact same Node.js `http.Server` port:
- `new WebSocketServer({ noServer: true })` handles HTTP `upgrade` requests **only** when `url.pathname === "/ws"`.
- Socket.IO automatically handles `/socket.io/` upgrades without interfering with `/ws`.

When `REDIS_URL` is configured, `backend/services/redisPubSub.js` opens three dedicated Redis connections:
1. **`publisher`**: publishes native `/ws` events to `krikbuzz:events` and serves Socket.IO adapter publishing.
2. **`subscriber`**: subscribes to `krikbuzz:events` (JSON strings) and invokes `deliverLocalNativeEvent()` on every backend instance.
3. **`ioSubscriber`**: dedicated to `@socket.io/redis-adapter` (which internally uses buffer-mode `pSubscribe`/`subscribe`).

To guarantee **zero duplicate delivery** when Redis is enabled:
- **Socket.IO (`match:<id>` and `lobby` rooms):** the originating instance emits via `io.to(...).emit(...)` **once**, and `@socket.io/redis-adapter` relays it to every other instance automatically.
- **Native WebSocket (`/ws`):** the originating instance publishes to `krikbuzz:events`, and each instance delivers only to its local `nativeClientsByMatch.get(matchId)` clients (preserving `replaying`, `liveBuffer`, and `lastSentSeq` deduplication).
- **Local dev without Redis:** when `REDIS_URL` is unset, `getRedisStatus()` reports `"disabled"` and both layers broadcast locally inside the single Node.js process.

On `SIGINT`/`SIGTERM`, `gracefulShutdown()` stops all match simulators, closes `/ws` and Socket.IO sockets, closes HTTP, quits all three Redis clients, and disconnects MongoDB.

## 4. Reconnection & Race-Condition-Free Replay

When a client connects with `/ws?matchId=demo&since=10`:

1. **Subscribe first:** Register the client with `replaying = true`, `lastSentSeq = 10`, and `liveBuffer = []` **before** querying MongoDB.
2. **Replay from DB:** Fetch `Ball.find({ matchId: "demo", seq: { $gt: 10 } }).sort({ seq: 1 })` and send every ball while updating `lastSentSeq`.
3. **Buffer live balls during replay:** If ball `15` arrives while DB replay is still sending `11..14`, it is pushed into `liveBuffer` instead of overtaking replay.
4. **Flush buffer:** Sort `liveBuffer` by `seq`, send only items with `seq > lastSentSeq`, clear the buffer, and set `replaying = false`.
5. **Stream live:** Every subsequent ball with `seq > lastSentSeq` is sent immediately.

Result: **Zero missed balls, zero duplicates, strictly ordered delivery.**

## 5. Safe Sequence Allocation & Restart Preservation

- On startup, `ensureDemoMatch()` compares `match.nextSeq` with the highest `Ball.seq` stored in MongoDB and raises `nextSeq` if needed so restarts never reuse old numbers.
- Each new delivery calls `Match.findOneAndUpdate({ matchId }, { $inc: { nextSeq: 1 } }, { new: true })`. MongoDB performs `$inc` atomically, so even concurrent server instances cannot allocate the same `seq`.
- The demo simulator uses a short `simulatorLockUntil` lease in MongoDB so two server processes do not double-tick the demo match.

## 6. Prediction Locking & Atomic Scoring

- **Locking:** Before saving a prediction, the backend rejects the request if `innings < match.innings`, if `match.legalBalls > (over - 1) * 6`, or if ANY ball (including a wide) already exists in MongoDB for that `(matchId, innings, over)`.
- **Duplicate Prevention:** Unique index on `{ userId, matchId, innings, over }` returns MongoDB error `11000` -> HTTP `409`.
- **Scoring:** When a legal ball finishes an over (or an innings ends), `scoreOverPredictions()` computes total runs (`runs + extras`) and transitions each prediction via `Prediction.findOneAndUpdate({ _id, status: "pending" }, { $set: { actualRuns, points, status: "scored" } })`. Simultaneous calls cannot double-award points.

## 7. AI Integration & Fallback Strategy

- **MongoDB is always the source of truth** for scores and statistics.
- **Ball Commentary:** Saved and broadcast immediately with factual fallback commentary; Gemini runs asynchronously in `setImmediate()` and pushes a `commentary` update if successful.
- **Chat Moderation:** Deterministic blocklist runs first, then Gemini classification (when configured). If Gemini is unreachable, the deterministic filter decides — abusive messages are never silently approved.
- **Ask the Match:** Backend computes batting, bowling, extras, and recent delivery facts from MongoDB and instructs Gemini to answer ONLY from that JSON.

## 8. Key Trade-offs

- **REST `fetch` for Gemini instead of heavy SDK:** Zero extra dependencies, transparent HTTP code, simple to explain in interviews.
- **Single-process in-memory chat rate limiter:** Simple and beginner-friendly for a single backend instance, traded against distributed accuracy across multiple nodes.
- **Native `ws` + Socket.IO together:** Satisfies the exact `/ws?matchId=...&since=...` evaluator contract while keeping Socket.IO on the React frontend as specified.

## 9. Scaling to 100,000 Concurrent Users

1. **Pub/Sub Fan-Out:** Replace in-process `nativeClientsByMatch` and Socket.IO local rooms with **Redis Pub/Sub** (and `@socket.io/redis-adapter`) so many stateless WebSocket server instances broadcast every ball in sync.
2. **Dedicated Simulator Worker:** Run the ball simulator as a single separate worker process with leader election rather than inside every web server instance.
3. **Distributed Rate Limiting:** Move chat rate limits from `Map` to **Redis** sliding windows (`INCR` + `EXPIRE` or Lua script).
4. **Database Read Scaling:** Add MongoDB replica set read secondaries for `/balls?since=` replay spikes and `/leaderboard` queries; cache recent match snapshots and leaderboard aggregates in Redis with short TTLs.
5. **Load Balancing & Horizontal Scaling:** Run multiple Node.js instances behind Nginx/Cloud Load Balancer with WebSocket upgrade support and health checks (`/api/health`).
6. **Async Queue for AI:** Offload AI commentary and moderation jobs to a queue (e.g., BullMQ) with retries and rate-limit protection against Gemini quotas.
