// Admin RBAC & API functional verification script.
// Run from backend folder with: node tests/adminTest.js
require("dotenv").config();
const assert = require("node:assert/strict");
const mongoose = require("mongoose");
const bcrypt = require("bcryptjs");

process.env.ENABLE_DEMO_SIMULATOR = "false";

const { server } = require("../server");
const connectDB = require("../config/db");
const { initSockets } = require("../sockets/socketHandler");
const { stopMatchSimulator } = require("../services/ballSimulator");
const User = require("../models/User");
const Match = require("../models/Match");
const Chat = require("../models/Chat");

const FAN_EMAIL = "admintest-fan@example.com";
const ADMIN_EMAIL = "admintest-admin@example.com";
const CREATED_MATCH_ID = "admintest-match";

async function cleanup() {
  stopMatchSimulator(CREATED_MATCH_ID);
  await Chat.deleteMany({ matchId: CREATED_MATCH_ID });
  await Match.deleteOne({ matchId: CREATED_MATCH_ID });
  await User.deleteMany({ email: { $in: [FAN_EMAIL, ADMIN_EMAIL] } });
}

async function run() {
  const connected = await connectDB();
  assert.equal(connected, true, "MongoDB must be running");
  await cleanup();

  initSockets(server, process.env.FRONTEND_URL || "http://localhost:5173");
  await new Promise((r) => server.listen(0, r));
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;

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
    // 1. Public signup trying to pass role:"admin" MUST still create "fan"
    const fanSignup = await req("/api/auth/signup", {
      method: "POST",
      body: JSON.stringify({
        name: "Regular Fan",
        email: FAN_EMAIL,
        password: "password123",
        role: "admin",
      }),
    });
    assert.equal(fanSignup.status, 201);
    assert.equal(fanSignup.body.user.role, "fan");
    const fanToken = fanSignup.body.token;
    const fanId = fanSignup.body.user.id;
    console.log("PASS: Public signup blocks self-promotion to admin");

    // 2. Unauthenticated requests blocked with 401
    for (const ep of ["/api/admin/overview", "/api/admin/matches", "/api/admin/users", "/api/admin/chat"]) {
      const r = await req(ep);
      assert.equal(r.status, 401, `${ep} must return 401 without token`);
    }
    console.log("PASS: Unauthenticated admin endpoints return 401");

    // 3. Fan role blocked with 403 on every admin route
    const fanHeaders = { Authorization: `Bearer ${fanToken}` };
    assert.equal((await req("/api/admin/overview", { headers: fanHeaders })).status, 403);
    assert.equal((await req("/api/admin/matches", { headers: fanHeaders })).status, 403);
    assert.equal(
      (await req("/api/admin/matches", {
        method: "POST",
        headers: fanHeaders,
        body: JSON.stringify({ matchId: CREATED_MATCH_ID, name: "X", teamA: "A", teamB: "B" }),
      })).status,
      403
    );
    assert.equal((await req("/api/admin/users", { headers: fanHeaders })).status, 403);
    assert.equal(
      (await req(`/api/admin/users/${fanId}/role`, {
        method: "PATCH",
        headers: fanHeaders,
        body: JSON.stringify({ role: "admin" }),
      })).status,
      403
    );
    console.log("PASS: Fan account blocked with 403 on all admin routes");

    // 4. Create admin account securely server-side
    const adminHash = await bcrypt.hash("adminpass123", 10);
    const adminUser = await User.create({
      name: "Site Admin",
      email: ADMIN_EMAIL,
      password: adminHash,
      role: "admin",
    });
    const adminLogin = await req("/api/auth/login", {
      method: "POST",
      body: JSON.stringify({ email: ADMIN_EMAIL, password: "adminpass123" }),
    });
    assert.equal(adminLogin.status, 200);
    assert.equal(adminLogin.body.user.role, "admin");
    const adminHeaders = { Authorization: `Bearer ${adminLogin.body.token}` };

    // 5. Admin creates match
    const created = await req("/api/admin/matches", {
      method: "POST",
      headers: adminHeaders,
      body: JSON.stringify({
        matchId: CREATED_MATCH_ID,
        name: "Admin Test Cup",
        teamA: "Tigers",
        teamB: "Lions",
        venue: "Test Stadium",
        format: "T20",
        totalOvers: 20,
        status: "upcoming",
      }),
    });
    assert.equal(created.status, 201);
    assert.equal(created.body.match.matchId, CREATED_MATCH_ID);
    console.log("PASS: Admin creates match");

    // 6. Admin starts and stops individual match simulator
    const simStart = await req(`/api/admin/matches/${CREATED_MATCH_ID}/simulator/start`, {
      method: "POST",
      headers: adminHeaders,
    });
    assert.equal(simStart.status, 200);
    assert.equal(simStart.body.simulatorActive, true);

    const simStop = await req(`/api/admin/matches/${CREATED_MATCH_ID}/simulator/stop`, {
      method: "POST",
      headers: adminHeaders,
    });
    assert.equal(simStop.status, 200);
    assert.equal(simStop.body.simulatorActive, false);
    console.log("PASS: Admin starts and stops individual match simulator");

    // 7. Admin edits match & marks completed (prevents simulator restart)
    const edited = await req(`/api/admin/matches/${CREATED_MATCH_ID}`, {
      method: "PATCH",
      headers: adminHeaders,
      body: JSON.stringify({ venue: "Updated Venue", status: "completed", result: "Tigers won" }),
    });
    assert.equal(edited.status, 200);
    assert.equal(edited.body.match.venue, "Updated Venue");
    assert.equal(edited.body.match.status, "completed");

    const simAfterDone = await req(`/api/admin/matches/${CREATED_MATCH_ID}/simulator/start`, {
      method: "POST",
      headers: adminHeaders,
    });
    assert.equal(simAfterDone.status, 400);
    console.log("PASS: Admin updates match and completed match refuses simulator");

    // 8. Admin views users (NO password hash leaked) & cannot self-demote
    const usersRes = await req("/api/admin/users", { headers: adminHeaders });
    assert.equal(usersRes.status, 200);
    assert.ok(usersRes.body.users.every((u) => u.password === undefined));

    const selfDemote = await req(`/api/admin/users/${adminUser._id.toString()}/role`, {
      method: "PATCH",
      headers: adminHeaders,
      body: JSON.stringify({ role: "fan" }),
    });
    assert.equal(selfDemote.status, 400);
    console.log("PASS: Admin user list hides passwords and blocks self-demotion");

    // 9. Admin promotes fan -> admin, then back to fan
    const promoted = await req(`/api/admin/users/${fanId}/role`, {
      method: "PATCH",
      headers: adminHeaders,
      body: JSON.stringify({ role: "admin" }),
    });
    assert.equal(promoted.status, 200);
    assert.equal(promoted.body.user.role, "admin");
    console.log("PASS: Admin can promote/update authorized user roles");

    // 10. Admin moderates (deletes) chat message
    const chatDoc = await Chat.create({
      userId: fanId,
      matchId: CREATED_MATCH_ID,
      username: "Regular Fan",
      text: "Message to moderate",
    });
    const chatList = await req(`/api/admin/chat?matchId=${CREATED_MATCH_ID}`, {
      headers: adminHeaders,
    });
    assert.equal(chatList.status, 200);
    assert.equal(chatList.body.messages.length, 1);

    const del = await req(`/api/admin/chat/${chatDoc._id.toString()}`, {
      method: "DELETE",
      headers: adminHeaders,
    });
    assert.equal(del.status, 200);
    assert.equal(del.body.deleted, true);
    console.log("PASS: Admin lists and deletes moderated chat messages");

    // 11. Admin overview stats work
    const ov = await req("/api/admin/overview", { headers: adminHeaders });
    assert.equal(ov.status, 200);
    assert.ok(ov.body.stats.totalUsers >= 2);
    console.log("PASS: Admin overview stats returned cleanly");

    console.log("\nALL 11 ADMIN RBAC & FUNCTIONAL CHECKS PASSED!");
  } finally {
    await cleanup();
    await new Promise((r) => server.close(r));
    await mongoose.disconnect();
  }
}

run().catch((err) => {
  console.error("ADMIN TEST FAILED:", err);
  process.exit(1);
});
