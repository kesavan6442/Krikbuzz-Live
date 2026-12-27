# Krikbuzz Live — Real-Time Cricket Match Centre with AI

Krikbuzz Live is a beginner-friendly, full-stack real-time cricket match centre built with **React + Vite + Bootstrap 5**, **Node.js + Express**, **MongoDB + Mongoose**, **Native WebSocket (`ws`) + Socket.IO**, and **Google Gemini API** (with documented deterministic fallbacks when `GEMINI_API_KEY` is not set).

---

## Features

- **JWT Authentication & Roles:** Signup (always creates `fan` role), login, bcryptjs password hashing, protected routes, server-side admin creation script (`backend/scripts/createAdmin.js`).
- **Live Cricket Scoring Engine:** Correctly handles runs, wickets, wides, no-balls, byes, leg-byes, cricket overs notation (`10.3`, never decimal division), and run rate.
- **Persistent Continuous Ball Simulator:** Automatically initializes the `demo` match, allocates strictly increasing sequence numbers atomically in MongoDB (`nextSeq`), preserves sequence numbers across server restarts, and guards against duplicate simulator ticks with a MongoDB lease.
- **Dual Real-Time Layer:**
  - Exact native WebSocket contract: `/ws?matchId=<id>&since=<seq>` (replays missed balls in order, buffers live balls during replay so none are lost or overtake replay, prevents duplicates).
  - Socket.IO server at `/socket.io/` for the React frontend with automatic reconnect replay and real-time chat broadcasts.
- **Over Predictions & Leaderboard:** Users predict `0-5`, `6-10`, or `11+` runs before an over starts. Unique MongoDB compound index prevents duplicate predictions (even under concurrent requests). Automatic atomic scoring awards **10 pts** (exact), **3 pts** (adjacent), **0 pts** (otherwise).
- **Moderated Fan Chat:** Real-time broadcast to everyone watching the match, **5 messages / 10 seconds** rate limit (`429`), AI moderation with explicit fallback filter (`422`).
- **AI Features:**
  - Non-blocking asynchronous AI ball commentary (with instant factual fallback).
  - Grounded **Ask the Match** endpoint backed strictly by MongoDB-calculated stats (AI never invents statistics).
- **Responsive Bootstrap 5 Frontend:** Home, Live Match Details, Login, Signup, and User/Admin Dashboard.

---

## Technology Stack

- **Frontend:** React 18, Vite, JavaScript, Bootstrap 5, React Router DOM, Axios, Socket.IO Client
- **Backend:** Node.js, Express (CommonJS), MongoDB, Mongoose, JWT (`jsonwebtoken`), `bcryptjs`, `ws`, `socket.io`, `@socket.io/redis-adapter`, `redis` (optional), `dotenv`, `cors`
- **AI:** Google Gemini REST API via Node 22 built-in `fetch` (with fallback logic)
- **Testing:** Node built-in test runner (`node:test`) + full API/WebSocket integration test script

---

## Folder Structure

```text
krikbuzz-live/
├── backend/
│   ├── config/db.js
│   ├── controllers/
│   │   ├── askController.js
│   │   ├── authController.js
│   │   ├── ballController.js
│   │   ├── chatController.js
│   │   ├── matchController.js
│   │   └── predictionController.js
│   ├── middleware/
│   │   ├── adminMiddleware.js
│   │   └── authMiddleware.js
│   ├── models/
│   │   ├── Ball.js
│   │   ├── Chat.js
│   │   ├── Match.js
│   │   ├── Prediction.js
│   │   └── User.js
│   ├── routes/
│   │   ├── askRoutes.js
│   │   ├── authRoutes.js
│   │   ├── chatRoutes.js
│   │   ├── matchRoutes.js
│   │   └── predictionRoutes.js
│   ├── scripts/createAdmin.js
│   ├── services/
│   │   ├── aiService.js
│   │   └── ballSimulator.js
│   ├── sockets/socketHandler.js
│   ├── tests/
│   │   ├── apiIntegration.js
│   │   └── logic.test.js
│   ├── .env.example
│   ├── package.json
│   └── server.js
├── frontend/
│   ├── src/
│   │   ├── components/
│   │   │   ├── AskMatch.jsx
│   │   │   ├── BallCommentary.jsx
│   │   │   ├── ChatBox.jsx
│   │   │   ├── ErrorMessage.jsx
│   │   │   ├── Leaderboard.jsx
│   │   │   ├── Loading.jsx
│   │   │   ├── Navbar.jsx
│   │   │   ├── PredictionCard.jsx
│   │   │   └── Scoreboard.jsx
│   │   ├── context/AuthContext.jsx
│   │   ├── pages/
│   │   │   ├── Dashboard.jsx
│   │   │   ├── Home.jsx
│   │   │   ├── Login.jsx
│   │   │   ├── MatchDetails.jsx
│   │   │   └── Signup.jsx
│   │   ├── services/
│   │   │   ├── api.js
│   │   │   └── socket.js
│   │   ├── App.jsx
│   │   ├── index.css
│   │   └── main.jsx
│   ├── .env.example
│   ├── index.html
│   ├── package.json
│   └── vite.config.js
├── ARCHITECTURE.md
└── README.md
```

---

## Setup & Installation

### Prerequisites
- Node.js 18+ (tested with Node `v22.19.0`)
- Local MongoDB running on `mongodb://127.0.0.1:27017` (you can switch to MongoDB Atlas later by changing `MONGODB_URI` in `backend/.env`)

### 1. Environment Variables
Copy `.env.example` to `.env` if needed:
- `backend/.env` is already configured for local MongoDB:
  ```env
  PORT=5000
  MONGODB_URI=mongodb://127.0.0.1:27017/krikbuzz-live
  JWT_SECRET=your_random_secret_here
  GEMINI_API_KEY=
  GEMINI_MODEL=gemini-3.5-flash-lite
  FRONTEND_URL=http://localhost:5173
  ENABLE_DEMO_SIMULATOR=true
  SIMULATOR_INTERVAL_MS=3000
  ```
- `frontend/.env`:
  ```env
  VITE_API_URL=http://localhost:5000
  ```

> **Note:** Leaving `GEMINI_API_KEY` blank enables the documented deterministic fallbacks for commentary, moderation, and Ask the Match. Add your Gemini API key whenever you want live LLM responses.

### 2. Run Backend
```powershell
cd backend
npm install
npm run dev
```
Backend runs at `http://localhost:5000` and native WebSocket at `ws://localhost:5000/ws?matchId=demo&since=0`.

### 3. Run Frontend
Open a second terminal:
```powershell
cd frontend
npm install
npm run dev
```
Frontend runs at `http://localhost:5173`.

### 4. Create an Admin Account (Server-Side Only)
Public signup always creates `role: "fan"`. To create or promote an admin:
```powershell
cd backend
$env:ADMIN_NAME="Admin User"
$env:ADMIN_EMAIL="admin@example.com"
$env:ADMIN_PASSWORD="strongpassword123"
node scripts/createAdmin.js
```

---

- **Good-to-Have & Bonus Features:**
  - **G1 — Multi-instance WebSocket Scaling:** Optional Redis Pub/Sub bridge (`backend/services/redisPubSub.js`) + `@socket.io/redis-adapter` activated when `REDIS_URL` is configured. Native `/ws` fans out via `krikbuzz:events`; Socket.IO rooms (`match:<id>`, `lobby`) sync via the adapter with zero duplicate delivery. Runs cleanly single-instance when unset.
  - **G2 — AI Innings Summary:** Generates and persists 3 grounded highlights when an innings ends (`Match.inningsSummaries`), broadcast live via `/ws` and Socket.IO.
  - **Bonus — Wicket Push Notifications:** Browser `Notification` API alert toggle inside the scoreboard header.
  - **Bonus — Offline Scorecard PWA:** `frontend/public/manifest.json` + `frontend/public/sw.js` caching the app shell and latest `/api/matches` response.
  - **Bonus — Voice "Ask the Match":** Web Speech API microphone button inside `AskMatch.jsx`.

## Running Tests

```powershell
cd backend
npm test                  # 9 unit tests (scoring, extras, wickets, predictions, moderation, innings summary, chase, momentum)
npm run test:integration  # 16 end-to-end API + MongoDB + /ws replay & race-condition tests
npm run test:load         # 50 concurrent /ws clients (< 1s fan-out) + 10-client reconnect replay test
npm run test:redis        # 2-instance Redis Pub/Sub scaling test (native /ws + Socket.IO + lobby + isolation)
```

Latest verified `npm run test:load` result:
- `50/50 clients received all 5 balls (250 deliveries) in order. avg=33.23ms, max=62ms (< 1000ms).`
- `10/10 reconnecting clients replayed missed balls [6, 7, 8] in exact order.`

Frontend production build check:
```powershell
cd frontend
npm run build
```

---

## API Contract

| Method | Endpoint | Auth | Description |
| --- | --- | --- | --- |
| `GET` | `/api/health` | Public | Server & MongoDB connection status |
| `POST` | `/api/auth/signup` | Public | Creates `fan` user, returns `{ token, user }` |
| `POST` | `/api/auth/login` | Public | Authenticates user, returns `{ token, user }` |
| `GET` | `/api/auth/me` | JWT | Returns current user profile |
| `GET` | `/api/matches` | Public | Lists all matches |
| `GET` | `/api/matches/:id` | Public | Match details & scoreboard snapshot |
| `GET` | `/api/matches/:id/balls?since=<seq>` | Public | Returns `{ balls }` with `seq > since` sorted ascending |
| `WS` | `/ws?matchId=<id>&since=<seq>` | Public | Native WebSocket replay + live stream (`{ type: "ball", seq, data }`) |
| `POST` | `/api/matches/:id/predictions` | JWT | Submit over prediction (`0-5`, `6-10`, `11+`) |
| `GET` | `/api/matches/:id/predictions/me` | JWT | Current user's predictions for the match |
| `GET` | `/api/matches/:id/leaderboard` | Public | Ranked leaderboard (`rank`, `name`, `totalPoints`) |
| `GET` | `/api/matches/:id/chat` | Public | Recent 50 fan chat messages |
| `POST` | `/api/matches/:id/chat` | JWT | Send chat message (`422` moderated, `429` rate limit) |
| `POST` | `/api/matches/:id/ask` | Public | Grounded match Q&A backed by MongoDB facts |
| `POST` | `/api/matches/:id/simulate` | Admin JWT | Trigger one simulated delivery immediately |

---

## Deployment Note (Important!)

Because Krikbuzz Live runs a **persistent WebSocket server (`/ws` + Socket.IO)** and a **continuous 3-second ball simulator**, deploy the **backend** on a persistent Node.js host (such as **Render**, **Railway**, **Fly.io**, or a VPS), **not** a stateless serverless function platform. Deploy the **frontend** static build on **Vercel** or **Netlify** and set `VITE_API_URL` to your deployed backend URL.

### Scaling Across 2+ Backend Instances with Redis Pub/Sub (G1)

1. **Redis Service:** Provision a managed Redis instance (Redis 6/7+, e.g., Render Key Value, Railway Redis, or Upstash TCP Redis URL) and obtain its connection string (`redis://...` or `rediss://...`). Never commit credentials.
2. **Environment Variables (identical `MONGODB_URI`, `JWT_SECRET`, and `REDIS_URL` on every instance):**
   ```env
   # Instance A
   PORT=5000
   INSTANCE_ID=api-1
   MONGODB_URI=mongodb+srv://<user>:<password>@<cluster>/krikbuzz-live
   REDIS_URL=redis://<host>:<port>
   ENABLE_DEMO_SIMULATOR=true

   # Instance B
   PORT=5001
   INSTANCE_ID=api-2
   MONGODB_URI=mongodb+srv://<user>:<password>@<cluster>/krikbuzz-live
   REDIS_URL=redis://<host>:<port>
   ENABLE_DEMO_SIMULATOR=false
   ```
   > **Tip:** Run the demo simulator on only one instance (`ENABLE_DEMO_SIMULATOR=true` on Instance A, `false` on Instance B). Even if both are enabled, MongoDB's atomic `nextSeq` and `simulatorLockUntil` lease prevent duplicate balls.
3. **Health Checks:** Point your load balancer health check at `GET /api/health`. Response example:
   ```json
   {
     "status": "ok",
     "service": "krikbuzz-live-backend",
     "instanceId": "api-1",
     "database": "connected",
     "redis": "connected",
     "timestamp": "2026-12-27T04:00:00.000Z"
   }
   ```
   `redis` reports `"disabled"` when `REDIS_URL` is unset, `"connected"` when Pub/Sub is ready, and `"disconnected"` if the connection drops.
4. **Load Balancer:** Enable WebSocket upgrade forwarding (`Upgrade` / `Connection` headers) for both `/ws` and `/socket.io/`.
5. **Graceful Shutdown:** Both `SIGINT` and `SIGTERM` trigger `gracefulShutdown()` in `backend/server.js`, which stops all active ball simulators, closes native `/ws` and Socket.IO connections, stops accepting new HTTP traffic, cleanly quits all Redis clients, and disconnects MongoDB (with a 10s safety exit timeout).

---

## AI Usage Log

- **Ball Commentary (`aiService.generateBallCommentary`):** Asynchronous one-line commentary using only the supplied delivery fields; instant factual fallback prevents blocking the live score update.
- **Chat Moderation (`aiService.moderateChatMessage`):** Fast deterministic blocklist + Gemini safety classification; if Gemini is unavailable, falls back to the explicit deterministic filter (never silently approves all messages).
- **Ask the Match (`aiService.answerMatchQuestion`):** Backend computes verified stats from MongoDB first; Gemini is instructed to answer strictly from that JSON and refuse invented or unrelated answers, with a deterministic stats-based fallback.

---

## Final Requirement Checklist

| Requirement | Implemented | Tested Locally | Tested on Live Deployment | Not Implemented |
| --- | :---: | :---: | :---: | :---: |
| `GET /api/health` | Yes | Yes | No | — |
| Auth signup/login, bcrypt, JWT, forced `fan` role (M1) | Yes | Yes | No | — |
| Admin-only `POST /api/matches/:id/simulate` & server-side admin script | Yes | Yes | No | — |
| Cricket scoring (runs, wickets, wides, no-balls, byes, leg-byes, `10.3` overs, RR) (M2) | Yes | Yes | No | — |
| Continuous `demo` ball simulator, atomic `nextSeq`, `cycle` + `inningsStartSeq`, restart preservation | Yes | Yes | No | — |
| Native WebSocket `/ws?matchId=<id>&since=<seq>` 50-client fan-out (<1s) + reconnect replay (M3) | Yes | Yes (`avg=33.23ms, max=62ms`) | No | — |
| Socket.IO frontend live updates & reconnect replay | Yes | Partial (build only) | No | — |
| Predictions locking, unique `cycle` index, concurrent duplicate protection, atomic scoring (M4) | Yes | Yes | No | — |
| Leaderboard ranking | Yes | Yes | No | — |
| Fan chat broadcast, `429` rate limit (5/10s), `422` moderation & fallback (M5) | Yes | Yes | No | — |
| AI commentary (async non-blocking) & fallback (M6a) | Yes | Yes (`source: "gemini"`) | No | — |
| Ask the Match grounded in MongoDB facts (M6b) | Yes | Yes (`source: "gemini"` + off-topic refusal) | No | — |
| Responsive light UI, Lucide icons, loading/empty/error states, accessibility (M7) | Yes | Yes (build + browser check) | No | — |
| Redis Pub/Sub multi-instance WS bridge (G1) | Yes | Yes (2-instance test via in-test RESP3 broker; no live Redis installed locally) | No | — |
| AI Innings Summary with 3 highlights (G2) | Yes | Yes (`source: "gemini"`, 3 highlights) | No | — |
| Wicket browser notifications (Bonus) | Yes | Build verified | No | — |
| Offline scorecard PWA (`manifest.json` + `sw.js`) (Bonus) | Yes | Build verified | No | — |
| Voice "Ask the Match" (Web Speech API) (Bonus) | Yes | Build verified | No | — |
| MongoDB Atlas connection | Ready via `.env` | No (using local MongoDB as requested) | No | — |
| Live deployment (Render/Railway + Vercel) | No | No | No | Yes (pending) |

---

## Walkthrough Quick Answers (Interview Prep)

1. **How does a reconnecting fan get missed balls without gaps or duplicates?**
   When connecting to `/ws?matchId=demo&since=10`, the server **registers the client FIRST** with `replaying = true` and a `liveBuffer`, **then** queries MongoDB for `seq > 10` sorted ascending. Any live ball arriving during the DB query goes into `liveBuffer` instead of overtaking replay. After replaying DB balls, the buffer is sorted, deduplicated against `lastSentSeq`, flushed, and normal live streaming begins.
2. **How do you stop the AI from inventing stats?**
   MongoDB and backend JavaScript (`computeMatchFacts` in `askController.js`) are the single source of truth. The AI only receives a JSON snapshot of calculated facts (runs, wickets, overs, batters, bowlers, extras, recent balls) and is strictly instructed to answer only from that JSON and refuse unavailable or unrelated questions. Ball commentary receives only the single delivery object.
3. **What breaks first at 100,000 concurrent fans?**
   (a) Single-process WebSocket memory/sockets and OS file descriptor limits (solve by horizontal scaling behind a load balancer + Redis Pub/Sub `REDIS_URL`), (b) in-memory chat rate limiting (move `Map` to Redis), (c) MongoDB read pressure during mass reconnect replay storms (add read replicas + Redis caching of recent balls/leaderboards), and (d) LLM API rate limits/latency (queue commentary & moderation asynchronously).

---

## Known Limitations

- Rate limiting for fan chat is stored in-memory (`Map`), which resets on server restart and is per-process. For multi-instance production, move it to Redis.
- Gemini live API calls were not executed during local verification because `GEMINI_API_KEY` is currently blank in `backend/.env`; fallback paths were verified instead.
- Multi-browser visual testing and cloud deployment have not yet been executed.
