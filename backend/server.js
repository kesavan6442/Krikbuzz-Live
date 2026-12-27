// Load environment variables from backend/.env first so every file can read process.env
require("dotenv").config();

const http = require("http");
const express = require("express");
const cors = require("cors");
const mongoose = require("mongoose");
const connectDB = require("./config/db");
const { initSockets, deliverLocalEvent } = require("./sockets/socketHandler");
const { initRedisPubSub } = require("./services/redisPubSub");
const { ensureDemoMatch, startDemoSimulator } = require("./services/ballSimulator");

// Route files
const authRoutes = require("./routes/authRoutes");
const matchRoutes = require("./routes/matchRoutes");
const predictionRoutes = require("./routes/predictionRoutes");
const chatRoutes = require("./routes/chatRoutes");
const askRoutes = require("./routes/askRoutes");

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

// Required health endpoint
app.get("/api/health", (req, res) => {
  const isDbConnected = mongoose.connection.readyState === 1;

  return res.status(200).json({
    status: "ok",
    service: "krikbuzz-live-backend",
    database: isDbConnected ? "connected" : "disconnected",
    timestamp: new Date().toISOString(),
  });
});

// Mount API routes matching the exact official API contract
app.use("/api/auth", authRoutes);
app.use("/api/matches", matchRoutes);
app.use("/api/matches", predictionRoutes);
app.use("/api/matches", chatRoutes);
app.use("/api/matches", askRoutes);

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

async function startServer() {
  const isConnected = await connectDB();

  initSockets(server, allowedOrigin);
  await initRedisPubSub(({ event, matchId, payload }) => {
    deliverLocalEvent(event, matchId, payload);
  });

  if (isConnected) {
    await ensureDemoMatch();
    await startDemoSimulator();
  } else {
    console.warn("Skipping demo match initialization because MongoDB is not connected.");
  }

  server.listen(PORT, () => {
    console.log(`Krikbuzz Live backend running on http://localhost:${PORT}`);
    console.log(`Health check: http://localhost:${PORT}/api/health`);
    console.log(`Native WebSocket: ws://localhost:${PORT}/ws?matchId=demo&since=0`);
  });
}

if (require.main === module) {
  startServer();
}

module.exports = { app, server, startServer };
