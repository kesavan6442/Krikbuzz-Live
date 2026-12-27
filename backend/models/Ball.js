const mongoose = require("mongoose");

const ballSchema = new mongoose.Schema({
  matchId: {
    type: String,
    required: true,
    trim: true,
  },
  seq: {
    type: Number,
    required: true,
    min: 1,
  },
  innings: {
    type: Number,
    required: true,
    min: 1,
    max: 2,
  },
  // Over number starting from 1 (example: over 1 has legal balls 1..6)
  over: {
    type: Number,
    required: true,
    min: 1,
  },
  // Ball number within the over (1..6 for legal balls; repeats current count on wides/no-balls)
  ball: {
    type: Number,
    required: true,
    min: 1,
  },
  batsman: {
    type: String,
    required: true,
    trim: true,
  },
  bowler: {
    type: String,
    required: true,
    trim: true,
  },
  // Runs scored off the bat (0 on wide, bye, or legbye)
  runs: {
    type: Number,
    default: 0,
    min: 0,
  },
  // Extra runs added to team score (wide, noball, bye, or legbye)
  extras: {
    type: Number,
    default: 0,
    min: 0,
  },
  extraType: {
    type: String,
    enum: [null, "wide", "noball", "bye", "legbye"],
    default: null,
  },
  isWicket: {
    type: Boolean,
    default: false,
  },
  wicketType: {
    type: String,
    enum: [null, "bowled", "caught", "lbw", "run out", "stumped"],
    default: null,
  },
  commentary: {
    type: String,
    default: "",
  },
  createdAt: {
    type: Date,
    default: Date.now,
  },
});

// Guarantees strictly unique sequence numbers per match and speeds up ?since=<seq> queries
ballSchema.index({ matchId: 1, seq: 1 }, { unique: true });
// Speeds up prediction scoring and per-over summaries
ballSchema.index({ matchId: 1, innings: 1, over: 1 });

module.exports = mongoose.model("Ball", ballSchema);
