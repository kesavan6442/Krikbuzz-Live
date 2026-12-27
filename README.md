# Krikbuzz Live — Real-Time Cricket Match Centre with AI

Krikbuzz Live is a beginner-friendly, full-stack real-time cricket match centre built with **React + Vite + Bootstrap 5**, **Node.js + Express**, **MongoDB + Mongoose**, **Native WebSocket (`ws`) + Socket.IO**, optional **Redis Pub/Sub**, and **Google Gemini API** (with documented deterministic fallbacks when `GEMINI_API_KEY` is unavailable).

- **Live Frontend:** https://krikbuzz-live-alpha-mauve.vercel.app
- **Repository:** https://github.com/kesavan6442/Krikbuzz-Live

---

## Features

- **Multi-Match Support:** Live, upcoming, and completed matches with independent scores, ball histories, predictions, leaderboards, chats, AI context, and per-match WebSocket rooms (`match:<id>` + `lobby`).
- **JWT Authentication & Role-Based Access (`fan` / `admin`):** Public signup always creates a `fan` account with `bcryptjs` hashing. Admin routes (`/api/admin/*` and `POST /api/matches/:id/simulate`) are enforced server-side.
- **Admin Console (`/admin`):** Overview stats, create/edit matches, update match status, start/stop individual match simulators, trigger single deliveries, view users and manage roles, and moderate/delete chat messages in real time (`chatDeleted`).
- **Live Cricket Scoring Engine:** Accurate runs, wickets, wides, no-balls, byes, leg-byes, cricket overs notation (`10.3`, never decimal division), CRR, target, runs required, balls remaining, and RRR during chases.
- **Persistent Continuous Ball Simulator:** Automatically initializes the `demo` match, allocates strictly increasing `seq` atomically in MongoDB (`nextSeq`), preserves sequence numbers across restarts, and guards against duplicate simulator ticks with a MongoDB lease (`simulatorLockUntil`).
- **Dual Real-Time Layer & Redis Scaling (G1):**
  - Exact native WebSocket contract: `/ws?matchId=<id>&since=<seq>` (replays missed balls in order, buffers live balls during replay so none are lost or overtake replay, prevents duplicates).
  - Socket.IO server at `/socket.io/` for the React frontend with automatic reconnect replay and real-time chat broadcasts.
  - Optional Redis Pub/Sub bridge + `@socket.io/redis-adapter` for scaling across 2+ backend instances when `REDIS_URL` is set.
- **Over Predictions & Leaderboard:** Predict `0-5`, `6-10`, or `11+` runs before an over starts. Unique compound index (`{ userId, matchId, cycle, innings, over }`) prevents duplicates even under concurrent requests. Atomic scoring awards **10 pts** (exact), **3 pts** (adjacent), **0 pts** (otherwise).
- **Moderated Fan Chat:** Real-time broadcast, **5 messages / 10 seconds** rate limit (`429`), AI moderation with explicit deterministic fallback (`422`).
- **AI Suite (Gemini `gemini-3.5-flash-lite` + Fallbacks):** Async ball commentary, grounded **Ask the Match** (floating AI chat button with voice input), automatic **AI Innings Summary** (G2 — 3 grounded highlights), prediction hints, live match pulse, chat recap, and personal dashboard coach tips.
- **Responsive Mobile-First UI:** White-and-royal-blue Bootstrap 5 theme, Lucide icons, bottom wave footer, mobile bottom navigation bar, wicket browser notifications, and offline scorecard PWA (`manifest.json` + `sw.js`).

---

## Technology Stack

- **Frontend:** React 18, Vite, JavaScript, Bootstrap 5, React Router DOM, Axios, Socket.IO Client, `lucide-react`
- **Backend:** Node.js (CommonJS), Express, MongoDB, Mongoose, `jsonwebtoken`, `bcryptjs`, `ws`, `socket.io`, `@socket.io/redis-adapter`, `redis` (optional), `dotenv`, `cors`
- **AI:** Google Gemini REST API (`gemini-3.5-flash-lite`) via Node 22 built-in `fetch`, with deterministic fallbacks
- **Testing:** Node built-in test runner (`node:test`) + API/WebSocket/RBAC/multi-match/load/Redis integration tests

---

## Setup

### Prerequisites
- **Node.js 18+** (tested with Node `v22.19.0`)
- **MongoDB** (local `mongodb://127.0.0.1:27017` or MongoDB Atlas)
- **Optional:** Redis 6/7+ (only needed for multi-instance G1 scaling)
- **Optional:** Google Gemini API key (leave blank to use deterministic fallbacks)

### 1. Clone & Install Dependencies
```powershell
git clone https://github.com/kesavan6442/Krikbuzz-Live.git
cd Krikbuzz-Live

cd backend
npm install

cd ../frontend
npm install
```

### 2. Configure Environment Files
Copy the example templates and fill in your values (never commit `.env` files):

```powershell
cd c:\Users\kesav\OneDrive\Desktop\krikbuzz-live
Copy-Item backend\.env.example backend\.env
Copy-Item frontend\.env.example frontend\.env
```

See [Environment Variables (`.env.example`)](#environment-variables-envexample) below for every key.

### 3. Run Backend & Frontend
Terminal 1 (backend):
```powershell
cd backend
npm run dev
```
- API: `http://localhost:5000`
- Health check: `http://localhost:5000/api/health`
- Native WebSocket: `ws://localhost:5000/ws?matchId=demo&since=0`

Terminal 2 (frontend):
```powershell
cd frontend
npm run dev
```
- Web app: `http://localhost:5173`

### 4. Seed Sample Matches (Optional)
The `demo` match is created automatically on startup. To also populate sample upcoming and completed matches (`ipl-classic-2026`, `odi-series-2026`, `legends-final-2026`):
```powershell
cd backend
node scripts/seedMatches.js
```

### 5. Run Tests & Production Build
```powershell
cd backend
npm test                  # 9 unit tests (scoring, extras, wickets, predictions, moderation, summary, chase, momentum)
npm run test:integration  # 16 end-to-end API + MongoDB + /ws replay & race-condition tests
node tests/adminTest.js   # 11 admin RBAC & moderation checks
node tests/multiMatchTest.js # Multi-match isolation checks
node tests/summaryTest.js # G2 innings summary persistence & duplicate guard checks
npm run test:load         # 50 concurrent /ws clients (< 1s fan-out) + 10-client reconnect replay
npm run test:redis        # 2-instance Redis Pub/Sub test (native /ws + Socket.IO + lobby + isolation)

cd ../frontend
npm run build
```

Latest verified test results (local):
- `npm test`: **9/9 passed**
- `npm run test:integration`: **16/16 passed**
- `node tests/adminTest.js`: **11/11 passed**
- `node tests/multiMatchTest.js`: **Passed**
- `node tests/summaryTest.js`: **Passed**
- `npm run test:load`: **50/50 clients**, `avg=48.02ms`, `max=145ms (< 1000ms)`, **10/10 reconnect replay**
- `npm run test:redis`: **Passed** (2 separate Node processes via in-test RESP3 Pub/Sub TCP broker; live Redis not installed on `127.0.0.1:6379`)
- `npm run build`: **Passed** (`0` errors)

---

## Environment Variables (`.env.example`)

### Backend (`backend/.env.example`)
```env
PORT=5000
MONGODB_URI=mongodb://127.0.0.1:27017/krikbuzz-live
JWT_SECRET=replace_with_a_long_random_secret
GEMINI_API_KEY=replace_with_your_gemini_api_key
GEMINI_MODEL=gemini-3.5-flash-lite
FRONTEND_URL=http://localhost:5173
ENABLE_DEMO_SIMULATOR=true
SIMULATOR_INTERVAL_MS=3000
# Optional: set REDIS_URL to scale WebSocket fan-out across 2+ backend instances (G1)
REDIS_URL=
# Optional: label this backend process in /api/health and logs (auto-generated if empty)
INSTANCE_ID=
```

| Variable | Required | Description |
| --- | :---: | --- |
| `PORT` | No | HTTP + WebSocket port (defaults to `5000`) |
| `MONGODB_URI` | Yes | Local MongoDB or MongoDB Atlas connection string |
| `JWT_SECRET` | Yes | Long random string used to sign/verify JWT tokens |
| `GEMINI_API_KEY` | No | Google Gemini API key (blank uses deterministic fallbacks) |
| `GEMINI_MODEL` | No | Defaults to `gemini-3.5-flash-lite` |
| `FRONTEND_URL` | No | Allowed CORS origin (defaults to `http://localhost:5173`) |
| `ENABLE_DEMO_SIMULATOR` | No | `true` to auto-run the `demo` simulator on startup |
| `SIMULATOR_INTERVAL_MS` | No | Delivery interval in ms (defaults to `3000`) |
| `REDIS_URL` | No | Enables G1 Redis Pub/Sub + `@socket.io/redis-adapter` |
| `INSTANCE_ID` | No | Optional instance label shown in `GET /api/health` |

### Frontend (`frontend/.env.example`)
```env
VITE_API_URL=http://localhost:5000
```

> **Security:** Never put `GEMINI_API_KEY`, `JWT_SECRET`, or `MONGODB_URI` in `frontend/.env` or commit any `.env` file to Git.

---

## Test Logins

For security, **no default passwords or credentials are hardcoded** in the codebase or committed to Git. Create local or Atlas test accounts using the two methods below:

### 1. Fan Account (Standard Signup)
Open `/signup` (local: `http://localhost:5173/signup`, live: `https://krikbuzz-live-alpha-mauve.vercel.app/signup`) and register any test email, or call the API directly:
```http
POST /api/auth/signup
Content-Type: application/json

{
  "name": "Demo Fan",
  "email": "fan@example.com",
  "password": "fanpassword123"
}
```
Public signup **always** assigns `role: "fan"`. Even if `"role": "admin"` is sent in the request body, the backend ignores it.

### 2. Admin Account (Server-Side Script Only)
Run `backend/scripts/createAdmin.js` to create a new admin account **or** promote an existing user (works for both local MongoDB and MongoDB Atlas):
```powershell
cd backend
# Uncomment the next line when targeting MongoDB Atlas instead of backend/.env:
# $env:MONGODB_URI="mongodb+srv://<username>:<password>@<cluster>/krikbuzz-live?retryWrites=true&w=majority"
$env:ADMIN_NAME="Krikbuzz Admin"
$env:ADMIN_EMAIL="admin@example.com"
$env:ADMIN_PASSWORD="StrongAdminPassword123"
node scripts/createAdmin.js
```
Then log out and sign in again at `/login` so your JWT token includes `role: "admin"`.
- **Desktop:** click **Admin** in the top navbar (`/admin`).
- **Mobile:** tap your profile avatar (top right) → **Admin Console**.

> **Alternative (Atlas UI):** Sign up normally as a fan first (so the password is bcrypt-hashed), then in Atlas → **Browse Collections → `users`**, edit your document and change `"role": "fan"` to `"role": "admin"`, then log out and back in. Never store a plain-text password directly in MongoDB.

---

## Feature Status

| Requirement / Feature | Implemented | Tested Locally | Tested Live | Notes |
| --- | :---: | :---: | :---: | --- |
| `GET /api/health` (`status`, `instanceId`, `database`, `redis`) | Yes | Yes | Partial | Keeps exact `{ "status": "ok" }` contract |
| **M1** Auth signup/login, bcrypt, JWT, forced `fan` role | Yes | Yes | Yes | Verified on `/signup`, `/login`, `/dashboard` |
| **Admin RBAC** (`/admin` console, match CRUD, simulators, users, chat mod) | Yes | Yes (11/11) | Yes | Verified live on Vercel `/admin` with Atlas |
| **M2** Cricket scoring (`10.3` overs, extras, wickets, CRR, chase target/RRR) | Yes | Yes (9/9 unit) | Yes | Verified in scoreboard & scorecard tab |
| Continuous `demo` ball simulator, atomic `nextSeq`, `cycle` & `inningsStartSeq` | Yes | Yes | Yes | Sequence persists across restarts |
| Multi-match support (live/upcoming/completed filters, isolated rooms) | Yes | Yes | Pending seed | Use `scripts/seedMatches.js` or `/admin` |
| **M3** Native WebSocket `/ws?matchId=<id>&since=<seq>` + replay | Yes | Yes (`50/50`, `max=145ms`) | Not yet benchmarked | Subscribe-and-buffer prevents gaps/dupes |
| Socket.IO live updates & reconnect replay | Yes | Yes | Yes | `match:<id>` and `lobby` rooms |
| **M4** Over predictions, locking, unique index, atomic 10/3/0 scoring | Yes | Yes | Yes | Concurrent duplicates return `409` |
| Live leaderboard ranking | Yes | Yes | Yes | Ranked per match |
| **M5** Fan chat, `429` rate limit (5/10s), `422` moderation & fallback | Yes | Yes | Not tested | Real-time broadcast + admin `chatDeleted` |
| **M6a** Async AI ball commentary + fallback | Yes | Yes (`gemini-3.5-flash-lite`) | Yes | Never blocks live score updates |
| **M6b** Grounded "Ask the Match" + floating AI chat | Yes | Yes (`gemini-3.5-flash-lite`) | Yes | Refuses unsupported/off-topic questions |
| **M7** Responsive UI, Lucide icons, bottom nav, loading/empty/error states | Yes | Yes | Yes | Light white-and-royal-blue theme |
| **G1** Redis Pub/Sub + `@socket.io/redis-adapter` scaling | Yes | Yes (RESP3 test broker) | Pending Redis | Live Redis server not installed locally |
| **G2** Automatic AI Innings Summary (3 grounded highlights) | Yes | Yes (`gemini-3.5-flash-lite`) | Not yet triggered | Unique `(matchId, cycle, innings)` index |
| **Bonus** Wicket browser push notifications | Yes | Build verified | Not tested | Toggle button in scoreboard header |
| **Bonus** Offline scorecard PWA (`manifest.json` + `sw.js`) | Yes | Build verified | Not tested | Network-first HTML, v2 cache |
| **Bonus** Voice "Ask the Match" (Web Speech API) | Yes | Build verified | Not tested | Microphone button in floating AI chat |
| MongoDB Atlas + Live Deployment (Vercel + persistent backend) | Yes | N/A | Yes | Frontend live on Vercel |

---

## AI Usage Log

All AI calls live in [`backend/services/aiService.js`](backend/services/aiService.js) and use **Google Gemini (`gemini-3.5-flash-lite`)** over the REST API. **MongoDB and backend JavaScript are always the single source of truth** — Gemini never invents scores, player names, or statistics, and every function has a safe deterministic fallback if `GEMINI_API_KEY` is missing or unreachable.

| Feature | Function | Grounding / Prompt Rules | Fallback Behavior |
| --- | --- | --- | --- |
| **Ball Commentary** (M6a) | `generateBallCommentary` | Runs asynchronously in `setImmediate()` using only the single delivery object; never delays live scores; called once per ball | Instant factual line (`buildFallbackCommentary`) |
| **Chat Moderation** (M5) | `moderateChatMessage` | Fast deterministic blocklist first, then Gemini safety classification | Explicit deterministic blocklist (`runFallbackModeration`) — never silently approves everything |
| **Ask the Match** (M6b) | `answerMatchQuestion` | Backend computes `computeMatchFacts()` from MongoDB first; Gemini must answer strictly from that JSON and refuse missing/unrelated facts | Deterministic stats-based reply from real MongoDB facts |
| **Innings Summary** (G2) | `generateInningsSummary` | Triggered automatically once per `(matchId, cycle, innings)` via unique MongoDB index; outputs exactly 3 short highlights (batting, bowling, key moment) | 3 factual highlights (`buildFallbackInningsHighlights`) |
| **Prediction Hint** | `generatePredictionHint` | Uses recent over totals and run rate to suggest a bucket (`0-5`, `6-10`, `11+`) | Rule-based hint from actual recent run rate |
| **Match Pulse** | `generateMatchPulse` | Uses score, CRR, chase target, RRR, and estimated momentum (`computeMomentum`) | Grounded one-line tactical summary |
| **Chat Recap** | `generateChatRecap` | Summarizes the mood of the last 20 chat messages without quoting abuse | Message count summary |
| **Personal Coach Tip** | `generateCoachTip` | Uses only the signed-in user's real scored predictions and current match facts | Factual stats-based tip |

---

## Folder Structure

```text
krikbuzz-live/
├── backend/
│   ├── config/db.js
│   ├── controllers/
│   │   ├── adminController.js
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
│   │   ├── InningsSummary.js
│   │   ├── Match.js
│   │   ├── Prediction.js
│   │   └── User.js
│   ├── routes/
│   │   ├── adminRoutes.js
│   │   ├── askRoutes.js
│   │   ├── authRoutes.js
│   │   ├── chatRoutes.js
│   │   ├── matchRoutes.js
│   │   └── predictionRoutes.js
│   ├── scripts/
│   │   ├── createAdmin.js
│   │   └── seedMatches.js
│   ├── services/
│   │   ├── aiService.js
│   │   ├── ballSimulator.js
│   │   └── redisPubSub.js
│   ├── sockets/socketHandler.js
│   ├── tests/
│   │   ├── adminTest.js
│   │   ├── apiIntegration.js
│   │   ├── logic.test.js
│   │   ├── multiMatchTest.js
│   │   ├── redisPubSubTest.js
│   │   ├── summaryTest.js
│   │   └── wsLoadTest.js
│   ├── .env.example
│   ├── package.json
│   └── server.js
├── frontend/
│   ├── public/
│   │   ├── auth-stadium.jpg
│   │   ├── hero-stadium-light.jpg
│   │   ├── hero-stadium.jpg
│   │   ├── krikbuzz-logo.jpg
│   │   ├── manifest.json
│   │   └── sw.js
│   ├── src/
│   │   ├── components/
│   │   │   ├── AdminRoute.jsx
│   │   │   ├── AskMatch.jsx
│   │   │   ├── BallCommentary.jsx
│   │   │   ├── BottomWave.jsx
│   │   │   ├── ChatBox.jsx
│   │   │   ├── ErrorMessage.jsx
│   │   │   ├── FloatingAiChat.jsx
│   │   │   ├── Leaderboard.jsx
│   │   │   ├── Loading.jsx
│   │   │   ├── MobileBottomNav.jsx
│   │   │   ├── Navbar.jsx
│   │   │   ├── PredictionCard.jsx
│   │   │   ├── Scoreboard.jsx
│   │   │   └── ScorecardTab.jsx
│   │   ├── context/AuthContext.jsx
│   │   ├── pages/
│   │   │   ├── AdminDashboard.jsx
│   │   │   ├── Dashboard.jsx
│   │   │   ├── Home.jsx
│   │   │   ├── LeaderboardPage.jsx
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

## API Contract

| Method | Endpoint | Auth | Description |
| --- | --- | --- | --- |
| `GET` | `/api/health` | Public | Returns `{ status: "ok", instanceId, database, redis, timestamp }` |
| `POST` | `/api/auth/signup` | Public | Creates `fan` user, returns `{ token, user }` |
| `POST` | `/api/auth/login` | Public | Authenticates user, returns `{ token, user }` |
| `GET` | `/api/auth/me` | JWT | Returns current user profile |
| `GET` | `/api/matches` | Public | Lists all matches |
| `GET` | `/api/matches/:id` | Public | Match details & scoreboard snapshot |
| `GET` | `/api/matches/:id/balls?since=<seq>` | Public | Returns `{ balls }` with `seq > since` sorted ascending |
| `GET` | `/api/matches/:id/summaries` | Public | Returns persisted G2 innings summaries |
| `GET` | `/api/matches/:id/scorecard` | Public | Computed batting/bowling tables & over run totals |
| `WS` | `/ws?matchId=<id>&since=<seq>` | Public | Native WebSocket replay + live stream (`{ type: "ball", seq, data }`) |
| `POST` | `/api/matches/:id/predictions` | JWT | Submit over prediction (`0-5`, `6-10`, `11+`) |
| `GET` | `/api/matches/:id/predictions/me` | JWT | Current user's predictions for the match |
| `GET` | `/api/matches/:id/leaderboard` | Public | Ranked leaderboard (`rank`, `name`, `totalPoints`) |
| `GET` | `/api/matches/:id/chat` | Public | Recent 50 fan chat messages |
| `POST` | `/api/matches/:id/chat` | JWT | Send chat message (`422` moderated, `429` rate limit) |
| `GET` | `/api/matches/:id/chat/ai-recap` | Public | AI mood recap of recent chat messages |
| `POST` | `/api/matches/:id/ask` | Public | Grounded match Q&A backed by MongoDB facts |
| `GET` | `/api/matches/:id/ai-prediction-hint` | Public | AI over-prediction hint from recent run rates |
| `GET` | `/api/matches/:id/ai-pulse` | Public | AI tactical read + estimated momentum |
| `GET` | `/api/matches/:id/ai-coach` | JWT | Personalized dashboard tip from user + match stats |
| `POST` | `/api/matches/:id/simulate` | Admin JWT | Trigger one simulated delivery immediately |
| `GET` | `/api/admin/overview` | Admin JWT | Counts of users, admins, matches, chats, active simulators |
| `GET` | `/api/admin/matches` | Admin JWT | List matches for management |
| `POST` | `/api/admin/matches` | Admin JWT | Create a new match |
| `PATCH` | `/api/admin/matches/:id` | Admin JWT | Update match details or status |
| `POST` | `/api/admin/matches/:id/simulator/start` | Admin JWT | Start match simulator |
| `POST` | `/api/admin/matches/:id/simulator/stop` | Admin JWT | Stop match simulator |
| `GET` | `/api/admin/users` | Admin JWT | List users (passwords excluded) |
| `PATCH` | `/api/admin/users/:id/role` | Admin JWT | Promote/demote user (`fan` / `admin`) |
| `GET` | `/api/admin/chat` | Admin JWT | List recent chat messages for moderation |
| `DELETE` | `/api/admin/chat/:id` | Admin JWT | Delete chat message & broadcast `chatDeleted` |

---

## Deployment & Multi-Instance Scaling (G1)

Deploy the **backend** on a persistent Node.js host (**Render**, **Railway**, **Fly.io**, or VPS) — not serverless functions — because it keeps persistent WebSockets and a continuous 3-second simulator. Deploy the **frontend** static build on **Vercel** or **Netlify** with `VITE_API_URL` pointing to your backend URL.

### Scaling Across 2+ Backend Instances with Redis Pub/Sub
1. Provision a managed Redis 6/7+ service and set the same `MONGODB_URI`, `JWT_SECRET`, and `REDIS_URL` on every instance.
2. Example configuration:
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
3. Configure your load balancer health check on `GET /api/health` (`redis` reports `"disabled"`, `"connected"`, or `"disconnected"`) and enable WebSocket upgrade forwarding for `/ws` and `/socket.io/`.
4. `SIGINT` and `SIGTERM` trigger `gracefulShutdown()` in `backend/server.js`, stopping simulators, closing `/ws` and Socket.IO connections, closing HTTP, quitting all Redis clients, and disconnecting MongoDB cleanly (with a 10s safety timeout).

---

## Walkthrough Quick Answers (Interview Prep)

1. **How does a reconnecting fan get missed balls without gaps or duplicates?**
   On `/ws?matchId=demo&since=10`, the server **registers the client FIRST** with `replaying = true` and a `liveBuffer`, **then** queries MongoDB for `seq > 10` sorted ascending. Live balls arriving during the DB query are buffered instead of overtaking replay. After DB replay finishes, the buffer is sorted, deduplicated against `lastSentSeq`, flushed, and live streaming begins.
2. **How do you stop the AI from inventing stats?**
   MongoDB and backend JS (`computeMatchFacts` in `askController.js`) are the single source of truth. Gemini receives only calculated facts (runs, wickets, overs, batters, bowlers, extras, recent balls) and is instructed to answer strictly from that JSON or refuse unavailable/off-topic questions.
3. **What breaks first at 100,000 concurrent fans?**
   Single-process WebSocket memory/OS file descriptors (scale horizontally with Redis Pub/Sub `REDIS_URL`), per-process in-memory chat rate limiting (move `Map` to Redis), MongoDB read spikes during reconnect storms (add read replicas + Redis caching), and LLM API quotas/latency (move AI calls to a rate-limited queue).

---

## Known Limitations

- Fan chat rate limiting is currently stored in an in-memory `Map` (per-process, resets on restart). Move it to Redis for strict multi-instance enforcement.
- Local G1 Redis scaling tests ran against an in-test RESP3 Pub/Sub TCP broker because no live Redis server was installed on `127.0.0.1:6379`.
