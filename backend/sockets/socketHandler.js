const { Server } = require("socket.io");
const { WebSocketServer } = require("ws");
const { createAdapter } = require("@socket.io/redis-adapter");
const Ball = require("../models/Ball");
const { publishEvent, isRedisEnabled } = require("../services/redisPubSub");

let io = null;
let wss = null;
let ioAdapterAttached = false;

// Tracks active native WebSocket (/ws) clients grouped by matchId.
// Each entry: { ws, matchId, replaying, lastSentSeq, liveBuffer }
const nativeClientsByMatch = new Map();

function addNativeClient(matchId, clientState) {
  if (!nativeClientsByMatch.has(matchId)) {
    nativeClientsByMatch.set(matchId, new Set());
  }
  nativeClientsByMatch.get(matchId).add(clientState);
}

function removeNativeClient(matchId, clientState) {
  const set = nativeClientsByMatch.get(matchId);
  if (!set) return;
  set.delete(clientState);
  if (set.size === 0) {
    nativeClientsByMatch.delete(matchId);
  }
}

function safeSendRaw(ws, serialized) {
  if (ws.readyState === 1) {
    ws.send(serialized);
  }
}

function safeSend(ws, payload) {
  if (ws.readyState === 1) {
    ws.send(JSON.stringify(payload));
  }
}

// Formats a Ball MongoDB document into the exact required WebSocket message structure
function formatBallMessage(ballDoc, scoreSnapshot = null) {
  const data = {
    innings: ballDoc.innings,
    over: ballDoc.over,
    ball: ballDoc.ball,
    batsman: ballDoc.batsman,
    bowler: ballDoc.bowler,
    runs: ballDoc.runs,
    extras: ballDoc.extras || 0,
    extraType: ballDoc.extraType || null,
    isWicket: Boolean(ballDoc.isWicket),
    wicketType: ballDoc.wicketType || null,
    commentary: ballDoc.commentary || "",
    createdAt: ballDoc.createdAt,
  };

  if (scoreSnapshot) {
    data.score = scoreSnapshot;
  }

  return {
    type: "ball",
    seq: ballDoc.seq,
    data,
  };
}

// Delivers an event ONLY to local native WebSocket (/ws) clients subscribed to matchId.
// Called directly in single-instance mode, or by every instance's Redis subscriber (G1).
function deliverLocalNativeEvent(event, matchId, payload) {
  const nativeClients = nativeClientsByMatch.get(matchId);
  if (!nativeClients || nativeClients.size === 0) {
    return;
  }

  // Serialize ONCE and reuse the same JSON string across all clients watching this match
  const serialized = JSON.stringify(payload);

  if (event === "ball") {
    for (const clientState of nativeClients) {
      if (clientState.replaying) {
        clientState.liveBuffer.push(payload);
      } else if (payload.seq > clientState.lastSentSeq) {
        clientState.lastSentSeq = payload.seq;
        safeSendRaw(clientState.ws, serialized);
      }
    }
    return;
  }

  for (const clientState of nativeClients) {
    safeSendRaw(clientState.ws, serialized);
  }
}

// Delivers an event to Socket.IO rooms (match:<id> and lobby for match updates).
// When @socket.io/redis-adapter is attached, calling this ONCE on the originating instance
// automatically fans out across ALL instances with zero duplicate deliveries.
function deliverLocalSocketIOEvent(event, matchId, payload) {
  if (!io) return;

  if (event === "ball") {
    if (ioAdapterAttached) {
      io.to(`match:${matchId}`).emit("ball", payload);
      return;
    }

    const room = io.sockets.adapter.rooms.get(`match:${matchId}`);
    if (room) {
      for (const socketId of room) {
        const socket = io.sockets.sockets.get(socketId);
        if (!socket) continue;
        if (typeof socket.data.ballHandler === "function") {
          socket.data.ballHandler(payload);
        } else {
          socket.emit("ball", payload);
        }
      }
    }
    return;
  }

  if (event === "match") {
    io.to(`match:${matchId}`).emit("matchUpdate", payload.data);
    // Lightweight summary event for Home page match cards (does not mix ball feeds)
    io.to("lobby").emit("matchCardUpdate", payload.data);
  }
  if (event === "commentary") {
    io.to(`match:${matchId}`).emit("commentary", { ...payload, matchId });
  }
  if (event === "chat") {
    io.to(`match:${matchId}`).emit("chat", payload.data);
  }
  if (event === "chatDeleted") {
    io.to(`match:${matchId}`).emit("chatDeleted", payload.data);
  }
  if (event === "inningsSummary") {
    io.to(`match:${matchId}`).emit("inningsSummary", { ...payload.data, matchId });
  }
  if (event === "predictionResult") {
    io.to(`match:${matchId}`).emit("predictionResult", { ...payload.data, matchId });
  }
}

// Backward-compatible helper: called by Redis subscriber for cross-instance native WS events.
// When the Socket.IO Redis adapter is active, do NOT re-emit to Socket.IO here or clients
// would receive duplicate events.
function deliverLocalEvent(event, matchId, payload) {
  deliverLocalNativeEvent(event, matchId, payload);
  if (!ioAdapterAttached) {
    deliverLocalSocketIOEvent(event, matchId, payload);
  }
}

async function emitEvent(event, matchId, payload) {
  if (isRedisEnabled()) {
    // 1. Socket.IO: emit ONCE on originating instance; Redis adapter relays to other instances
    deliverLocalSocketIOEvent(event, matchId, payload);

    // 2. Native /ws: publish via Redis krikbuzz:events so every instance sends to local /ws clients
    const published = await publishEvent(event, matchId, payload);
    if (!published) {
      deliverLocalNativeEvent(event, matchId, payload);
    }
    return;
  }

  deliverLocalNativeEvent(event, matchId, payload);
  deliverLocalSocketIOEvent(event, matchId, payload);
}

// Attaches @socket.io/redis-adapter so Socket.IO rooms (match:<id>, lobby) work across instances
function attachSocketIORedisAdapter(pubClient, subClient) {
  if (!io || !pubClient || !subClient) {
    return false;
  }
  io.adapter(createAdapter(pubClient, subClient));
  ioAdapterAttached = true;
  console.log("Socket.IO Redis adapter attached (rooms: match:<id>, lobby).");
  return true;
}

// Initializes BOTH:
// 1. Native WebSocket endpoint at /ws?matchId=demo&since=10
// 2. Socket.IO server at /socket.io/ for the React frontend
function initSockets(httpServer, allowedOrigin) {
  ioAdapterAttached = false;
  io = new Server(httpServer, {
    cors: {
      origin: allowedOrigin,
      credentials: true,
    },
  });

  io.on("connection", (socket) => {
    let replaying = false;
    let lastSentSeq = 0;
    let liveBuffer = [];
    let currentMatchId = null;

    socket.on("joinMatch", async ({ matchId, since } = {}) => {
      const targetMatchId = String(matchId || "demo").trim();
      const parsedSince = Math.max(0, parseInt(since, 10) || 0);

      if (currentMatchId && currentMatchId !== targetMatchId) {
        socket.leave(`match:${currentMatchId}`);
      }

      currentMatchId = targetMatchId;
      lastSentSeq = parsedSince;
      liveBuffer = [];
      replaying = true;

      // Join room BEFORE querying MongoDB so no live ball is lost during replay
      socket.join(`match:${targetMatchId}`);
      socket.data.ballHandler = (ballMsg) => {
        if (replaying) {
          liveBuffer.push(ballMsg);
          return;
        }
        if (ballMsg.seq > lastSentSeq) {
          lastSentSeq = ballMsg.seq;
          socket.emit("ball", ballMsg);
        }
      };

      try {
        const missedBalls = await Ball.find({
          matchId: targetMatchId,
          seq: { $gt: parsedSince },
        })
          .sort({ seq: 1 })
          .lean();

        for (const ball of missedBalls) {
          if (ball.seq > lastSentSeq) {
            lastSentSeq = ball.seq;
            socket.emit("ball", formatBallMessage(ball));
          }
        }

        liveBuffer.sort((a, b) => a.seq - b.seq);
        for (const liveMsg of liveBuffer) {
          if (liveMsg.seq > lastSentSeq) {
            lastSentSeq = liveMsg.seq;
            socket.emit("ball", liveMsg);
          }
        }
      } catch (error) {
        console.error("Socket.IO replay error:", error.message);
      } finally {
        liveBuffer = [];
        replaying = false;
      }
    });

    socket.on("leaveMatch", (matchId) => {
      const targetMatchId = String(matchId || currentMatchId || "").trim();
      if (targetMatchId) {
        socket.leave(`match:${targetMatchId}`);
      }
      if (currentMatchId === targetMatchId) {
        currentMatchId = null;
      }
    });

    // Lightweight room for Home page live match cards (receives matchCardUpdate only)
    socket.on("joinLobby", () => {
      socket.join("lobby");
    });

    socket.on("leaveLobby", () => {
      socket.leave("lobby");
    });
  });

  // Native WebSocket server (noServer: true avoids conflicting with Socket.IO /socket.io/)
  wss = new WebSocketServer({ noServer: true });

  httpServer.on("upgrade", (request, socket, head) => {
    try {
      const url = new URL(request.url, `http://${request.headers.host || "localhost"}`);
      if (url.pathname !== "/ws") {
        return;
      }

      wss.handleUpgrade(request, socket, head, (ws) => {
        wss.emit("connection", ws, request, url);
      });
    } catch {
      socket.destroy();
    }
  });

  wss.on("connection", async (ws, request, url) => {
    const matchId = (url.searchParams.get("matchId") || "demo").trim();
    const rawSince = url.searchParams.get("since");
    const since = rawSince !== null ? Math.max(0, parseInt(rawSince, 10) || 0) : 0;

    // Step 1: Register client and start buffering BEFORE DB query (prevents missed balls)
    const clientState = {
      ws,
      matchId,
      replaying: true,
      lastSentSeq: since,
      liveBuffer: [],
    };
    addNativeClient(matchId, clientState);

    ws.on("close", () => removeNativeClient(matchId, clientState));
    ws.on("error", () => removeNativeClient(matchId, clientState));

    try {
      // Step 2: Replay stored balls strictly in increasing seq order
      const missedBalls = await Ball.find({
        matchId,
        seq: { $gt: since },
      })
        .sort({ seq: 1 })
        .lean();

      for (const ball of missedBalls) {
        if (ball.seq > clientState.lastSentSeq) {
          clientState.lastSentSeq = ball.seq;
          safeSend(ws, formatBallMessage(ball));
        }
      }

      // Step 3: Flush live balls buffered during replay (ordered, no duplicates)
      clientState.liveBuffer.sort((a, b) => a.seq - b.seq);
      for (const liveMsg of clientState.liveBuffer) {
        if (liveMsg.seq > clientState.lastSentSeq) {
          clientState.lastSentSeq = liveMsg.seq;
          safeSend(ws, liveMsg);
        }
      }
    } catch (error) {
      console.error("Native WebSocket replay error:", error.message);
      safeSend(ws, { type: "error", message: "Failed to replay missed balls" });
    } finally {
      clientState.liveBuffer = [];
      clientState.replaying = false;
    }
  });

  return { io, wss };
}

function closeSockets() {
  return new Promise((resolve) => {
    for (const clients of nativeClientsByMatch.values()) {
      for (const clientState of clients) {
        try {
          clientState.ws.close(1001, "Server shutting down");
        } catch {
          // Ignore close errors
        }
      }
    }
    nativeClientsByMatch.clear();

    const closeWss = () =>
      new Promise((res) => {
        if (!wss) return res();
        wss.close(() => {
          wss = null;
          res();
        });
      });

    const closeIo = () =>
      new Promise((res) => {
        if (!io) return res();
        io.close(() => {
          io = null;
          ioAdapterAttached = false;
          res();
        });
      });

    Promise.all([closeWss(), closeIo()]).then(() => resolve());
  });
}

function broadcastBall(matchId, ballDoc, scoreSnapshot = null) {
  emitEvent("ball", matchId, formatBallMessage(ballDoc, scoreSnapshot));
}

function broadcastCommentaryUpdate(matchId, seq, commentary) {
  emitEvent("commentary", matchId, { type: "commentary", seq, data: { commentary } });
}

function broadcastMatchUpdate(matchId, matchSnapshot) {
  emitEvent("match", matchId, { type: "match", data: matchSnapshot });
}

function broadcastInningsSummary(matchId, summary) {
  emitEvent("inningsSummary", matchId, { type: "inningsSummary", data: summary });
}

function broadcastPredictionResult(matchId, result) {
  emitEvent("predictionResult", matchId, { type: "predictionResult", data: result });
}

function broadcastChatMessage(matchId, chatDoc) {
  emitEvent("chat", matchId, {
    type: "chat",
    data: {
      id: chatDoc._id.toString(),
      matchId: chatDoc.matchId,
      userId: chatDoc.userId.toString(),
      username: chatDoc.username,
      text: chatDoc.text,
      createdAt: chatDoc.createdAt,
    },
  });
}

function broadcastChatDeleted(matchId, messageId) {
  emitEvent("chatDeleted", matchId, {
    type: "chatDeleted",
    data: { id: messageId, matchId },
  });
}

module.exports = {
  initSockets,
  attachSocketIORedisAdapter,
  deliverLocalNativeEvent,
  deliverLocalSocketIOEvent,
  deliverLocalEvent,
  closeSockets,
  broadcastBall,
  broadcastCommentaryUpdate,
  broadcastMatchUpdate,
  broadcastInningsSummary,
  broadcastPredictionResult,
  broadcastChatMessage,
  broadcastChatDeleted,
  formatBallMessage,
};
