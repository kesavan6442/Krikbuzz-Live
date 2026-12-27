const Match = require("../models/Match");
const InningsSummary = require("../models/InningsSummary");
const { formatOvers } = require("./ballController");

// Pure helper: derives live chase metrics from stored MongoDB match fields.
function computeChaseStats(matchDoc) {
  const isChase = matchDoc.innings === 2 && Number.isFinite(matchDoc.target) && matchDoc.target > 0;
  if (!isChase) {
    return {
      firstInningsScore: null,
      target: null,
      runsRequired: null,
      ballsRemaining: null,
      requiredRunRate: null,
    };
  }

  const totalBalls = (Number(matchDoc.totalOvers) || 20) * 6;
  const ballsRemaining = Math.max(0, totalBalls - (Number(matchDoc.legalBalls) || 0));
  const runsRequired = Math.max(0, matchDoc.target - (Number(matchDoc.runs) || 0));
  const requiredRunRate =
    runsRequired === 0
      ? 0
      : ballsRemaining > 0
      ? Number(((runsRequired * 6) / ballsRemaining).toFixed(2))
      : null;

  return {
    firstInningsScore: Number.isFinite(matchDoc.firstInningsScore)
      ? matchDoc.firstInningsScore
      : matchDoc.target - 1,
    target: matchDoc.target,
    runsRequired,
    ballsRemaining,
    requiredRunRate,
  };
}

// Formats a Match document into a clean API response with cricket overs notation (e.g. "10.3")
function formatMatchResponse(matchDoc) {
  const chase = computeChaseStats(matchDoc);

  return {
    id: matchDoc.matchId,
    matchId: matchDoc.matchId,
    name: matchDoc.name,
    teamA: matchDoc.teamA,
    teamB: matchDoc.teamB,
    status: matchDoc.status,
    venue: matchDoc.venue,
    format: matchDoc.format || "T20",
    startTime: matchDoc.startTime || null,
    result: matchDoc.result || "",
    totalOvers: matchDoc.totalOvers,
    innings: matchDoc.innings,
    battingTeam: matchDoc.battingTeam,
    bowlingTeam: matchDoc.bowlingTeam,
    runs: matchDoc.runs,
    wickets: matchDoc.wickets,
    legalBalls: matchDoc.legalBalls,
    overs: formatOvers(matchDoc.legalBalls),
    runRate: matchDoc.runRate,
    ...chase,
    inningsStartSeq: matchDoc.inningsStartSeq || 0,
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

// GET /api/matches/:id/summaries (persisted G2 AI innings summaries isolated by matchId)
async function getMatchSummaries(req, res) {
  try {
    const matchId = req.params.id;
    const match = await Match.findOne({ matchId }).select("inningsSummaries").lean();
    if (!match) {
      return res.status(404).json({ error: "Match not found" });
    }

    const docs = await InningsSummary.find({ matchId })
      .sort({ cycle: -1, innings: -1, generatedAt: -1 })
      .limit(10)
      .lean();

    if (docs.length > 0) {
      return res.status(200).json({
        summaries: docs.map((d) => ({
          id: d._id.toString(),
          matchId: d.matchId,
          cycle: d.cycle,
          innings: d.innings,
          team: d.team,
          score: d.score,
          overs: d.overs,
          runRate: d.runRate,
          highlights: d.highlights,
          status: d.status,
          source: d.source,
          generatedAt: d.generatedAt,
        })),
      });
    }

    // Backwards-compatible read of pre-existing embedded summaries
    return res.status(200).json({
      summaries: Array.isArray(match.inningsSummaries) ? match.inningsSummaries : [],
    });
  } catch (error) {
    console.error("getMatchSummaries error:", error.message);
    return res.status(500).json({ error: "Failed to fetch innings summaries" });
  }
}

module.exports = {
  computeChaseStats,
  formatMatchResponse,
  getMatches,
  getMatchById,
  getMatchSummaries,
};
