// Simultaneous 3-match isolation test (demo + itest-match + mtest-third).
// Run from backend folder with: node tests/multiMatchTest.js
require("dotenv").config();
const assert = require("node:assert/strict");
const mongoose = require("mongoose");
const WebSocket = require("ws");

process.env.ENABLE_DEMO_SIMULATOR = "false";

const { server } = require("../server");
const connectDB = require("../config/db");
const { initSockets } = require("../sockets/socketHandler");
const {
  ensureDemoMatch,
  recordSimulatedBall,
  startMatchSimulator,
  stopMatchSimulator,
  getActiveSimulatorIds,
} = require("../services/ballSimulator");
const Match = require("../models/Match");
const Ball = require("../models/Ball");
const Prediction = require("../models/Prediction");
const Chat = require("../models/Chat");
const User = require("../models/User");

const MATCH_B = "itest-match";
const MATCH_C = "mtest-third";
const TEST_EMAIL = "mtest-fan@example.com";

async function cleanup() {
  stopMatchSimulator(MATCH_B);
  stopMatchSimulator(MATCH_C);
  await Ball.deleteMany({ matchId: { $in: [MATCH_B, MATCH_C] } });
  await Prediction.deleteMany({ matchId: { $in: [MATCH_B, MATCH_C] } });
  await Chat.deleteMany({ matchId: { $in: [MATCH_B, MATCH_C] } });
  await Match.deleteMany({ matchId: { $in: [MATCH_B, MATCH_C] } });
  await User.deleteOne({ email: TEST_EMAIL });
}

async function run() {
  const ok = await connectDB();
  assert.equal(ok, true, "MongoDB must be running");

  await cleanup();
  await ensureDemoMatch();

  // Create two isolated extra matches (one live, one completed)
  await Match.create([
    {
      matchId: MATCH_B,
      name: "Match B Test",
      teamA: "Blue XI",
      teamB: "Red XI",
      status: "live",
      venue: "Arena B",
      format: "T20",
      totalOvers: 20,
      innings: 1,
      battingTeam: "Blue XI",
      bowlingTeam: "Red XI",
      nextSeq: 0,
    },
    {
      matchId: MATCH_C,
      name: "Match C Completed",
      teamA: "Gold XI",
      teamB: "Silver XI",
      status: "completed",
      venue: "Arena C",
      format: "ODI",
      totalOvers: 50,
      innings: 2,
      battingTeam: "Silver XI",
      bowlingTeam: "Gold XI",
      firstInningsScore: 250,
      target: 251,
      runs: 252,
      wickets: 5,
      legalBalls: 290,
      result: "Silver XI won by 5 wickets",
      nextSeq: 0,
    },
  ]);

  initSockets(server, process.env.FRONTEND_URL || "http://localhost:5173");
  await new Promise((r) => server.listen(0, r));
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;
  const wsUrl = `ws://127.0.0.1:${port}`;

  try {
    // 1. Independent simulator guards
    const startedB1 = await startMatchSimulator(MATCH_B, 5000);
    const startedB2 = await startMatchSimulator(MATCH_B, 5000); // duplicate prevented!
    const startedC = await startMatchSimulator(MATCH_C, 5000); // completed refused!
    assert.equal(startedB1, true);
    assert.equal(startedB2, false);
    assert.equal(startedC, false);
    assert.deepEqual(getActiveSimulatorIds(), [MATCH_B]);
    stopMatchSimulator(MATCH_B);
    console.log("PASS: Per-match simulator prevents duplicates and skips completed matches");

    // 2. WebSocket room isolation between "demo" and MATCH_B
    const demoEvents = [];
    const matchBEvents = [];
    const wsDemo = new WebSocket(`${wsUrl}/ws?matchId=demo&since=999999`);
    const wsB = new WebSocket(`${wsUrl}/ws?matchId=${MATCH_B}&since=0`);

    await Promise.all([
      new Promise((res, rej) => { wsDemo.on("open", res); wsDemo.on("error", rej); }),
      new Promise((res, rej) => { wsB.on("open", res); wsB.on("error", rej); }),
    ]);

    wsDemo.on("message", (raw) => demoEvents.push(JSON.parse(raw.toString())));
    wsB.on("message", (raw) => matchBEvents.push(JSON.parse(raw.toString())));

    await new Promise((r) => setTimeout(r, 150));

    // Simulate 2 balls ONLY on MATCH_B
    await recordSimulatedBall(MATCH_B);
    await recordSimulatedBall(MATCH_B);
    await new Promise((r) => setTimeout(r, 200));

    wsDemo.close();
    wsB.close();

    assert.equal(demoEvents.filter((e) => e.type === "ball").length, 0);
    assert.deepEqual(
      matchBEvents.filter((e) => e.type === "ball").map((e) => e.seq),
      [1, 2]
    );
    console.log("PASS: WebSocket rooms are strictly isolated (demo received 0, MATCH_B received [1, 2])");

    // 3. Independent predictions & chat per match
    const signup = await fetch(`${baseUrl}/api/auth/signup`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: "Multi Fan", email: TEST_EMAIL, password: "password123" }),
    }).then((r) => r.json());
    const authHeader = {
      "Content-Type": "application/json",
      Authorization: `Bearer ${signup.token}`,
    };

    const pDemo = await fetch(`${baseUrl}/api/matches/demo/predictions`, {
      method: "POST",
      headers: authHeader,
      body: JSON.stringify({ innings: 1, over: 20, bucket: "6-10" }),
    });
    const pB = await fetch(`${baseUrl}/api/matches/${MATCH_B}/predictions`, {
      method: "POST",
      headers: authHeader,
      body: JSON.stringify({ innings: 1, over: 20, bucket: "11+" }),
    });
    assert.equal(pB.status, 201);
    assert.ok([201, 400, 409].includes(pDemo.status)); // demo may be in inn 2 or already in ov 20

    const cB = await fetch(`${baseUrl}/api/matches/${MATCH_B}/chat`, {
      method: "POST",
      headers: authHeader,
      body: JSON.stringify({ text: "Go Blue XI!" }),
    });
    assert.equal(cB.status, 201);

    const chatB = await fetch(`${baseUrl}/api/matches/${MATCH_B}/chat`).then((r) => r.json());
    const chatC = await fetch(`${baseUrl}/api/matches/${MATCH_C}/chat`).then((r) => r.json());
    assert.equal(chatB.messages.length, 1);
    assert.equal(chatC.messages.length, 0);
    console.log("PASS: Predictions and chats are strictly isolated per matchId");

    // 4. GET /api/matches returns all 3 matches with format & result for filtering
    const listRes = await fetch(`${baseUrl}/api/matches`).then((r) => r.json());
    const ids = listRes.matches.map((m) => m.matchId);
    assert.ok(ids.includes("demo") && ids.includes(MATCH_B) && ids.includes(MATCH_C));
    const foundC = listRes.matches.find((m) => m.matchId === MATCH_C);
    assert.equal(foundC.status, "completed");
    assert.equal(foundC.format, "ODI");
    assert.equal(foundC.result, "Silver XI won by 5 wickets");
    console.log("PASS: GET /api/matches exposes status, format, startTime, and result for filtering");

    // Clean up any demo prediction created by our temp user
    await Prediction.deleteMany({ userId: signup.user.id });

    console.log("\nALL MULTI-MATCH ISOLATION CHECKS PASSED!");
  } finally {
    await cleanup();
    await new Promise((r) => server.close(r));
    await mongoose.disconnect();
  }
}

run().catch((err) => {
  console.error("MULTI-MATCH TEST FAILED:", err);
  process.exit(1);
});
