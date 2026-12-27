const Match = require("../models/Match");
const { formatOvers } = require("./ballController");

// Formats a Match document into a clean API response with cricket overs notation (e.g. "10.3")
function formatMatchResponse(matchDoc) {
  return {
    id: matchDoc.matchId,
    matchId: matchDoc.matchId,
    name: matchDoc.name,
    teamA: matchDoc.teamA,
    teamB: matchDoc.teamB,
    status: matchDoc.status,
    venue: matchDoc.venue,
    totalOvers: matchDoc.totalOvers,
    innings: matchDoc.innings,
    battingTeam: matchDoc.battingTeam,
    bowlingTeam: matchDoc.bowlingTeam,
    runs: matchDoc.runs,
    wickets: matchDoc.wickets,
    legalBalls: matchDoc.legalBalls,
    overs: formatOvers(matchDoc.legalBalls),
    runRate: matchDoc.runRate,
    nextSeq: matchDoc.nextSeq,
    cycle: matchDoc.cycle || 1,
    latestBall: matchDoc.latestBall || null,
    inningsSummaries: Array.isArray(matchDoc.inningsSummaries)
      ? matchDoc.inningsSummaries
      : [],
    createdAt: matchDoc.createdAt,
  };
}

// GET /api/matches
async function getMatches(req, res) {
  try {
    const matches = await Match.find().sort({ createdAt: 1 }).lean();
    return res.status(200).json({
      matches: matches.map(formatMatchResponse),
    });
  } catch (error) {
    console.error("getMatches error:", error.message);
    return res.status(500).json({ error: "Failed to fetch matches" });
  }
}

// GET /api/matches/:id
async function getMatchById(req, res) {
  try {
    const match = await Match.findOne({ matchId: req.params.id }).lean();
    if (!match) {
      return res.status(404).json({ error: "Match not found" });
    }
    return res.status(200).json({
      match: formatMatchResponse(match),
    });
  } catch (error) {
    console.error("getMatchById error:", error.message);
    return res.status(500).json({ error: "Failed to fetch match details" });
  }
}

module.exports = {
  formatMatchResponse,
  getMatches,
  getMatchById,
};
