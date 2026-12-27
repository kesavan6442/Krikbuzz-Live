const Match = require("../models/Match");
const Ball = require("../models/Ball");
const { formatOvers, isLegalDelivery } = require("./ballController");
const { answerMatchQuestion } = require("../services/aiService");

// Computes accurate match facts directly from MongoDB deliveries.
// MongoDB and backend calculations are the SINGLE source of truth — never the AI.
function computeMatchFacts(match, balls) {
  const battingStats = {};
  const bowlingStats = {};
  const extras = { wides: 0, noballs: 0, byes: 0, legbyes: 0, total: 0 };

  for (const ball of balls) {
    // Only summarize deliveries from the CURRENT innings cycle
    if (ball.innings !== match.innings) continue;
    if (match.inningsStartSeq > 0 && ball.seq <= match.inningsStartSeq) continue;

    // Batting stats
    if (!battingStats[ball.batsman]) {
      battingStats[ball.batsman] = { name: ball.batsman, runs: 0, balls: 0, fours: 0, sixes: 0 };
    }
    battingStats[ball.batsman].runs += Number(ball.runs) || 0;
    if (ball.extraType !== "wide") {
      battingStats[ball.batsman].balls += 1;
    }
    if (ball.runs === 4) battingStats[ball.batsman].fours += 1;
    if (ball.runs === 6) battingStats[ball.batsman].sixes += 1;

    // Bowling stats
    if (!bowlingStats[ball.bowler]) {
      bowlingStats[ball.bowler] = { name: ball.bowler, wickets: 0, runsConceded: 0, legalBalls: 0 };
    }
    if (isLegalDelivery(ball.extraType)) {
      bowlingStats[ball.bowler].legalBalls += 1;
    }
    if (ball.extraType !== "bye" && ball.extraType !== "legbye") {
      bowlingStats[ball.bowler].runsConceded += (Number(ball.runs) || 0) + (Number(ball.extras) || 0);
    }
    if (ball.isWicket && ball.wicketType !== "run out") {
      bowlingStats[ball.bowler].wickets += 1;
    }

    // Extras breakdown
    const extraAmt = Number(ball.extras) || 0;
    if (ball.extraType === "wide") extras.wides += extraAmt;
    if (ball.extraType === "noball") extras.noballs += extraAmt;
    if (ball.extraType === "bye") extras.byes += extraAmt;
    if (ball.extraType === "legbye") extras.legbyes += extraAmt;
    extras.total += extraAmt;
  }

  const batters = Object.values(battingStats).sort((a, b) => b.runs - a.runs);
  const bowlers = Object.values(bowlingStats).sort(
    (a, b) => b.wickets - a.wickets || a.runsConceded - b.runsConceded
  );

  const currentInningsBalls = balls.filter(
    (b) =>
      b.innings === match.innings &&
      !(match.inningsStartSeq > 0 && b.seq <= match.inningsStartSeq)
  );
  const recentBalls = currentInningsBalls.slice(-6).map((b) => ({
    seq: b.seq,
    over: b.over,
    ball: b.ball,
    batsman: b.batsman,
    bowler: b.bowler,
    runs: b.runs,
    extras: b.extras,
    extraType: b.extraType,
    isWicket: b.isWicket,
    commentary: b.commentary,
  }));

  return {
    matchId: match.matchId,
    name: match.name,
    teamA: match.teamA,
    teamB: match.teamB,
    status: match.status,
    venue: match.venue,
    innings: match.innings,
    battingTeam: match.battingTeam,
    bowlingTeam: match.bowlingTeam,
    runs: match.runs,
    wickets: match.wickets,
    overs: formatOvers(match.legalBalls),
    runRate: match.runRate,
    totalDeliveriesRecorded: currentInningsBalls.length,
    topScorer: batters[0] || null,
    batters: batters.slice(0, 5),
    topWicketTaker: bowlers[0] || null,
    bowlers: bowlers.slice(0, 5),
    extras,
    recentBalls,
  };
}

// POST /api/matches/:id/ask
async function askMatch(req, res) {
  try {
    const matchId = req.params.id;
    const rawQuestion = req.body?.question;

    if (!rawQuestion || typeof rawQuestion !== "string" || rawQuestion.trim().length === 0) {
      return res.status(400).json({ error: "Question is required" });
    }

    const question = rawQuestion.trim();
    if (question.length > 300) {
      return res.status(400).json({ error: "Question cannot exceed 300 characters" });
    }

    const match = await Match.findOne({ matchId }).lean();
    if (!match) {
      return res.status(404).json({ error: "Match not found" });
    }

    const balls = await Ball.find({ matchId }).sort({ seq: 1 }).lean();
    const facts = computeMatchFacts(match, balls);
    const result = await answerMatchQuestion(question, facts);

    return res.status(200).json({
      answer: result.answer,
      source: result.source,
    });
  } catch (error) {
    console.error("askMatch error:", error.message);
    return res.status(500).json({ error: "Failed to answer match question" });
  }
}

module.exports = { askMatch, computeMatchFacts };
