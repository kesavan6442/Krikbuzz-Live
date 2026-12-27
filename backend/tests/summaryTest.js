// G2: AI Innings Summary verification suite.
// Run from backend folder with: node tests/summaryTest.js
require("dotenv").config();
const assert = require("node:assert/strict");
const mongoose = require("mongoose");

process.env.ENABLE_DEMO_SIMULATOR = "false";

const { server } = require("../server");
const connectDB = require("../config/db");
const { initSockets } = require("../sockets/socketHandler");
const { generateAndStoreInningsSummary } = require("../services/ballSimulator");
const { buildFallbackInningsHighlights } = require("../services/aiService");
const Match = require("../models/Match");
const Ball = require("../models/Ball");
const InningsSummary = require("../models/InningsSummary");

const MATCH_A = "g2-match-a";
const MATCH_B = "g2-match-b";

async function cleanup() {
  await InningsSummary.deleteMany({ matchId: { $in: [MATCH_A, MATCH_B] } });
  await Ball.deleteMany({ matchId: { $in: [MATCH_A, MATCH_B] } });
  await Match.deleteMany({ matchId: { $in: [MATCH_A, MATCH_B] } });
}

async function run() {
  const ok = await connectDB();
  assert.equal(ok, true, "MongoDB must be running");
  await cleanup();

  await Match.create([
    {
      matchId: MATCH_A,
      name: "G2 Match A",
      teamA: "Team Alpha",
      teamB: "Team Beta",
      status: "live",
      venue: "Arena A",
      totalOvers: 1,
      innings: 1,
      battingTeam: "Team Alpha",
      bowlingTeam: "Team Beta",
      runs: 18,
      wickets: 2,
      legalBalls: 6,
      runRate: 18,
      cycle: 1,
    },
    {
      matchId: MATCH_B,
      name: "G2 Match B",
      teamA: "Team Gamma",
      teamB: "Team Delta",
      status: "live",
      venue: "Arena B",
      totalOvers: 1,
      innings: 1,
      battingTeam: "Team Gamma",
      bowlingTeam: "Team Delta",
      runs: 0,
      wickets: 0,
      legalBalls: 6,
      runRate: 0,
      cycle: 1,
    },
  ]);

  await Ball.create([
    { matchId: MATCH_A, seq: 1, innings: 1, over: 1, ball: 1, batsman: "Virat K", bowler: "Pat C", runs: 6, extras: 0, extraType: null, isWicket: false, commentary: "SIX" },
    { matchId: MATCH_A, seq: 2, innings: 1, over: 1, ball: 2, batsman: "Virat K", bowler: "Pat C", runs: 4, extras: 0, extraType: null, isWicket: false, commentary: "FOUR" },
    { matchId: MATCH_A, seq: 3, innings: 1, over: 1, ball: 3, batsman: "Virat K", bowler: "Pat C", runs: 0, extras: 0, extraType: null, isWicket: true, wicketType: "caught", commentary: "OUT" },
    { matchId: MATCH_A, seq: 4, innings: 1, over: 1, ball: 4, batsman: "Rohit S", bowler: "Pat C", runs: 6, extras: 0, extraType: null, isWicket: false, commentary: "SIX" },
    { matchId: MATCH_A, seq: 5, innings: 1, over: 1, ball: 5, batsman: "Rohit S", bowler: "Pat C", runs: 2, extras: 0, extraType: null, isWicket: false, commentary: "TWO" },
    { matchId: MATCH_A, seq: 6, innings: 1, over: 1, ball: 6, batsman: "Rohit S", bowler: "Pat C", runs: 0, extras: 0, extraType: null, isWicket: true, wicketType: "bowled", commentary: "OUT" },
  ]);

  initSockets(server, process.env.FRONTEND_URL || "http://localhost:5173");
  await new Promise((r) => server.listen(0, r));
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;

  try {
    // 1. Force fallback mode (AI unavailable) + test concurrent duplicate calls
    const originalKey = process.env.GEMINI_API_KEY;
    process.env.GEMINI_API_KEY = "";

    const snapA1 = {
      matchId: MATCH_A,
      cycle: 1,
      innings: 1,
      teamA: "Team Alpha",
      teamB: "Team Beta",
      battingTeam: "Team Alpha",
      bowlingTeam: "Team Beta",
      runs: 18,
      wickets: 2,
      legalBalls: 6,
      runRate: 18,
      inningsStartSeq: 0,
    };

    const [r1, r2] = await Promise.all([
      generateAndStoreInningsSummary(snapA1),
      generateAndStoreInningsSummary(snapA1),
    ]);

    const created = [r1, r2].filter(Boolean);
    assert.equal(created.length, 1, "Duplicate concurrent calls must create exactly 1 summary");
    assert.equal(created[0].highlights.length, 3);
    assert.equal(created[0].status, "fallback");
    assert.ok(created[0].highlights[0].includes("Virat K"));
    assert.ok(created[0].highlights[1].includes("Pat C"));
    console.log("PASS: Innings 1 completion + duplicate guard + AI fallback (3 grounded highlights)");

    // 2. Innings 2 completion stored separately for same matchId
    const snapA2 = { ...snapA1, innings: 2, battingTeam: "Team Beta", bowlingTeam: "Team Alpha", runs: 19, wickets: 0 };
    const rInn2 = await generateAndStoreInningsSummary(snapA2);
    assert.equal(rInn2.innings, 2);
    assert.equal(rInn2.highlights.length, 3);
    const countA = await InningsSummary.countDocuments({ matchId: MATCH_A });
    assert.equal(countA, 2);
    console.log("PASS: Innings 2 stored cleanly alongside Innings 1");

    // 3. Missing stats test (no ball records on MATCH_B)
    const emptyHighlights = buildFallbackInningsHighlights({
      battingTeam: "Team Gamma",
      runs: 0,
      wickets: 0,
      overs: "0.0",
      runRate: 0,
      topScorer: null,
      topWicketTaker: null,
      extras: { wides: 0, noballs: 0, total: 0 },
      overSummaries: [],
    });
    assert.equal(emptyHighlights.length, 3);
    console.log("PASS: Missing stats return 3 safe, factual highlights");

    // 4. API persistence & multi-match isolation
    const apiA = await fetch(`${baseUrl}/api/matches/${MATCH_A}/summaries`).then((r) => r.json());
    const apiB = await fetch(`${baseUrl}/api/matches/${MATCH_B}/summaries`).then((r) => r.json());
    assert.equal(apiA.summaries.length, 2);
    assert.equal(apiB.summaries.length, 0);
    assert.ok(apiA.summaries.every((s) => s.matchId === MATCH_A));
    console.log("PASS: GET /api/matches/:id/summaries persists and isolates per matchId");

    process.env.GEMINI_API_KEY = originalKey;
    console.log("\nALL G2 INNINGS SUMMARY CHECKS PASSED!");
  } finally {
    await cleanup();
    await new Promise((r) => server.close(r));
    await mongoose.disconnect();
  }
}

run().catch((err) => {
  console.error("SUMMARY TEST FAILED:", err);
  process.exit(1);
});
