// Optional seed script to populate sample Live, Upcoming, and Completed matches in MongoDB.
// Usage (from backend folder): node scripts/seedMatches.js
require("dotenv").config();
const mongoose = require("mongoose");
const connectDB = require("../config/db");
const Match = require("../models/Match");

const SAMPLE_MATCHES = [
  {
    matchId: "ipl-classic-2026",
    name: "Premier League Qualifier 1",
    teamA: "Chennai Kings",
    teamB: "Mumbai Titans",
    status: "upcoming",
    venue: "M. A. Chidambaram Stadium, Chennai",
    format: "T20",
    totalOvers: 20,
    innings: 1,
    battingTeam: "Chennai Kings",
    bowlingTeam: "Mumbai Titans",
    runs: 0,
    wickets: 0,
    legalBalls: 0,
    runRate: 0,
    startTime: new Date(Date.now() + 3 * 60 * 60 * 1000),
    result: "",
  },
  {
    matchId: "odi-series-2026",
    name: "Champions ODI Series - Match 2",
    teamA: "India XI",
    teamB: "Australia XI",
    status: "upcoming",
    venue: "Wankhede Stadium, Mumbai",
    format: "ODI",
    totalOvers: 50,
    innings: 1,
    battingTeam: "India XI",
    bowlingTeam: "Australia XI",
    runs: 0,
    wickets: 0,
    legalBalls: 0,
    runRate: 0,
    startTime: new Date(Date.now() + 26 * 60 * 60 * 1000),
    result: "",
  },
  {
    matchId: "legends-final-2026",
    name: "Krikbuzz Cup Final",
    teamA: "Royal Challengers",
    teamB: "Eastern Eagles",
    status: "completed",
    venue: "Eden Gardens, Kolkata",
    format: "T20",
    totalOvers: 20,
    innings: 2,
    battingTeam: "Eastern Eagles",
    bowlingTeam: "Royal Challengers",
    firstInningsScore: 174,
    target: 175,
    runs: 178,
    wickets: 6,
    legalBalls: 117,
    runRate: 9.13,
    result: "Eastern Eagles won by 4 wickets",
  },
];

async function seedMatches() {
  const connected = await connectDB();
  if (!connected) process.exit(1);

  for (const data of SAMPLE_MATCHES) {
    await Match.updateOne(
      { matchId: data.matchId },
      { $setOnInsert: data },
      { upsert: true }
    );
    console.log(`Ensured match: ${data.matchId} (${data.status})`);
  }

  await mongoose.disconnect();
}

seedMatches().catch((err) => {
  console.error("Failed to seed matches:", err.message);
  process.exit(1);
});
