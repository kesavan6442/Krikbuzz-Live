const mongoose = require("mongoose");

const matchSchema = new mongoose.Schema({
  // Human-readable match ID used in URLs like /api/matches/demo/balls and /ws?matchId=demo
  matchId: {
    type: String,
    required: true,
    unique: true,
    trim: true,
  },
  name: {
    type: String,
    required: true,
    trim: true,
  },
  teamA: {
    type: String,
    required: true,
    trim: true,
  },
  teamB: {
    type: String,
    required: true,
    trim: true,
  },
  status: {
    type: String,
    enum: ["upcoming", "live", "completed"],
    default: "live",
  },
  venue: {
    type: String,
    default: "Krikbuzz Stadium",
    trim: true,
  },
  format: {
    type: String,
    enum: ["T20", "ODI", "Test"],
    default: "T20",
  },
  // Used for upcoming match schedules (null when live without scheduled time)
  startTime: {
    type: Date,
    default: null,
  },
  // Populated when a match completes (e.g. "India XI won by 12 runs")
  result: {
    type: String,
    default: "",
    trim: true,
  },
  totalOvers: {
    type: Number,
    default: 20,
    min: 1,
  },
  innings: {
    type: Number,
    default: 1,
    min: 1,
    max: 2,
  },
  battingTeam: {
    type: String,
    required: true,
    trim: true,
  },
  bowlingTeam: {
    type: String,
    required: true,
    trim: true,
  },
  runs: {
    type: Number,
    default: 0,
    min: 0,
  },
  wickets: {
    type: Number,
    default: 0,
    min: 0,
    max: 10,
  },
  legalBalls: {
    type: Number,
    default: 0,
    min: 0,
  },
  runRate: {
    type: Number,
    default: 0,
    min: 0,
  },
  // Used atomically with $inc so two server instances never assign the same ball seq
  nextSeq: {
    type: Number,
    default: 0,
    min: 0,
  },
  // Tracks the ball seq where the current innings started so looped demo cycles never mix old balls
  inningsStartSeq: {
    type: Number,
    default: 0,
    min: 0,
  },
  // Incremented when the continuous demo match restarts a new match cycle
  cycle: {
    type: Number,
    default: 1,
    min: 1,
  },
  // Stored when Innings 1 finishes so Innings 2 chase metrics are always real and consistent
  firstInningsScore: {
    type: Number,
    default: null,
    min: 0,
  },
  target: {
    type: Number,
    default: null,
    min: 1,
  },
  // Stores recent AI-generated innings summaries (3 highlights each)
  inningsSummaries: {
    type: [Object],
    default: [],
  },
  // Stores the latest ball snapshot so the scoreboard can render immediately on load
  latestBall: {
    type: Object,
    default: null,
  },
  // Optional lease timestamp so multiple server instances do not double-tick the demo simulator
  simulatorLockUntil: {
    type: Date,
    default: null,
  },
  createdAt: {
    type: Date,
    default: Date.now,
  },
});

module.exports = mongoose.model("Match", matchSchema);
