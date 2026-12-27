const Ball = require("../models/Ball");
const Match = require("../models/Match");

// Pure helper: converts legal balls to cricket overs notation (e.g. 63 -> "10.3").
// NEVER uses decimal division.
function formatOvers(legalBalls) {
  const safeBalls = Math.max(0, Number(legalBalls) || 0);
  const completedOvers = Math.floor(safeBalls / 6);
  const ballsInCurrentOver = safeBalls % 6;
  return `${completedOvers}.${ballsInCurrentOver}`;
}

// Pure helper: calculates run rate = totalRuns / (legalBalls / 6)
function calculateRunRate(runs, legalBalls) {
  const safeBalls = Math.max(0, Number(legalBalls) || 0);
  if (safeBalls === 0) return 0;
  return Number(((runs * 6) / safeBalls).toFixed(2));
}

// Pure helper: checks whether a delivery counts as a legal ball in cricket.
// Wides and no-balls do NOT count as legal balls. Byes and leg-byes DO count.
function isLegalDelivery(extraType) {
  return extraType !== "wide" && extraType !== "noball";
}

// Pure helper: applies a single delivery to the current match score state.
// Easy to read, easy to unit test, and handles wides, no-balls, byes, leg-byes, wickets, and over transitions.
function calculateUpdatedScore(currentState, delivery) {
  const batRuns = Math.max(0, Number(delivery.runs) || 0);
  const extraRuns = Math.max(0, Number(delivery.extras) || 0);
  const extraType = delivery.extraType || null;
  const isWicket = Boolean(delivery.isWicket);
  const legal = isLegalDelivery(extraType);

  const prevLegalBalls = Math.max(0, Number(currentState.legalBalls) || 0);
  const over = Math.floor(prevLegalBalls / 6) + 1;
  // Ball slot inside the over (1..6). Illegal deliveries repeat the current ball slot.
  const ball = (prevLegalBalls % 6) + 1;

  const newLegalBalls = legal ? prevLegalBalls + 1 : prevLegalBalls;
  const newRuns = (Number(currentState.runs) || 0) + batRuns + extraRuns;
  const newWickets = Math.min(10, (Number(currentState.wickets) || 0) + (isWicket ? 1 : 0));
  const runRate = calculateRunRate(newRuns, newLegalBalls);

  // True only when a legal ball completes the 6th delivery of an over
  const overCompleted = legal && newLegalBalls % 6 === 0;
  const completedOver = overCompleted ? Math.floor(newLegalBalls / 6) : null;

  return {
    over,
    ball,
    isLegal: legal,
    runs: newRuns,
    wickets: newWickets,
    legalBalls: newLegalBalls,
    overs: formatOvers(newLegalBalls),
    runRate,
    overCompleted,
    completedOver,
  };
}

// GET /api/matches/:id/balls?since=<seq>
async function getMatchBalls(req, res) {
  try {
    const matchId = req.params.id;
    const rawSince = req.query.since;
    const since = rawSince !== undefined ? parseInt(rawSince, 10) : 0;

    if (Number.isNaN(since) || since < 0) {
      return res.status(400).json({ error: "Query parameter 'since' must be a non-negative integer" });
    }

    const matchExists = await Match.exists({ matchId });
    if (!matchExists) {
      return res.status(404).json({ error: "Match not found" });
    }

    const balls = await Ball.find({
      matchId,
      seq: { $gt: since },
    })
      .sort({ seq: 1 })
      .select("-_id -__v")
      .lean();

    return res.status(200).json({ balls });
  } catch (error) {
    console.error("getMatchBalls error:", error.message);
    return res.status(500).json({ error: "Failed to fetch match balls" });
  }
}

module.exports = {
  formatOvers,
  calculateRunRate,
  isLegalDelivery,
  calculateUpdatedScore,
  getMatchBalls,
};
