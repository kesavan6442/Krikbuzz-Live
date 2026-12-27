const mongoose = require("mongoose");

const predictionSchema = new mongoose.Schema({
  userId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: "User",
    required: true,
  },
  matchId: {
    type: String,
    required: true,
    trim: true,
  },
  cycle: {
    type: Number,
    default: 1,
    min: 1,
  },
  innings: {
    type: Number,
    required: true,
    min: 1,
    max: 2,
  },
  over: {
    type: Number,
    required: true,
    min: 1,
  },
  bucket: {
    type: String,
    enum: ["0-5", "6-10", "11+"],
    required: true,
  },
  actualRuns: {
    type: Number,
    default: null,
  },
  points: {
    type: Number,
    default: 0,
  },
  status: {
    type: String,
    enum: ["pending", "scored"],
    default: "pending",
  },
  createdAt: {
    type: Date,
    default: Date.now,
  },
});

// Enforces ONE prediction per user per match cycle, innings, and over even under simultaneous requests
predictionSchema.index(
  { userId: 1, matchId: 1, cycle: 1, innings: 1, over: 1 },
  { unique: true }
);

// Speeds up scoring pending predictions when an over finishes and building leaderboards
predictionSchema.index({ matchId: 1, cycle: 1, innings: 1, over: 1, status: 1 });

module.exports = mongoose.model("Prediction", predictionSchema);
