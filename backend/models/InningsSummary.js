const mongoose = require("mongoose");

const inningsSummarySchema = new mongoose.Schema({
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
  team: {
    type: String,
    required: true,
    trim: true,
  },
  score: {
    type: String,
    default: "0/0",
  },
  overs: {
    type: String,
    default: "0.0",
  },
  runRate: {
    type: Number,
    default: 0,
  },
  // Strictly 3 highlights: [batting, bowling, key moment/turning point]
  highlights: {
    type: [String],
    default: [],
  },
  status: {
    type: String,
    enum: ["generating", "completed", "fallback"],
    default: "generating",
  },
  source: {
    type: String,
    enum: ["pending", "gemini", "fallback"],
    default: "pending",
  },
  generatedAt: {
    type: Date,
    default: Date.now,
  },
});

// Physically prevents duplicate summaries for the same match, cycle, and innings
inningsSummarySchema.index({ matchId: 1, cycle: 1, innings: 1 }, { unique: true });

module.exports = mongoose.model("InningsSummary", inningsSummarySchema);
