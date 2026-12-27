// 50-client concurrent WebSocket fan-out + reconnect replay test (M3 evaluator simulation).
// Run from backend folder with: node tests/wsLoadTest.js
require("dotenv").config();
const assert = require("node:assert/strict");
const mongoose = require("mongoose");
const WebSocket = require("ws");

process.env.ENABLE_DEMO_SIMULATOR = "false";

const { server } = require("../server");
const connectDB = require("../config/db");
const { initSockets } = require("../sockets/socketHandler");
const { recordSimulatedBall } = require("../services/ballSimulator");
const Match = require("../models/Match");
const Ball = require("../models/Ball");

const TEST_MATCH_ID = "ws-load-50-test";
const CLIENT_COUNT = 50;
const LIVE_BALLS = 5;

async function cleanup() {
  await Ball.deleteMany({ matchId: TEST_MATCH_ID });
  await Match.deleteOne({ matchId: TEST_MATCH_ID });
}

async function runLoadTest() {
  const connected = await connectDB();
  assert.equal(connected, true, "MongoDB local must be running");

  await cleanup();
  await Match.create({
    matchId: TEST_MATCH_ID,
    name: "50-Client Load Test",
    teamA: "Team A",
    teamB: "Team B",
    status: "live",
    venue: "Load Arena",
    totalOvers: 20,
    innings: 1,
    battingTeam: "Team A",
    bowlingTeam: "Team B",
    nextSeq: 0,
    inningsStartSeq: 0,
    cycle: 1,
  });

  initSockets(server, process.env.FRONTEND_URL || "http://localhost:5173");
  await new Promise((resolve) => server.listen(0, resolve));
  const { port } = server.address();
  const wsUrl = `ws://127.0.0.1:${port}/ws?matchId=${TEST_MATCH_ID}&since=0`;

  const clients = [];
  const receivedByClient = [];
  const latenciesMs = [];
  const sentAtBySeq = new Map();

  try {
    // 1. Open 50 simultaneous native WebSocket clients
    await Promise.all(
      Array.from({ length: CLIENT_COUNT }, (_, idx) => {
        receivedByClient[idx] = [];
        return new Promise((resolve, reject) => {
          const ws = new WebSocket(wsUrl);
          clients.push(ws);
          ws.on("open", resolve);
          ws.on("error", reject);
          ws.on("message", (raw) => {
            const msg = JSON.parse(raw.toString());
            if (msg.type === "ball") {
              receivedByClient[idx].push(msg.seq);
              const t0 = sentAtBySeq.get(msg.seq);
              if (t0 !== undefined) {
                latenciesMs.push(Date.now() - t0);
              }
            }
          });
        });
      })
    );

    console.log(`Connected ${clients.length} concurrent WebSocket clients.`);

    // Wait briefly so every client exits initial replay
    await new Promise((r) => setTimeout(r, 200));

    // 2. Emit 5 live balls and verify every single client gets every single ball < 1s
    for (let i = 1; i <= LIVE_BALLS; i++) {
      sentAtBySeq.set(i, Date.now());
      await recordSimulatedBall(TEST_MATCH_ID);
      await new Promise((r) => setTimeout(r, 80));
    }

    await new Promise((r) => setTimeout(r, 300));

    const expected = [1, 2, 3, 4, 5];
    for (let i = 0; i < CLIENT_COUNT; i++) {
      assert.deepEqual(
        receivedByClient[i],
        expected,
        `Client ${i} missed or reordered balls: ${JSON.stringify(receivedByClient[i])}`
      );
    }

    const maxLatency = Math.max(...latenciesMs);
    const avgLatency = (
      latenciesMs.reduce((sum, n) => sum + n, 0) / latenciesMs.length
    ).toFixed(2);

    assert.equal(latenciesMs.length, CLIENT_COUNT * LIVE_BALLS);
    assert.ok(maxLatency < 1000, `Max fan-out latency ${maxLatency}ms exceeded 1000ms`);

    console.log(
      `PASS: 50/50 clients received all ${LIVE_BALLS} balls (${latenciesMs.length} deliveries) in order. avg=${avgLatency}ms, max=${maxLatency}ms (< 1000ms).`
    );

    // 3. Disconnect 10 clients, simulate 3 missed balls (6, 7, 8), reconnect with since=5
    for (let i = 0; i < 10; i++) {
      clients[i].close();
    }
    await new Promise((r) => setTimeout(r, 150));

    for (let i = 6; i <= 8; i++) {
      await recordSimulatedBall(TEST_MATCH_ID);
    }

    const replayedByClient = [];
    await Promise.all(
      Array.from({ length: 10 }, (_, idx) => {
        replayedByClient[idx] = [];
        return new Promise((resolve, reject) => {
          const ws = new WebSocket(
            `ws://127.0.0.1:${port}/ws?matchId=${TEST_MATCH_ID}&since=5`
          );
          ws.on("open", resolve);
          ws.on("error", reject);
          ws.on("message", (raw) => {
            const msg = JSON.parse(raw.toString());
            if (msg.type === "ball") {
              replayedByClient[idx].push(msg.seq);
            }
          });
          setTimeout(() => ws.close(), 350);
        });
      })
    );

    await new Promise((r) => setTimeout(r, 450));

    for (let i = 0; i < 10; i++) {
      assert.deepEqual(replayedByClient[i], [6, 7, 8]);
    }
    console.log("PASS: 10/10 reconnecting clients replayed missed balls [6, 7, 8] in exact order.");
  } finally {
    for (const ws of clients) {
      if (ws.readyState === WebSocket.OPEN) ws.close();
    }
    await cleanup();
    await new Promise((resolve) => server.close(resolve));
    await mongoose.disconnect();
  }
}

runLoadTest().catch((err) => {
  console.error("LOAD TEST FAILED:", err);
  process.exit(1);
});
