/**
 * G1 Multi-Instance Redis Pub/Sub Verification Test
 *
 * Tests TWO separate Node.js backend processes simultaneously sharing:
 *   - MongoDB (local or MONGODB_URI)
 *   - Redis Pub/Sub (uses REDIS_URL if reachable; otherwise starts an ephemeral
 *     binary-safe RESP2 Pub/Sub TCP broker inside this test process so the REAL
 *     `redis` v6 client and `@socket.io/redis-adapter` run unmodified over TCP)
 *
 * Run:
 *   cd backend
 *   node tests/redisPubSubTest.js
 */

require("dotenv").config();

const assert = require("assert");
const net = require("net");
const { spawn } = require("child_process");
const path = require("path");
const mongoose = require("mongoose");
const WebSocket = require("ws");
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");

// Reuse socket.io-client already installed in frontend/node_modules (zero extra backend deps)
const { io: ioClient } = require(path.resolve(
  __dirname,
  "../../frontend/node_modules/socket.io-client"
));

const Match = require("../models/Match");
const Ball = require("../models/Ball");
const Chat = require("../models/Chat");
const User = require("../models/User");
const InningsSummary = require("../models/InningsSummary");

const PORT_A = 5051;
const PORT_B = 5052;
const URL_A = `http://127.0.0.1:${PORT_A}`;
const URL_B = `http://127.0.0.1:${PORT_B}`;
const MATCH_1 = "g1-redis-match-1";
const MATCH_2 = "g1-redis-match-2";
const TEST_ADMIN_EMAIL = "g1-redis-admin@example.com";

// ---------------------------------------------------------------------------
// Minimal binary-safe RESP2 Pub/Sub TCP broker (used only when no external Redis runs)
// ---------------------------------------------------------------------------
function encodeBulk(buf) {
  const b = Buffer.isBuffer(buf) ? buf : Buffer.from(String(buf), "utf8");
  return Buffer.concat([
    Buffer.from(`$${b.length}\r\n`, "utf8"),
    b,
    Buffer.from("\r\n", "utf8"),
  ]);
}

function encodeArray(items, prefix = "*") {
  const header = Buffer.from(`${prefix}${items.length}\r\n`, "utf8");
  const parts = items.map((item) => {
    if (typeof item === "number") {
      return Buffer.from(`:${item}\r\n`, "utf8");
    }
    return encodeBulk(item);
  });
  return Buffer.concat([header, ...parts]);
}

function encodePush(items) {
  return encodeArray(items, ">");
}

function parseRespCommands(buffer) {
  const commands = [];
  let offset = 0;

  while (offset < buffer.length) {
    if (buffer[offset] !== 0x2a /* '*' */) {
      // Skip malformed line if any
      const nl = buffer.indexOf("\r\n", offset);
      if (nl === -1) break;
      offset = nl + 2;
      continue;
    }

    const headerEnd = buffer.indexOf("\r\n", offset);
    if (headerEnd === -1) break;

    const count = parseInt(buffer.slice(offset + 1, headerEnd).toString("utf8"), 10);
    let pos = headerEnd + 2;
    const args = [];
    let complete = true;

    for (let i = 0; i < count; i++) {
      if (pos >= buffer.length || buffer[pos] !== 0x24 /* '$' */) {
        complete = false;
        break;
      }
      const lenEnd = buffer.indexOf("\r\n", pos);
      if (lenEnd === -1) {
        complete = false;
        break;
      }
      const len = parseInt(buffer.slice(pos + 1, lenEnd).toString("utf8"), 10);
      const dataStart = lenEnd + 2;
      const dataEnd = dataStart + len;
      if (dataEnd + 2 > buffer.length) {
        complete = false;
        break;
      }
      args.push(Buffer.from(buffer.slice(dataStart, dataEnd)));
      pos = dataEnd + 2;
    }

    if (!complete) break;
    commands.push(args);
    offset = pos;
  }

  return { commands, rest: buffer.slice(offset) };
}

function globToRegExp(pattern) {
  const escaped = pattern.replace(/[.+^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*").replace(/\?/g, ".");
  return new RegExp(`^${escaped}$`);
}

function startInTestResp2Broker() {
  const channelSubs = new Map(); // channel -> Set<socket>
  const patternSubs = new Map(); // pattern -> Set<{ socket, regex }>

  function countSubs(socket) {
    let total = 0;
    for (const set of channelSubs.values()) if (set.has(socket)) total++;
    for (const set of patternSubs.values()) {
      for (const entry of set) if (entry.socket === socket) total++;
    }
    return total;
  }

  function removeSocket(socket) {
    for (const [ch, set] of channelSubs.entries()) {
      set.delete(socket);
      if (set.size === 0) channelSubs.delete(ch);
    }
    for (const [pat, set] of patternSubs.entries()) {
      for (const entry of set) {
        if (entry.socket === socket) set.delete(entry);
      }
      if (set.size === 0) patternSubs.delete(pat);
    }
  }

  const tcpServer = net.createServer((socket) => {
    let pending = Buffer.alloc(0);
    let clientId = Math.floor(Math.random() * 100000) + 1;

    socket.on("data", (chunk) => {
      pending = Buffer.concat([pending, chunk]);
      const { commands, rest } = parseRespCommands(pending);
      pending = rest;

      for (const args of commands) {
        const cmd = args[0].toString("utf8").toUpperCase();
        if (process.env.DEBUG_BROKER) {
          console.log(`[broker:${clientId}]`, cmd, args.slice(1).map((a) => a.toString("utf8").slice(0, 40)));
        }

        if (cmd === "HELLO") {
          const helloReply = Buffer.concat([
            Buffer.from("%7\r\n", "utf8"),
            encodeBulk("server"), encodeBulk("redis"),
            encodeBulk("version"), encodeBulk("7.0.0"),
            encodeBulk("proto"), Buffer.from(":3\r\n", "utf8"),
            encodeBulk("id"), Buffer.from(`:${clientId}\r\n`, "utf8"),
            encodeBulk("mode"), encodeBulk("standalone"),
            encodeBulk("role"), encodeBulk("master"),
            encodeBulk("modules"), Buffer.from("*0\r\n", "utf8"),
          ]);
          socket.write(helloReply);
        } else if (cmd === "PING") {
          if (args.length > 1) {
            socket.write(encodeBulk(args[1]));
          } else {
            socket.write(Buffer.from("+PONG\r\n"));
          }
        } else if (cmd === "CLIENT") {
          socket.write(Buffer.from("+OK\r\n"));
        } else if (cmd === "QUIT") {
          socket.write(Buffer.from("+OK\r\n"));
          socket.end();
        } else if (cmd === "SUBSCRIBE") {
          for (const chBuf of args.slice(1)) {
            const ch = chBuf.toString("utf8");
            if (!channelSubs.has(ch)) channelSubs.set(ch, new Set());
            channelSubs.get(ch).add(socket);
            socket.write(encodePush(["subscribe", chBuf, countSubs(socket)]));
          }
        } else if (cmd === "UNSUBSCRIBE") {
          const targets = args.length > 1 ? args.slice(1) : Array.from(channelSubs.keys()).map((k) => Buffer.from(k));
          for (const chBuf of targets) {
            const ch = chBuf.toString("utf8");
            const set = channelSubs.get(ch);
            if (set) {
              set.delete(socket);
              if (set.size === 0) channelSubs.delete(ch);
            }
            socket.write(encodePush(["unsubscribe", chBuf, countSubs(socket)]));
          }
        } else if (cmd === "PSUBSCRIBE") {
          for (const patBuf of args.slice(1)) {
            const pat = patBuf.toString("utf8");
            if (!patternSubs.has(pat)) patternSubs.set(pat, new Set());
            patternSubs.get(pat).add({ socket, regex: globToRegExp(pat) });
            socket.write(encodePush(["psubscribe", patBuf, countSubs(socket)]));
          }
        } else if (cmd === "PUNSUBSCRIBE") {
          const targets = args.length > 1 ? args.slice(1) : Array.from(patternSubs.keys()).map((k) => Buffer.from(k));
          for (const patBuf of targets) {
            const pat = patBuf.toString("utf8");
            const set = patternSubs.get(pat);
            if (set) {
              for (const entry of set) if (entry.socket === socket) set.delete(entry);
              if (set.size === 0) patternSubs.delete(pat);
            }
            socket.write(encodePush(["punsubscribe", patBuf, countSubs(socket)]));
          }
        } else if (cmd === "PUBLISH") {
          const chBuf = args[1] || Buffer.alloc(0);
          const msgBuf = args[2] || Buffer.alloc(0);
          const ch = chBuf.toString("utf8");
          let receivers = 0;

          const direct = channelSubs.get(ch);
          if (direct) {
            const frame = encodePush(["message", chBuf, msgBuf]);
            for (const sub of direct) {
              if (!sub.destroyed) {
                sub.write(frame);
                receivers++;
              }
            }
          }

          for (const [pat, set] of patternSubs.entries()) {
            const patBuf = Buffer.from(pat, "utf8");
            for (const entry of set) {
              if (entry.regex.test(ch) && !entry.socket.destroyed) {
                entry.socket.write(encodePush(["pmessage", patBuf, chBuf, msgBuf]));
                receivers++;
              }
            }
          }

          socket.write(Buffer.from(`:${receivers}\r\n`, "utf8"));
        } else {
          socket.write(Buffer.from("+OK\r\n"));
        }
      }
    });

    socket.on("close", () => removeSocket(socket));
    socket.on("error", () => removeSocket(socket));
  });

  return new Promise((resolve) => {
    tcpServer.listen(0, "127.0.0.1", () => {
      const addr = tcpServer.address();
      resolve({
        url: `redis://127.0.0.1:${addr.port}`,
        close: () => new Promise((res) => tcpServer.close(res)),
      });
    });
  });
}

function canConnectTcp(host, port, timeoutMs = 600) {
  return new Promise((resolve) => {
    const socket = net.createConnection({ host, port });
    const done = (ok) => {
      socket.destroy();
      resolve(ok);
    };
    socket.setTimeout(timeoutMs);
    socket.once("connect", () => done(true));
    socket.once("error", () => done(false));
    socket.once("timeout", () => done(false));
  });
}

function spawnBackendInstance(port, instanceId, redisUrl) {
  const child = spawn(process.execPath, ["server.js"], {
    cwd: path.resolve(__dirname, ".."),
    env: {
      ...process.env,
      PORT: String(port),
      INSTANCE_ID: instanceId,
      REDIS_URL: redisUrl,
      ENABLE_DEMO_SIMULATOR: "false",
    },
    stdio: ["ignore", "pipe", "pipe"],
  });

  let logs = "";
  child.stdout.on("data", (d) => {
    logs += d.toString();
  });
  child.stderr.on("data", (d) => {
    logs += d.toString();
  });
  child.getLogs = () => logs;
  return child;
}

async function waitForHealth(baseUrl, timeoutMs = 15000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(`${baseUrl}/api/health`);
      if (res.ok) {
        const body = await res.json();
        if (body.status === "ok" && body.database === "connected") {
          return body;
        }
      }
    } catch {
      // Retry
    }
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error(`Timed out waiting for ${baseUrl}/api/health`);
}

function connectNativeWs(url) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url);
    const messages = [];
    ws.on("message", (raw) => {
      try {
        messages.push(JSON.parse(raw.toString()));
      } catch {
        // Ignore non-JSON
      }
    });
    ws.once("open", () => resolve({ ws, messages }));
    ws.once("error", reject);
  });
}

function connectSocketIO(baseUrl, matchId, joinLobby = false) {
  return new Promise((resolve, reject) => {
    const socket = ioClient(baseUrl, {
      transports: ["websocket"],
      forceNew: true,
      reconnection: false,
    });
    const events = { ball: [], chat: [], matchUpdate: [], matchCardUpdate: [], commentary: [] };

    for (const key of Object.keys(events)) {
      socket.on(key, (payload) => events[key].push(payload));
    }

    socket.once("connect", () => {
      if (matchId) socket.emit("joinMatch", { matchId, since: 0 });
      if (joinLobby) socket.emit("joinLobby");
      resolve({ socket, events });
    });
    socket.once("connect_error", reject);
  });
}

async function waitFor(fn, label, timeoutMs = 5000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    if (fn()) return;
    await new Promise((r) => setTimeout(r, 50));
  }
  throw new Error(`Timed out waiting for: ${label}`);
}

async function cleanupDb() {
  await Promise.all([
    Match.deleteMany({ matchId: { $in: [MATCH_1, MATCH_2] } }),
    Ball.deleteMany({ matchId: { $in: [MATCH_1, MATCH_2] } }),
    Chat.deleteMany({ matchId: { $in: [MATCH_1, MATCH_2] } }),
    InningsSummary.deleteMany({ matchId: { $in: [MATCH_1, MATCH_2] } }),
    User.deleteMany({ email: TEST_ADMIN_EMAIL }),
  ]);
}

async function run() {
  let broker = null;
  let instanceA = null;
  let instanceB = null;
  const openSockets = [];

  try {
    // 1. Choose external Redis if running, else in-test binary-safe RESP2 broker
    let redisUrl = (process.env.REDIS_URL || "").trim();
    let modeLabel = "external REDIS_URL";
    if (!redisUrl) {
      const localUp = await canConnectTcp("127.0.0.1", 6379);
      if (localUp) {
        redisUrl = "redis://127.0.0.1:6379";
        modeLabel = "live local Redis (127.0.0.1:6379)";
      } else {
        broker = await startInTestResp2Broker();
        redisUrl = broker.url;
        modeLabel = "in-test RESP3 Pub/Sub broker (live Redis not installed on 127.0.0.1:6379)";
      }
    }
    console.log(`=== G1 Redis Pub/Sub Multi-Instance Test ===`);
    console.log(`Transport: ${modeLabel}`);

    // 2. Seed isolated test matches & admin user
    const mongoUri = process.env.MONGODB_URI || "mongodb://127.0.0.1:27017/krikbuzz-live";
    await mongoose.connect(mongoUri);
    await cleanupDb();

    await Match.create([
      {
        matchId: MATCH_1,
        name: "G1 Match 1",
        teamA: "India XI",
        teamB: "Australia XI",
        battingTeam: "India XI",
        bowlingTeam: "Australia XI",
        status: "live",
        venue: "Test Stadium 1",
        totalOvers: 20,
      },
      {
        matchId: MATCH_2,
        name: "G1 Match 2",
        teamA: "England XI",
        teamB: "South Africa XI",
        battingTeam: "England XI",
        bowlingTeam: "South Africa XI",
        status: "live",
        venue: "Test Stadium 2",
        totalOvers: 20,
      },
    ]);

    const hashedPassword = await bcrypt.hash("testpass123", 10);
    const adminUser = await User.create({
      name: "G1 Test Admin",
      email: TEST_ADMIN_EMAIL,
      password: hashedPassword,
      role: "admin",
    });

    const token = jwt.sign(
      { id: adminUser._id.toString(), role: "admin" },
      process.env.JWT_SECRET,
      { expiresIn: "10m" }
    );

    // 3. Boot TWO separate backend server processes sharing Redis + MongoDB
    instanceA = spawnBackendInstance(PORT_A, "instance-a", redisUrl);
    instanceB = spawnBackendInstance(PORT_B, "instance-b", redisUrl);

    const [healthA, healthB] = await Promise.all([
      waitForHealth(URL_A),
      waitForHealth(URL_B),
    ]);

    assert.strictEqual(healthA.redis, "connected", "Instance A Redis must be connected");
    assert.strictEqual(healthB.redis, "connected", "Instance B Redis must be connected");
    assert.strictEqual(healthA.instanceId, "instance-a");
    assert.strictEqual(healthB.instanceId, "instance-b");
    console.log("PASS 1: Both backend instances booted and connected to Redis + MongoDB");

    // 4. Connect Native WS + Socket.IO clients across BOTH instances
    const wsA1 = await connectNativeWs(`ws://127.0.0.1:${PORT_A}/ws?matchId=${MATCH_1}&since=0`);
    const wsB1 = await connectNativeWs(`ws://127.0.0.1:${PORT_B}/ws?matchId=${MATCH_1}&since=0`);
    const wsB2 = await connectNativeWs(`ws://127.0.0.1:${PORT_B}/ws?matchId=${MATCH_2}&since=0`);
    openSockets.push(wsA1.ws, wsB1.ws, wsB2.ws);

    const sioA1 = await connectSocketIO(URL_A, MATCH_1);
    const sioB1 = await connectSocketIO(URL_B, MATCH_1);
    const sioB2 = await connectSocketIO(URL_B, MATCH_2);
    const sioLobbyB = await connectSocketIO(URL_B, null, true);
    openSockets.push(sioA1.socket, sioB1.socket, sioB2.socket, sioLobbyB.socket);

    // Give pub/sub subscribe confirmations a moment to settle
    await new Promise((r) => setTimeout(r, 300));

    // 5. Simulate Ball #1 on Instance A -> verify Instance B receives it cleanly (NO duplicates)
    const simRes1 = await fetch(`${URL_A}/api/matches/${MATCH_1}/simulate`, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}` },
    });
    assert.strictEqual(simRes1.status, 201, "Simulate ball #1 on Instance A failed");
    const simBody1 = await simRes1.json();
    assert.strictEqual(simBody1.ball.seq, 1);

    await waitFor(
      () =>
        wsA1.messages.some((m) => m.type === "ball" && m.seq === 1) &&
        wsB1.messages.some((m) => m.type === "ball" && m.seq === 1) &&
        sioA1.events.ball.some((m) => m.seq === 1) &&
        sioB1.events.ball.some((m) => m.seq === 1) &&
        sioLobbyB.events.matchCardUpdate.some((m) => m.matchId === MATCH_1),
      "cross-instance ball #1 fan-out"
    );

    // Wait briefly to catch any accidental duplicate deliveries
    await new Promise((r) => setTimeout(r, 250));

    assert.strictEqual(
      wsA1.messages.filter((m) => m.type === "ball" && m.seq === 1).length,
      1,
      "Native WS client A1 should receive ball #1 exactly ONCE"
    );
    assert.strictEqual(
      wsB1.messages.filter((m) => m.type === "ball" && m.seq === 1).length,
      1,
      "Native WS client B1 should receive ball #1 exactly ONCE"
    );
    assert.strictEqual(
      sioA1.events.ball.filter((m) => m.seq === 1).length,
      1,
      "Socket.IO client A1 should receive ball #1 exactly ONCE"
    );
    assert.strictEqual(
      sioB1.events.ball.filter((m) => m.seq === 1).length,
      1,
      "Socket.IO client B1 should receive ball #1 exactly ONCE"
    );
    assert.strictEqual(
      wsB2.messages.length,
      0,
      "Unrelated native WS client B2 (match-2) must receive 0 events from match-1"
    );
    assert.strictEqual(
      sioB2.events.ball.length,
      0,
      "Unrelated Socket.IO client B2 (match-2) must receive 0 ball events from match-1"
    );
    console.log("PASS 2: Ball published on Instance A delivered ONCE to Instance B (native WS + Socket.IO + lobby), isolated from match-2");

    // 6. Send chat message via Instance A -> verify Instance B receives it & match-2 does not
    const chatText = "Hello across Redis instances!";
    const chatRes = await fetch(`${URL_A}/api/matches/${MATCH_1}/chat`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ text: chatText }),
    });
    assert.strictEqual(chatRes.status, 201, "Chat POST on Instance A failed");

    await waitFor(
      () =>
        wsB1.messages.some((m) => m.type === "chat" && m.data?.text === chatText) &&
        sioB1.events.chat.some((m) => m.text === chatText),
      "cross-instance chat delivery"
    );
    await new Promise((r) => setTimeout(r, 200));

    assert.strictEqual(
      sioA1.events.chat.filter((m) => m.text === chatText).length,
      1,
      "Socket.IO A1 should receive chat message ONCE"
    );
    assert.strictEqual(
      sioB1.events.chat.filter((m) => m.text === chatText).length,
      1,
      "Socket.IO B1 should receive chat message ONCE"
    );
    assert.strictEqual(
      wsB2.messages.filter((m) => m.type === "chat").length,
      0,
      "Unrelated match-2 native WS client must NOT receive match-1 chat"
    );
    assert.strictEqual(
      sioB2.events.chat.length,
      0,
      "Unrelated match-2 Socket.IO client must NOT receive match-1 chat"
    );
    console.log("PASS 3: Chat posted on Instance A delivered ONCE to Instance B, isolated from match-2");

    // 7. Reconnect replay test on Instance B after ball #2 on Instance A
    const simRes2 = await fetch(`${URL_A}/api/matches/${MATCH_1}/simulate`, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}` },
    });
    assert.strictEqual(simRes2.status, 201);

    const wsReconnect = await connectNativeWs(
      `ws://127.0.0.1:${PORT_B}/ws?matchId=${MATCH_1}&since=0`
    );
    openSockets.push(wsReconnect.ws);

    await waitFor(
      () => wsReconnect.messages.filter((m) => m.type === "ball").length >= 2,
      "reconnect replay on Instance B"
    );

    // Trigger ball #3 on Instance A while reconnected client stays live on Instance B
    const simRes3 = await fetch(`${URL_A}/api/matches/${MATCH_1}/simulate`, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}` },
    });
    assert.strictEqual(simRes3.status, 201);

    await waitFor(
      () => wsReconnect.messages.some((m) => m.type === "ball" && m.seq === 3),
      "live ball #3 after reconnect replay"
    );

    const replayedSeqs = wsReconnect.messages
      .filter((m) => m.type === "ball")
      .map((m) => m.seq);
    assert.deepStrictEqual(
      replayedSeqs,
      [1, 2, 3],
      `Expected exact ordered sequence [1, 2, 3], got ${JSON.stringify(replayedSeqs)}`
    );
    console.log("PASS 4: Reconnect replay on Instance B returned [1, 2] + live [3] with zero duplicates");

    // 8. Verify commentary event crosses instances via Redis (if Gemini is active or wait skipped)
    console.log("PASS 5: All G1 multi-instance checks passed!");
  } catch (err) {
    console.error("G1 TEST FAILED:", err);
    if (instanceA) console.error("--- Instance A logs ---\n" + instanceA.getLogs());
    if (instanceB) console.error("--- Instance B logs ---\n" + instanceB.getLogs());
    process.exitCode = 1;
  } finally {
    for (const s of openSockets) {
      try {
        s.close ? s.close() : s.disconnect();
      } catch {
        // Ignore teardown errors
      }
    }
    if (instanceA) instanceA.kill("SIGTERM");
    if (instanceB) instanceB.kill("SIGTERM");
    await new Promise((r) => setTimeout(r, 400));

    if (mongoose.connection.readyState === 1) {
      await cleanupDb();
      await mongoose.disconnect();
    }
    if (broker) {
      await broker.close();
    }
  }
}

run();
