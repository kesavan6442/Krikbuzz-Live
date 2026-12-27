// End-to-end API + Native WebSocket (/ws) integration verification script.
// Tests the REAL running server against local MongoDB and cleans up test records afterward.
// Run from backend folder with: node tests/apiIntegration.js
require("dotenv").config();
const assert = require("node:assert/strict");
const mongoose = require("mongoose");
const WebSocket = require("ws");
const bcrypt = require("bcryptjs");

// Disable auto-tick during controlled integration test so sequence numbers stay deterministic
process.env.ENABLE_DEMO_SIMULATOR = "false";

const { server } = require("../server");
const connectDB = require("../config/db");
const { initSockets } = require("../sockets/socketHandler");
const { ensureDemoMatch } = require("../services/ballSimulator");
const User = require("../models/User");
const Match = require("../models/Match");
const Ball = require("../models/Ball");
const Prediction = require("../models/Prediction");
const Chat = require("../models/Chat");

const TEST_MATCH_ID = "itest-match";
const TEST_FAN_EMAIL = "itest-fan@example.com";
const TEST_ADMIN_EMAIL = "itest-admin@example.com";

async function cleanupTestData() {
  await Ball.deleteMany({ matchId: TEST_MATCH_ID });
  await Prediction.deleteMany({ matchId: TEST_MATCH_ID });
  await Chat.deleteMany({ matchId: TEST_MATCH_ID });
  await Match.deleteOne({ matchId: TEST_MATCH_ID });
  await User.deleteMany({ email: { $in: [TEST_FAN_EMAIL, TEST_ADMIN_EMAIL] } });
}

async function runTests() {
  const connected = await connectDB();
  assert.equal(connected, true, "MongoDB local must be running for integration tests");

  await cleanupTestData();
  await ensureDemoMatch();

  // Create a fresh controlled test match
  await Match.create({
    matchId: TEST_MATCH_ID,
    name: "Integration Test Match",
    teamA: "Alpha XI",
    teamB: "Beta XI",
    status: "live",
    venue: "Test Ground",
    totalOvers: 20,
    innings: 1,
    battingTeam: "Alpha XI",
    bowlingTeam: "Beta XI",
    runs: 0,
    wickets: 0,
    legalBalls: 0,
    runRate: 0,
    nextSeq: 0,
  });

  initSockets(server, process.env.FRONTEND_URL || "http://localhost:5173");

  await new Promise((resolve) => server.listen(0, resolve));
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;
  const wsBaseUrl = `ws://127.0.0.1:${port}`;

  async function req(path, options = {}) {
    const res = await fetch(`${baseUrl}${path}`, {
      ...options,
      headers: {
        "Content-Type": "application/json",
        ...(options.headers || {}),
      },
    });
    const body = await res.json().catch(() => ({}));
    return { status: res.status, body };
  }

  try {
    // 1. Health check
    const health = await req("/api/health");
    assert.equal(health.status, 200);
    assert.equal(health.body.status, "ok");
    assert.equal(health.body.database, "connected");
    console.log("PASS: GET /api/health");

    // 2. Auth signup (always creates fan)
    const signup = await req("/api/auth/signup", {
      method: "POST",
      body: JSON.stringify({
        name: "Test Fan",
        email: TEST_FAN_EMAIL,
        password: "password123",
        role: "admin", // Must be ignored!
      }),
    });
    assert.equal(signup.status, 201);
    assert.equal(signup.body.user.role, "fan");
    assert.ok(signup.body.token);
    assert.equal(signup.body.user.password, undefined);
    const fanToken = signup.body.token;
    console.log("PASS: POST /api/auth/signup (forced fan role, no password leak)");

    // 3. Duplicate signup rejected
    const dupSignup = await req("/api/auth/signup", {
      method: "POST",
      body: JSON.stringify({
        name: "Test Fan",
        email: TEST_FAN_EMAIL,
        password: "password123",
      }),
    });
    assert.equal(dupSignup.status, 409);
    console.log("PASS: Duplicate email rejected (409)");

    // 4. Invalid login rejected
    const badLogin = await req("/api/auth/login", {
      method: "POST",
      body: JSON.stringify({
        email: TEST_FAN_EMAIL,
        password: "wrongpassword",
      }),
    });
    assert.equal(badLogin.status, 401);
    console.log("PASS: Invalid password rejected (401)");

    // 5. Valid login succeeds
    const login = await req("/api/auth/login", {
      method: "POST",
      body: JSON.stringify({
        email: TEST_FAN_EMAIL,
        password: "password123",
      }),
    });
    assert.equal(login.status, 200);
    assert.ok(login.body.token);
    console.log("PASS: POST /api/auth/login");

    // 6. Unauthorized / non-admin simulation blocked
    const unauthSim = await req(`/api/matches/${TEST_MATCH_ID}/simulate`, { method: "POST" });
    assert.equal(unauthSim.status, 401);

    const fanSim = await req(`/api/matches/${TEST_MATCH_ID}/simulate`, {
      method: "POST",
      headers: { Authorization: `Bearer ${fanToken}` },
    });
    assert.equal(fanSim.status, 403);
    console.log("PASS: Admin simulate endpoint blocks unauth (401) and fan (403)");

    // Create admin securely via DB
    const adminHash = await bcrypt.hash("adminpass123", 10);
    await User.create({
      name: "Test Admin",
      email: TEST_ADMIN_EMAIL,
      password: adminHash,
      role: "admin",
    });
    const adminLogin = await req("/api/auth/login", {
      method: "POST",
      body: JSON.stringify({ email: TEST_ADMIN_EMAIL, password: "adminpass123" }),
    });
    assert.equal(adminLogin.status, 200);
    assert.equal(adminLogin.body.user.role, "admin");
    const adminToken = adminLogin.body.token;

    // 7. GET /api/matches
    const matchesRes = await req("/api/matches");
    assert.equal(matchesRes.status, 200);
    assert.ok(matchesRes.body.matches.some((m) => m.matchId === "demo"));
    assert.ok(matchesRes.body.matches.some((m) => m.matchId === TEST_MATCH_ID));
    console.log("PASS: GET /api/matches");

    // 8. Prediction submission before over starts, duplicate rejection
    const pred1 = await req(`/api/matches/${TEST_MATCH_ID}/predictions`, {
      method: "POST",
      headers: { Authorization: `Bearer ${fanToken}` },
      body: JSON.stringify({ innings: 1, over: 1, bucket: "6-10" }),
    });
    assert.equal(pred1.status, 201);

    const dupPred = await req(`/api/matches/${TEST_MATCH_ID}/predictions`, {
      method: "POST",
      headers: { Authorization: `Bearer ${fanToken}` },
      body: JSON.stringify({ innings: 1, over: 1, bucket: "0-5" }),
    });
    assert.equal(dupPred.status, 409);
    console.log("PASS: Prediction submission + duplicate rejection (409)");

    // 9. Admin simulates 1st ball -> seq 1, then late prediction for over 1 rejected
    const sim1 = await req(`/api/matches/${TEST_MATCH_ID}/simulate`, {
      method: "POST",
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    assert.equal(sim1.status, 201);
    assert.equal(sim1.body.ball.seq, 1);

    const latePred = await req(`/api/matches/${TEST_MATCH_ID}/predictions`, {
      method: "POST",
      headers: { Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({ innings: 1, over: 1, bucket: "6-10" }),
    });
    assert.equal(latePred.status, 400);
    console.log("PASS: Admin simulate + prediction locking after over starts (400)");

    // 10. Simulate more balls so we can test /ws replay + live updates
    for (let i = 0; i < 4; i++) {
      const sim = await req(`/api/matches/${TEST_MATCH_ID}/simulate`, {
        method: "POST",
        headers: { Authorization: `Bearer ${adminToken}` },
      });
      assert.equal(sim.status, 201);
    }

    const ballsAfter2 = await req(`/api/matches/${TEST_MATCH_ID}/balls?since=2`);
    assert.equal(ballsAfter2.status, 200);
    assert.deepEqual(
      ballsAfter2.body.balls.map((b) => b.seq),
      [3, 4, 5]
    );
    console.log("PASS: GET /api/matches/:id/balls?since=2 returns [3, 4, 5]");

    // 11. Native WebSocket (/ws?matchId=...&since=2) replays 3, 4, 5 AND streams live 6 without duplicates!
    const receivedSeqs = [];
    const ws = new WebSocket(`${wsBaseUrl}/ws?matchId=${TEST_MATCH_ID}&since=2`);

    await new Promise((resolve, reject) => {
      ws.on("open", resolve);
      ws.on("error", reject);
    });

    ws.on("message", (raw) => {
      const parsed = JSON.parse(raw.toString());
      if (parsed.type === "ball") {
        assert.equal(typeof parsed.seq, "number");
        assert.equal(typeof parsed.data.runs, "number");
        assert.equal(typeof parsed.data.isWicket, "boolean");
        receivedSeqs.push(parsed.seq);
      }
    });

    // Wait briefly for replay, then trigger ball 6 live
    await new Promise((r) => setTimeout(r, 250));
    const sim6 = await req(`/api/matches/${TEST_MATCH_ID}/simulate`, {
      method: "POST",
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    assert.equal(sim6.status, 201);
    assert.equal(sim6.body.ball.seq, 6);

    await new Promise((r) => setTimeout(r, 250));
    ws.close();
    assert.deepEqual(receivedSeqs, [3, 4, 5, 6]);
    console.log("PASS: Native WebSocket /ws replay + live transition [3, 4, 5, 6] (no gaps, no dupes)");

    // 12. Simulate until over 1 finishes so prediction scores, check leaderboard
    let safety = 0;
    while (safety < 10) {
      const mRes = await req(`/api/matches/${TEST_MATCH_ID}`);
      if (mRes.body.match.legalBalls >= 6) break;
      await req(`/api/matches/${TEST_MATCH_ID}/simulate`, {
        method: "POST",
        headers: { Authorization: `Bearer ${adminToken}` },
      });
      safety++;
    }

    const lbRes = await req(`/api/matches/${TEST_MATCH_ID}/leaderboard`);
    assert.equal(lbRes.status, 200);
    assert.equal(lbRes.body.leaderboard.length, 1);
    assert.equal(lbRes.body.leaderboard[0].scoredCount, 1);
    assert.ok([0, 3, 10].includes(lbRes.body.leaderboard[0].totalPoints));
    console.log(
      `PASS: Leaderboard scored prediction (${lbRes.body.leaderboard[0].totalPoints} pts)`
    );

    // 13. Ask the Match
    const askRes = await req(`/api/matches/${TEST_MATCH_ID}/ask`, {
      method: "POST",
      body: JSON.stringify({ question: "Who is the top scorer?" }),
    });
    assert.equal(askRes.status, 200);
    assert.ok(typeof askRes.body.answer === "string" && askRes.body.answer.length > 5);
    console.log(`PASS: POST /api/matches/:id/ask -> "${askRes.body.answer}"`);

    // 14. Fan Chat: abusive rejected (422) for admin user; rate limiter tested on fan user (5 allowed, 6th = 429)
    const wsChatReceived = [];
    const wsChat = new WebSocket(`${wsBaseUrl}/ws?matchId=${TEST_MATCH_ID}&since=999999`);
    await new Promise((resolve, reject) => {
      wsChat.on("open", resolve);
      wsChat.on("error", reject);
    });
    wsChat.on("message", (raw) => {
      const parsed = JSON.parse(raw.toString());
      if (parsed.type === "chat") {
        wsChatReceived.push(parsed.data);
      }
    });

    const badChat = await req(`/api/matches/${TEST_MATCH_ID}/chat`, {
      method: "POST",
      headers: { Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({ text: "You are an idiot" }),
    });
    assert.equal(badChat.status, 422);
    console.log("PASS: Chat moderation rejects abusive message (422)");

    for (let i = 1; i <= 5; i++) {
      const okChat = await req(`/api/matches/${TEST_MATCH_ID}/chat`, {
        method: "POST",
        headers: { Authorization: `Bearer ${fanToken}` },
        body: JSON.stringify({ text: `Great shot #${i}!` }),
      });
      assert.equal(okChat.status, 201);
    }

    const rateLimitedChat = await req(`/api/matches/${TEST_MATCH_ID}/chat`, {
      method: "POST",
      headers: { Authorization: `Bearer ${fanToken}` },
      body: JSON.stringify({ text: "Message 6 should be rate limited" }),
    });
    assert.equal(rateLimitedChat.status, 429);

    await new Promise((r) => setTimeout(r, 200));
    wsChat.close();
    assert.equal(wsChatReceived.length, 5);
    console.log("PASS: Chat rate limiter (5/10s -> 429) and live WS chat broadcast (5 msgs)");

    // 15. Simultaneous duplicate predictions -> exactly one 201 and one 409
    const [raceA, raceB] = await Promise.all([
      req(`/api/matches/${TEST_MATCH_ID}/predictions`, {
        method: "POST",
        headers: { Authorization: `Bearer ${fanToken}` },
        body: JSON.stringify({ innings: 1, over: 5, bucket: "0-5" }),
      }),
      req(`/api/matches/${TEST_MATCH_ID}/predictions`, {
        method: "POST",
        headers: { Authorization: `Bearer ${fanToken}` },
        body: JSON.stringify({ innings: 1, over: 5, bucket: "11+" }),
      }),
    ]);
    const statuses = [raceA.status, raceB.status].sort((a, b) => a - b);
    assert.deepEqual(statuses, [201, 409]);
    console.log("PASS: Simultaneous duplicate predictions protected (201 + 409)");

    // 16. Simultaneous over scoring never double-awards points
    const { scoreOverPredictions } = require("../controllers/predictionController");
    const [scoreA, scoreB] = await Promise.all([
      scoreOverPredictions(TEST_MATCH_ID, 1, 1),
      scoreOverPredictions(TEST_MATCH_ID, 1, 1),
    ]);
    assert.equal(scoreA.scoredCount + scoreB.scoredCount, 0); // already scored once earlier
    console.log("PASS: Duplicate over scoring prevented atomically");

    console.log("\nALL 16 INTEGRATION CHECKS PASSED!");
  } finally {
    await cleanupTestData();
    await new Promise((resolve) => server.close(resolve));
    await mongoose.disconnect();
  }
}

runTests().catch((err) => {
  console.error("INTEGRATION TEST FAILED:", err);
  process.exit(1);
});
