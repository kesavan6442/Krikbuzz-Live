const Match = require("../models/Match");
const Ball = require("../models/Ball");
const Chat = require("../models/Chat");
const Prediction = require("../models/Prediction");
const { formatOvers, isLegalDelivery } = require("./ballController");
const { computeChaseStats } = require("./matchController");
const {
  answerMatchQuestion,
  generatePredictionHint,
  generateMatchPulse,
  generateChatRecap,
  generateCoachTip,
} = require("../services/aiService");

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

  const battersAll = Object.values(battingStats).map((b) => ({
    ...b,
    strikeRate: b.balls > 0 ? Number(((b.runs * 100) / b.balls).toFixed(1)) : 0,
  })).sort((a, b) => b.runs - a.runs);

  const bowlersAll = Object.values(bowlingStats).map((bw) => ({
    ...bw,
    overs: formatOvers(bw.legalBalls),
    economy: bw.legalBalls > 0 ? Number(((bw.runsConceded * 6) / bw.legalBalls).toFixed(2)) : 0,
  })).sort((a, b) => b.wickets - a.wickets || a.runsConceded - b.runsConceded);

  // Over-by-over summary for Manhattan bar chart & AI prediction hint
  const overMap = {};
  for (const b of currentInningsBalls) {
    if (!overMap[b.over]) {
      overMap[b.over] = { over: b.over, runs: 0, wickets: 0, legalBalls: 0 };
    }
    overMap[b.over].runs += (Number(b.runs) || 0) + (Number(b.extras) || 0);
    if (b.isWicket) overMap[b.over].wickets += 1;
    if (isLegalDelivery(b.extraType)) overMap[b.over].legalBalls += 1;
  }
  const overSummaries = Object.values(overMap).sort((a, b) => a.over - b.over);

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
    topScorer: battersAll[0] || null,
    batters: battersAll.slice(0, 5),
    allBatters: battersAll,
    topWicketTaker: bowlersAll[0] || null,
    bowlers: bowlersAll.slice(0, 5),
    allBowlers: bowlersAll,
    overSummaries,
    extras,
    recentBalls,
  };
}

// Deterministic ESTIMATED momentum score (0..100 batting edge) from live MongoDB facts.
// During a chase (innings 2), compares real CRR vs RRR and wickets in hand.
function computeMomentum(facts, match = null) {
  const chase = match ? computeChaseStats(match) : null;
  let battingPct = 50;

  if (chase && chase.target !== null) {
    if (chase.runsRequired === 0) {
      battingPct = 100;
    } else if (chase.ballsRemaining === 0 || Number(facts.wickets || 0) >= 10) {
      battingPct = 0;
    } else {
      const rateDiff = Number(facts.runRate || 0) - Number(chase.requiredRunRate || 0);
      const wicketsInHand = Math.max(0, 10 - Number(facts.wickets || 0));
      const rateFactor = Math.max(-35, Math.min(35, rateDiff * 5.2));
      const wicketFactor = (wicketsInHand - 5) * 3.5;
      battingPct = Math.round(Math.min(92, Math.max(8, 50 + rateFactor + wicketFactor)));
    }
  } else {
    const rrFactor = Math.min(25, Math.max(-20, (Number(facts.runRate || 0) - 7.5) * 6));
    const wicketFactor = Math.max(-25, (3 - Number(facts.wickets || 0)) * 5);
    battingPct = Math.round(Math.min(88, Math.max(12, 50 + rrFactor + wicketFactor)));
  }

  const bowlingPct = 100 - battingPct;
  const leader =
    battingPct > 55 ? facts.battingTeam : bowlingPct > 55 ? facts.bowlingTeam : "Even contest";
  return { battingPct, bowlingPct, leader, isEstimate: true };
}

// GET /api/matches/:id/scorecard (full live batting, bowling, and over-by-over stats)
async function getMatchScorecard(req, res) {
  try {
    const match = await Match.findOne({ matchId: req.params.id }).lean();
    if (!match) return res.status(404).json({ error: "Match not found" });

    const balls = await Ball.find({ matchId: req.params.id }).sort({ seq: 1 }).lean();
    const facts = computeMatchFacts(match, balls);
    const momentum = computeMomentum(facts, match);

    return res.status(200).json({
      batters: facts.allBatters,
      bowlers: facts.allBowlers,
      extras: facts.extras,
      overSummaries: facts.overSummaries,
      momentum,
    });
  } catch (error) {
    console.error("getMatchScorecard error:", error.message);
    return res.status(500).json({ error: "Failed to load scorecard" });
  }
}

// GET /api/matches/:id/ai-prediction-hint
async function getPredictionHint(req, res) {
  try {
    const match = await Match.findOne({ matchId: req.params.id }).lean();
    if (!match) return res.status(404).json({ error: "Match not found" });

    const balls = await Ball.find({ matchId: req.params.id }).sort({ seq: 1 }).lean();
    const facts = computeMatchFacts(match, balls);
    const recentOvers = facts.overSummaries.slice(-4);
    const hint = await generatePredictionHint(facts, recentOvers);
    return res.status(200).json(hint);
  } catch (error) {
    console.error("getPredictionHint error:", error.message);
    return res.status(500).json({ error: "Failed to generate prediction hint" });
  }
}

// GET /api/matches/:id/ai-pulse
async function getMatchPulse(req, res) {
  try {
    const match = await Match.findOne({ matchId: req.params.id }).lean();
    if (!match) return res.status(404).json({ error: "Match not found" });

    const balls = await Ball.find({ matchId: req.params.id }).sort({ seq: 1 }).lean();
    const facts = computeMatchFacts(match, balls);
    const chase = computeChaseStats(match);
    const momentum = computeMomentum(facts, match);
    const pulse = await generateMatchPulse({ ...facts, ...chase }, momentum);
    return res.status(200).json({ ...pulse, momentum });
  } catch (error) {
    console.error("getMatchPulse error:", error.message);
    return res.status(500).json({ error: "Failed to generate match pulse" });
  }
}

// GET /api/matches/:id/chat/ai-recap
async function getChatRecap(req, res) {
  try {
    const matchExists = await Match.exists({ matchId: req.params.id });
    if (!matchExists) return res.status(404).json({ error: "Match not found" });

    const messages = await Chat.find({ matchId: req.params.id })
      .sort({ createdAt: -1 })
      .limit(20)
      .lean();
    messages.reverse();
    const recap = await generateChatRecap(messages);
    return res.status(200).json(recap);
  } catch (error) {
    console.error("getChatRecap error:", error.message);
    return res.status(500).json({ error: "Failed to generate chat recap" });
  }
}

// GET /api/matches/:id/ai-coach (requires auth)
async function getCoachTip(req, res) {
  try {
    const match = await Match.findOne({ matchId: req.params.id }).lean();
    if (!match) return res.status(404).json({ error: "Match not found" });

    const [balls, preds] = await Promise.all([
      Ball.find({ matchId: req.params.id }).sort({ seq: 1 }).lean(),
      Prediction.find({ matchId: req.params.id, userId: req.user.id }).lean(),
    ]);
    const facts = computeMatchFacts(match, balls);
    const scored = preds.filter((p) => p.status === "scored");
    const userStats = {
      totalPoints: preds.reduce((s, p) => s + (p.points || 0), 0),
      predictionsCount: preds.length,
      scoredCount: scored.length,
      exactHits: scored.filter((p) => p.points === 10).length,
      closeHits: scored.filter((p) => p.points === 3).length,
      missedHits: scored.filter((p) => p.points === 0).length,
    };
    const tip = await generateCoachTip(userStats, {
      ...facts,
      result: match.result || "",
    });
    return res.status(200).json(tip);
  } catch (error) {
    console.error("getCoachTip error:", error.message);
    return res.status(500).json({ error: "Failed to generate coach tip" });
  }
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

module.exports = {
  askMatch,
  computeMatchFacts,
  computeMomentum,
  getMatchScorecard,
  getPredictionHint,
  getMatchPulse,
  getChatRecap,
  getCoachTip,
};
