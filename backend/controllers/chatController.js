const Chat = require("../models/Chat");
const Match = require("../models/Match");
const { moderateChatMessage } = require("../services/aiService");
const { broadcastChatMessage } = require("../sockets/socketHandler");

// Simple in-memory sliding-window rate limiter:
// Max 5 messages per 10 seconds per authenticated user.
const RATE_LIMIT_MAX = 5;
const RATE_LIMIT_WINDOW_MS = 10 * 1000;
const userMessageTimestamps = new Map();

function checkRateLimit(userId) {
  const now = Date.now();
  const timestamps = userMessageTimestamps.get(userId) || [];
  const recent = timestamps.filter((ts) => now - ts < RATE_LIMIT_WINDOW_MS);

  if (recent.length >= RATE_LIMIT_MAX) {
    userMessageTimestamps.set(userId, recent);
    return false;
  }

  recent.push(now);
  userMessageTimestamps.set(userId, recent);
  return true;
}

// GET /api/matches/:id/chat (helper so frontend loads recent chat history on page load)
async function getChatMessages(req, res) {
  try {
    const matchId = req.params.id;
    const matchExists = await Match.exists({ matchId });
    if (!matchExists) {
      return res.status(404).json({ error: "Match not found" });
    }

    const messages = await Chat.find({ matchId })
      .sort({ createdAt: -1 })
      .limit(50)
      .lean();

    // Reverse so oldest appears at top and newest at bottom
    messages.reverse();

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
    console.error("getChatMessages error:", error.message);
    return res.status(500).json({ error: "Failed to fetch chat messages" });
  }
}

// POST /api/matches/:id/chat (requires auth)
async function postChatMessage(req, res) {
  try {
    const matchId = req.params.id;
    const rawText = req.body?.text;

    if (!rawText || typeof rawText !== "string" || rawText.trim().length === 0) {
      return res.status(400).json({ error: "Chat message text is required" });
    }

    const text = rawText.trim();
    if (text.length > 300) {
      return res.status(400).json({ error: "Chat message cannot exceed 300 characters" });
    }

    const matchExists = await Match.exists({ matchId });
    if (!matchExists) {
      return res.status(404).json({ error: "Match not found" });
    }

    // Rate limit: 5 messages per 10 seconds per user -> HTTP 429
    const isAllowedRate = checkRateLimit(req.user.id);
    if (!isAllowedRate) {
      return res.status(429).json({
        error: "Rate limit exceeded. Maximum 5 messages per 10 seconds.",
      });
    }

    // AI moderation with documented fallback filter -> HTTP 422 when blocked
    const moderation = await moderateChatMessage(text);
    if (!moderation.allowed) {
      return res.status(422).json({
        error: moderation.reason || "Message rejected by moderation",
        moderationSource: moderation.source,
      });
    }

    const chatDoc = await Chat.create({
      userId: req.user.id,
      matchId,
      username: req.user.name,
      text,
    });

    // Broadcast to all fans watching this match (Socket.IO + native WebSocket)
    broadcastChatMessage(matchId, chatDoc);

    return res.status(201).json({
      message: {
        id: chatDoc._id.toString(),
        matchId: chatDoc.matchId,
        userId: chatDoc.userId.toString(),
        username: chatDoc.username,
        text: chatDoc.text,
        createdAt: chatDoc.createdAt,
      },
      moderationSource: moderation.source,
    });
  } catch (error) {
    console.error("postChatMessage error:", error.message);
    return res.status(500).json({ error: "Failed to post chat message" });
  }
}

module.exports = {
  getChatMessages,
  postChatMessage,
  checkRateLimit,
};
