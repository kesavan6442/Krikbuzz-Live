// Load environment variables from backend/.env first so every file can read process.env
require("dotenv").config();

const http = require("http");
const express = require("express");
const cors = require("cors");
const mongoose = require("mongoose");
const connectDB = require("./config/db");
const {
  initSockets,
  attachSocketIORedisAdapter,
  deliverLocalNativeEvent,
  closeSockets,
} = require("./sockets/socketHandler");
const {
  initRedisPubSub,
  getRedisStatus,
  getRedisClients,
  getInstanceId,
  closeRedisPubSub,
} = require("./services/redisPubSub");
const {
  ensureDemoMatch,
  startDemoSimulator,
  stopAllSimulators,
} = require("./services/ballSimulator");

// Route files
const authRoutes = require("./routes/authRoutes");
const matchRoutes = require("./routes/matchRoutes");
const predictionRoutes = require("./routes/predictionRoutes");
const chatRoutes = require("./routes/chatRoutes");
const askRoutes = require("./routes/askRoutes");
const adminRoutes = require("./routes/adminRoutes");

const app = express();

// Allow requests from the React frontend (configured in .env)
const allowedOrigin = process.env.FRONTEND_URL || "http://localhost:5173";
app.use(
  cors({
    origin: allowedOrigin,
    credentials: true,
  })
);

// Parse incoming JSON request bodies
app.use(express.json());

// Required health endpoint (keeps exact status: "ok" contract)
app.get("/api/health", (req, res) => {
  const isDbConnected = mongoose.connection.readyState === 1;

  return res.status(200).json({
    status: "ok",
    service: "krikbuzz-live-backend",
    instanceId: getInstanceId(),
    database: isDbConnected ? "connected" : "disconnected",
    redis: getRedisStatus(),
    timestamp: new Date().toISOString(),
  });
});

// Mount API routes matching the exact official API contract
app.use("/api/auth", authRoutes);
app.use("/api/matches", matchRoutes);
app.use("/api/matches", predictionRoutes);
app.use("/api/matches", chatRoutes);
app.use("/api/matches", askRoutes);
app.use("/api/admin", adminRoutes);

// Handle unknown routes with clean JSON
app.use((req, res) => {
  return res.status(404).json({ error: "Route not found" });
});

// Global error handler: avoids leaking internal stack traces to clients
app.use((err, req, res, next) => {
  console.error("Unexpected server error:", err.message);
  return res.status(500).json({ error: "Internal server error" });
});

// Wrap Express in Node's HTTP server so Socket.IO and native WebSocket (/ws) share one port
const server = http.createServer(app);
const PORT = process.env.PORT || 5000;

let isShuttingDown = false;

async function gracefulShutdown(signal) {
  if (isShuttingDown) return;
  isShuttingDown = true;
  console.log(`\nReceived ${signal}. Shutting down Krikbuzz Live gracefully...`);

  // Force exit after 10s in case a keep-alive connection refuses to close
  const forceExitTimer = setTimeout(() => {
    console.warn("Forced shutdown after timeout.");
    process.exit(1);
  }, 10000);
  forceExitTimer.unref();

  try {
    stopAllSimulators();
    await closeSockets();

    if (server.listening) {
      await new Promise((resolve) => server.close(resolve));
    }

    await closeRedisPubSub();

    if (mongoose.connection.readyState !== 0) {
      await mongoose.disconnect();
    }

    console.log("Graceful shutdown complete.");
    clearTimeout(forceExitTimer);
    process.exit(0);
  } catch (error) {
    console.error("Error during graceful shutdown:", error.message);
    clearTimeout(forceExitTimer);
    process.exit(1);
  }
}

async function startServer() {
  const isConnected = await connectDB();

  initSockets(server, allowedOrigin);

  // G1: Connect optional Redis Pub/Sub for multi-instance WebSocket scaling.
  // - Native /ws events arrive via krikbuzz:events -> deliverLocalNativeEvent()
  // - Socket.IO rooms (match:<id>, lobby) sync via @socket.io/redis-adapter
  const redisConnected = await initRedisPubSub(({ event, matchId, payload }) => {
    deliverLocalNativeEvent(event, matchId, payload);
  });

  if (redisConnected) {
    const clients = getRedisClients();
    if (clients) {
      attachSocketIORedisAdapter(clients.publisher, clients.ioSubscriber);
    }
  }

  if (isConnected) {
    await ensureDemoMatch();
    await startDemoSimulator();
  } else {
    console.warn("Skipping demo match initialization because MongoDB is not connected.");
  }

  server.listen(PORT, () => {
    console.log(`Krikbuzz Live backend running on http://localhost:${PORT}`);
    console.log(`Instance ID: ${getInstanceId()} | Redis: ${getRedisStatus()}`);
    console.log(`Health check: http://localhost:${PORT}/api/health`);
    console.log(`Native WebSocket: ws://localhost:${PORT}/ws?matchId=demo&since=0`);
  });
}

if (require.main === module) {
  process.on("SIGINT", () => gracefulShutdown("SIGINT"));
  process.on("SIGTERM", () => gracefulShutdown("SIGTERM"));
  startServer();
}

module.exports = { app, server, startServer, gracefulShutdown };
