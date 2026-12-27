const Match = require("../models/Match");
const User = require("../models/User");
const Chat = require("../models/Chat");
const { formatMatchResponse } = require("./matchController");
const {
  startMatchSimulator,
  stopMatchSimulator,
  getActiveSimulatorIds,
} = require("../services/ballSimulator");
const {
  broadcastMatchUpdate,
  broadcastChatDeleted,
} = require("../sockets/socketHandler");

const VALID_FORMATS = ["T20", "ODI", "Test"];
const VALID_STATUSES = ["upcoming", "live", "completed"];

// GET /api/admin/overview
async function getAdminOverview(req, res) {
  try {
    const [totalUsers, totalAdmins, totalMatches, liveMatches, totalMessages] =
      await Promise.all([
        User.countDocuments(),
        User.countDocuments({ role: "admin" }),
        Match.countDocuments(),
        Match.countDocuments({ status: "live" }),
        Chat.countDocuments(),
      ]);

    const activeSimulators = getActiveSimulatorIds();

    return res.status(200).json({
      stats: {
        totalUsers,
        totalAdmins,
        totalMatches,
        liveMatches,
        totalMessages,
        activeSimulatorsCount: activeSimulators.length,
        activeSimulators,
      },
    });
  } catch (error) {
    console.error("getAdminOverview error:", error.message);
    return res.status(500).json({ error: "Failed to load admin overview" });
  }
}

// GET /api/admin/matches
async function listAdminMatches(req, res) {
  try {
    const matches = await Match.find().sort({ createdAt: -1 }).lean();
    const activeIds = new Set(getActiveSimulatorIds());

    return res.status(200).json({
      matches: matches.map((m) => ({
        ...formatMatchResponse(m),
        simulatorActive: activeIds.has(m.matchId),
      })),
    });
  } catch (error) {
    console.error("listAdminMatches error:", error.message);
    return res.status(500).json({ error: "Failed to fetch matches" });
  }
}

// POST /api/admin/matches
async function createMatch(req, res) {
  try {
    const {
      matchId,
      name,
      teamA,
      teamB,
      venue,
      format = "T20",
      totalOvers,
      status = "upcoming",
      startTime,
    } = req.body;

    const cleanId = String(matchId || "")
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9-_]/g, "-");

    if (!cleanId || cleanId.length < 2) {
      return res.status(400).json({ error: "Valid matchId is required (letters, numbers, - or _)" });
    }
    if (!name || !teamA || !teamB) {
      return res.status(400).json({ error: "name, teamA, and teamB are required" });
    }
    if (!VALID_FORMATS.includes(format)) {
      return res.status(400).json({ error: "format must be T20, ODI, or Test" });
    }
    if (!VALID_STATUSES.includes(status)) {
      return res.status(400).json({ error: "status must be upcoming, live, or completed" });
    }

    const defaultOvers = format === "ODI" ? 50 : format === "Test" ? 90 : 20;
    const parsedOvers = totalOvers ? Math.max(1, parseInt(totalOvers, 10) || defaultOvers) : defaultOvers;

    const created = await Match.create({
      matchId: cleanId,
      name: String(name).trim(),
      teamA: String(teamA).trim(),
      teamB: String(teamB).trim(),
      venue: String(venue || "Krikbuzz Stadium").trim(),
      format,
      totalOvers: parsedOvers,
      status,
      innings: 1,
      battingTeam: String(teamA).trim(),
      bowlingTeam: String(teamB).trim(),
      startTime: startTime ? new Date(startTime) : null,
    });

    const formatted = formatMatchResponse(created);
    broadcastMatchUpdate(created.matchId, formatted);

    return res.status(201).json({
      match: { ...formatted, simulatorActive: false },
    });
  } catch (error) {
    if (error.code === 11000) {
      return res.status(409).json({ error: "A match with this matchId already exists" });
    }
    console.error("createMatch error:", error.message);
    return res.status(500).json({ error: "Failed to create match" });
  }
}

// PATCH /api/admin/matches/:id
async function updateMatch(req, res) {
  try {
    const matchId = req.params.id;
    const existing = await Match.findOne({ matchId });
    if (!existing) {
      return res.status(404).json({ error: "Match not found" });
    }

    const allowed = {};
    if (req.body.name !== undefined) allowed.name = String(req.body.name).trim();
    if (req.body.venue !== undefined) allowed.venue = String(req.body.venue).trim();
    if (req.body.result !== undefined) allowed.result = String(req.body.result).trim();
    if (req.body.startTime !== undefined) {
      allowed.startTime = req.body.startTime ? new Date(req.body.startTime) : null;
    }
    if (req.body.format !== undefined) {
      if (!VALID_FORMATS.includes(req.body.format)) {
        return res.status(400).json({ error: "Invalid format" });
      }
      allowed.format = req.body.format;
    }
    if (req.body.totalOvers !== undefined) {
      const parsed = parseInt(req.body.totalOvers, 10);
      if (Number.isNaN(parsed) || parsed < 1) {
        return res.status(400).json({ error: "totalOvers must be a positive integer" });
      }
      allowed.totalOvers = parsed;
    }
    if (req.body.status !== undefined) {
      if (!VALID_STATUSES.includes(req.body.status)) {
        return res.status(400).json({ error: "Invalid status" });
      }
      allowed.status = req.body.status;
    }

    const updated = await Match.findOneAndUpdate(
      { matchId },
      { $set: allowed },
      { new: true }
    );

    // Stop simulator automatically when an admin marks a match completed
    if (updated.status === "completed") {
      stopMatchSimulator(matchId);
    }

    const formatted = formatMatchResponse(updated);
    broadcastMatchUpdate(matchId, formatted);

    const activeIds = new Set(getActiveSimulatorIds());
    return res.status(200).json({
      match: { ...formatted, simulatorActive: activeIds.has(matchId) },
    });
  } catch (error) {
    console.error("updateMatch error:", error.message);
    return res.status(500).json({ error: "Failed to update match" });
  }
}

// POST /api/admin/matches/:id/simulator/start
async function startSimulatorAdmin(req, res) {
  try {
    const matchId = req.params.id;
    const match = await Match.findOne({ matchId });
    if (!match) {
      return res.status(404).json({ error: "Match not found" });
    }
    if (match.status === "completed") {
      return res.status(400).json({ error: "Cannot start simulator on a completed match" });
    }

    // Move upcoming match to live when admin starts its simulator
    if (match.status === "upcoming") {
      match.status = "live";
      await match.save();
      broadcastMatchUpdate(matchId, formatMatchResponse(match));
    }

    const started = await startMatchSimulator(matchId);
    return res.status(200).json({
      matchId,
      simulatorActive: true,
      alreadyRunning: !started,
    });
  } catch (error) {
    console.error("startSimulatorAdmin error:", error.message);
    return res.status(500).json({ error: "Failed to start simulator" });
  }
}

// POST /api/admin/matches/:id/simulator/stop
async function stopSimulatorAdmin(req, res) {
  try {
    const matchId = req.params.id;
    const exists = await Match.exists({ matchId });
    if (!exists) {
      return res.status(404).json({ error: "Match not found" });
    }

    const stopped = stopMatchSimulator(matchId);
    return res.status(200).json({
      matchId,
      simulatorActive: false,
      stopped,
    });
  } catch (error) {
    console.error("stopSimulatorAdmin error:", error.message);
    return res.status(500).json({ error: "Failed to stop simulator" });
  }
}

// GET /api/admin/users (never exposes password hash)
async function listUsers(req, res) {
  try {
    const users = await User.find()
      .sort({ createdAt: -1 })
      .select("name email role createdAt")
      .lean();

    return res.status(200).json({
      users: users.map((u) => ({
        id: u._id.toString(),
        name: u.name,
        email: u.email,
        role: u.role,
        createdAt: u.createdAt,
      })),
    });
  } catch (error) {
    console.error("listUsers error:", error.message);
    return res.status(500).json({ error: "Failed to fetch users" });
  }
}

// PATCH /api/admin/users/:id/role
async function updateUserRole(req, res) {
  try {
    const targetId = req.params.id;
    const { role } = req.body;

    if (!["fan", "admin"].includes(role)) {
      return res.status(400).json({ error: "Role must be fan or admin" });
    }

    // Prevent an admin from accidentally demoting themselves and locking out admin access
    if (targetId === req.user.id && role !== "admin") {
      return res.status(400).json({ error: "You cannot remove your own admin role" });
    }

    const user = await User.findByIdAndUpdate(
      targetId,
      { $set: { role } },
      { new: true }
    ).select("name email role createdAt");

    if (!user) {
      return res.status(404).json({ error: "User not found" });
    }

    return res.status(200).json({
      user: {
        id: user._id.toString(),
        name: user.name,
        email: user.email,
        role: user.role,
        createdAt: user.createdAt,
      },
    });
  } catch (error) {
    console.error("updateUserRole error:", error.message);
    return res.status(500).json({ error: "Failed to update user role" });
  }
}

// GET /api/admin/chat?matchId=<optional>
async function listAdminChat(req, res) {
  try {
    const filter = {};
    if (req.query.matchId && req.query.matchId.trim() !== "") {
      filter.matchId = req.query.matchId.trim();
    }

    const messages = await Chat.find(filter)
      .sort({ createdAt: -1 })
      .limit(100)
      .lean();

    return res.status(200).json({
      messages: messages.map((m) => ({
        id: m._id.toString(),
        matchId: m.matchId,
        userId: m.userId.toString(),
        username: m.username,
        text: m.text,
        createdAt: m.createdAt,
      })),
    });
  } catch (error) {
    console.error("listAdminChat error:", error.message);
    return res.status(500).json({ error: "Failed to fetch chat messages" });
  }
}

// DELETE /api/admin/chat/:id
async function deleteChatMessage(req, res) {
  try {
    const deleted = await Chat.findByIdAndDelete(req.params.id);
    if (!deleted) {
      return res.status(404).json({ error: "Chat message not found" });
    }

    // Notify connected clients watching that match so the moderated message vanishes live
    broadcastChatDeleted(deleted.matchId, deleted._id.toString());

    return res.status(200).json({
      deleted: true,
      id: deleted._id.toString(),
      matchId: deleted.matchId,
    });
  } catch (error) {
    console.error("deleteChatMessage error:", error.message);
    return res.status(500).json({ error: "Failed to delete chat message" });
  }
}

module.exports = {
  getAdminOverview,
  listAdminMatches,
  createMatch,
  updateMatch,
  startSimulatorAdmin,
  stopSimulatorAdmin,
  listUsers,
  updateUserRole,
  listAdminChat,
  deleteChatMessage,
};
