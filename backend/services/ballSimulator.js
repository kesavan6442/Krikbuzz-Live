const Match = require("../models/Match");
const Ball = require("../models/Ball");
const InningsSummary = require("../models/InningsSummary");
const { calculateUpdatedScore, formatOvers } = require("../controllers/ballController");
const { scoreOverPredictions } = require("../controllers/predictionController");
const { formatMatchResponse } = require("../controllers/matchController");
const {
  buildFallbackCommentary,
  generateBallCommentary,
  generateInningsSummary,
} = require("./aiService");
const { computeMatchFacts } = require("../controllers/askController");
const {
  broadcastBall,
  broadcastCommentaryUpdate,
  broadcastMatchUpdate,
  broadcastInningsSummary,
} = require("../sockets/socketHandler");

const DEMO_MATCH_ID = "demo";
const BATSMEN_A = ["A. Sharma", "V. Patel", "R. Nair", "K. Iyer", "S. Gill", "M. Reddy", "D. Verma", "P. Rao", "T. Singh", "N. Joshi", "H. Kumar"];
const BATSMEN_B = ["J. Roy", "B. Stokes", "L. Wood", "S. Curran", "M. Marsh", "C. Green", "A. Carey", "P. Cummins", "M. Starc", "N. Lyon", "T. Head"];
const BOWLERS_A = ["J. Bumrah", "M. Shami", "R. Ashwin", "A. Patel", "M. Siraj"];
const BOWLERS_B = ["M. Starc", "P. Cummins", "J. Hazlewood", "A. Zampa", "S. Curran"];
const WICKET_TYPES = ["bowled", "caught", "lbw", "run out", "stumped"];

// Independent per-match simulator registry: matchId -> { timer, running, intervalMs }
const simulators = new Map();

// Computes a human-readable match result from actual chase scores
function buildMatchResult(match, finalScore) {
  if (!Number.isFinite(match.target) || match.target <= 0) {
    return "Match completed";
  }
  if (finalScore.runs >= match.target) {
    const wicketsLeft = Math.max(0, 10 - finalScore.wickets);
    return `${match.battingTeam} won by ${wicketsLeft} wicket${wicketsLeft === 1 ? "" : "s"}`;
  }
  const firstRuns = match.target - 1;
  if (finalScore.runs === firstRuns) {
    return "Match tied";
  }
  const margin = firstRuns - finalScore.runs;
  return `${match.bowlingTeam} won by ${margin} run${margin === 1 ? "" : "s"}`;
}

// Picks a realistic random cricket delivery outcome
function generateRandomDelivery(match) {
  const isTeamABatting = match.battingTeam === match.teamA;
  const battingLineup = isTeamABatting ? BATSMEN_A : BATSMEN_B;
  const bowlingAttack = isTeamABatting ? BOWLERS_B : BOWLERS_A;

  const batsman = battingLineup[Math.min(match.wickets, battingLineup.length - 1)];
  const bowler = bowlingAttack[Math.floor(match.legalBalls / 6) % bowlingAttack.length];

  const roll = Math.random();

  if (roll < 0.28) {
    return { batsman, bowler, runs: 0, extras: 0, extraType: null, isWicket: false, wicketType: null };
  }
  if (roll < 0.56) {
    return { batsman, bowler, runs: 1, extras: 0, extraType: null, isWicket: false, wicketType: null };
  }
  if (roll < 0.69) {
    return { batsman, bowler, runs: 2, extras: 0, extraType: null, isWicket: false, wicketType: null };
  }
  if (roll < 0.72) {
    return { batsman, bowler, runs: 3, extras: 0, extraType: null, isWicket: false, wicketType: null };
  }
  if (roll < 0.83) {
    return { batsman, bowler, runs: 4, extras: 0, extraType: null, isWicket: false, wicketType: null };
  }
  if (roll < 0.88) {
    return { batsman, bowler, runs: 6, extras: 0, extraType: null, isWicket: false, wicketType: null };
  }
  if (roll < 0.92) {
    return { batsman, bowler, runs: 0, extras: 1, extraType: "wide", isWicket: false, wicketType: null };
  }
  if (roll < 0.95) {
    const batOffNoBall = Math.random() < 0.35 ? 1 : 0;
    return { batsman, bowler, runs: batOffNoBall, extras: 1, extraType: "noball", isWicket: false, wicketType: null };
  }
  if (roll < 0.965) {
    return { batsman, bowler, runs: 0, extras: 1, extraType: "bye", isWicket: false, wicketType: null };
  }
  if (roll < 0.975) {
    return { batsman, bowler, runs: 0, extras: 1, extraType: "legbye", isWicket: false, wicketType: null };
  }

  const wicketType = WICKET_TYPES[Math.floor(Math.random() * WICKET_TYPES.length)];
  return { batsman, bowler, runs: 0, extras: 0, extraType: null, isWicket: true, wicketType };
}

// Ensures the demo match exists and syncs nextSeq with the highest saved Ball.seq
// so sequence numbers are ALWAYS preserved across server restarts.
async function ensureDemoMatch() {
  let match = await Match.findOne({ matchId: DEMO_MATCH_ID });

  if (!match) {
    match = await Match.create({
      matchId: DEMO_MATCH_ID,
      name: "Krikbuzz Premier League - Live Demo",
      teamA: "India XI",
      teamB: "World XI",
      status: "live",
      venue: "Krikbuzz Arena, Bengaluru",
      totalOvers: 20,
      innings: 1,
      battingTeam: "India XI",
      bowlingTeam: "World XI",
      runs: 0,
      wickets: 0,
      legalBalls: 0,
      runRate: 0,
      nextSeq: 0,
    });
  }

  // Sync nextSeq against the highest ball already persisted in MongoDB
  const lastBall = await Ball.findOne({ matchId: DEMO_MATCH_ID })
    .sort({ seq: -1 })
    .select("seq")
    .lean();

  if (lastBall && lastBall.seq > match.nextSeq) {
    match = await Match.findOneAndUpdate(
      { matchId: DEMO_MATCH_ID, nextSeq: { $lt: lastBall.seq } },
      { $set: { nextSeq: lastBall.seq } },
      { new: true }
    );
  }

  // If demo match already has older cycled balls and inningsStartSeq wasn't set yet,
  // find the exact seq where the current innings began so old balls never block predictions.
  if (match && (!match.inningsStartSeq || match.inningsStartSeq === 0)) {
    const prevOverOne = await Ball.findOne({
      matchId: DEMO_MATCH_ID,
      innings: match.innings,
      over: 1,
      ball: 1,
    })
      .sort({ seq: -1 })
      .select("seq")
      .lean();

    if (prevOverOne && prevOverOne.seq > 1) {
      match = await Match.findOneAndUpdate(
        { matchId: DEMO_MATCH_ID },
        { $set: { inningsStartSeq: prevOverOne.seq - 1 } },
        { new: true }
      );
    }
  }

  // If already in Innings 2 without target saved yet, recover firstInningsScore from real stored data
  if (match && match.innings === 2 && !match.target) {
    const summary = (match.inningsSummaries || []).find(
      (s) => s.innings === 1 && (!s.cycle || s.cycle === (match.cycle || 1))
    );
    let firstScore = null;
    if (summary && typeof summary.score === "string") {
      const parsedRuns = parseInt(summary.score.split("/")[0], 10);
      if (!Number.isNaN(parsedRuns)) firstScore = parsedRuns;
    }
    if (firstScore !== null) {
      match = await Match.findOneAndUpdate(
        { matchId: DEMO_MATCH_ID },
        { $set: { firstInningsScore: firstScore, target: firstScore + 1 } },
        { new: true }
      );
    }
  }

  return match;
}

// Allocates the next strictly increasing sequence number atomically in MongoDB.
// Safe even when multiple Node.js instances run at the same time.
async function allocateNextSeq(matchId) {
  const updated = await Match.findOneAndUpdate(
    { matchId },
    { $inc: { nextSeq: 1 } },
    { new: true }
  );
  if (!updated) {
    throw new Error(`Match not found: ${matchId}`);
  }
  return { seq: updated.nextSeq, match: updated };
}

// G2: Deduplicated async innings summary generator.
// Physically prevents duplicate records & concurrent generation via unique (matchId, cycle, innings) index.
async function generateAndStoreInningsSummary(completedSnapshot) {
  const matchId = completedSnapshot.matchId;
  const cycle = completedSnapshot.cycle || 1;
  const innings = completedSnapshot.innings;

  // Step 1: Atomically claim this (matchId, cycle, innings) summary slot
  let placeholder;
  try {
    placeholder = await InningsSummary.create({
      matchId,
      cycle,
      innings,
      team: completedSnapshot.battingTeam,
      score: `${completedSnapshot.runs}/${completedSnapshot.wickets}`,
      overs: formatOvers(completedSnapshot.legalBalls),
      runRate: completedSnapshot.runRate || 0,
      highlights: [],
      status: "generating",
      source: "pending",
    });
  } catch (err) {
    // Error 11000 = another event/instance already claimed or completed this innings summary
    if (err.code === 11000) {
      return null;
    }
    throw err;
  }

  const pendingPayload = {
    id: placeholder._id.toString(),
    matchId,
    cycle,
    innings,
    team: placeholder.team,
    score: placeholder.score,
    overs: placeholder.overs,
    runRate: placeholder.runRate,
    highlights: [],
    status: "generating",
    source: "pending",
    generatedAt: placeholder.generatedAt,
  };
  broadcastInningsSummary(matchId, pendingPayload);

  // Step 2: Compute verified stats strictly from THIS match's current innings cycle
  const filter = { matchId, innings };
  if (completedSnapshot.inningsStartSeq > 0) {
    filter.seq = { $gt: completedSnapshot.inningsStartSeq };
  }
  const inningsBalls = await Ball.find(filter).sort({ seq: 1 }).lean();
  const facts = computeMatchFacts(completedSnapshot, inningsBalls);
  const aiSummary = await generateInningsSummary(facts);

  // Step 3: Persist final 3 highlights
  const finalDoc = await InningsSummary.findByIdAndUpdate(
    placeholder._id,
    {
      $set: {
        highlights: aiSummary.highlights,
        status: aiSummary.status || (aiSummary.source === "gemini" ? "completed" : "fallback"),
        source: aiSummary.source,
        generatedAt: new Date(),
      },
    },
    { new: true }
  );

  const summaryRecord = {
    id: finalDoc._id.toString(),
    matchId: finalDoc.matchId,
    cycle: finalDoc.cycle,
    innings: finalDoc.innings,
    team: finalDoc.team,
    score: finalDoc.score,
    overs: finalDoc.overs,
    runRate: finalDoc.runRate,
    highlights: finalDoc.highlights,
    status: finalDoc.status,
    source: finalDoc.source,
    generatedAt: finalDoc.generatedAt,
    createdAt: finalDoc.generatedAt,
  };

  // Keep Match.inningsSummaries synced cleanly for existing consumers
  await Match.updateOne(
    { matchId },
    {
      $push: {
        inningsSummaries: {
          $each: [summaryRecord],
          $position: 0,
          $slice: 4,
        },
      },
    }
  );

  broadcastInningsSummary(matchId, summaryRecord);
  return summaryRecord;
}

// Generates, saves, broadcasts, and scores a single delivery for a match.
// Never blocks the live score update while waiting for AI commentary.
async function recordSimulatedBall(matchId) {
  // Atomic sequence allocation prevents duplicate seq across multiple server instances
  const { seq, match } = await allocateNextSeq(matchId);

  const delivery = generateRandomDelivery(match);
  const updatedScore = calculateUpdatedScore(match, delivery);

  // Instant factual commentary so the ball is saved & broadcast with zero AI delay
  const instantCommentary = buildFallbackCommentary({
    ...delivery,
    over: updatedScore.over,
    ball: updatedScore.ball,
  });

  const ballDoc = await Ball.create({
    matchId,
    seq,
    innings: match.innings,
    over: updatedScore.over,
    ball: updatedScore.ball,
    batsman: delivery.batsman,
    bowler: delivery.bowler,
    runs: delivery.runs,
    extras: delivery.extras,
    extraType: delivery.extraType,
    isWicket: delivery.isWicket,
    wicketType: delivery.wicketType,
    commentary: instantCommentary,
  });

  const targetChased =
    match.innings === 2 &&
    Number.isFinite(match.target) &&
    match.target > 0 &&
    updatedScore.runs >= match.target;
  const inningsEnded =
    updatedScore.wickets >= 10 ||
    updatedScore.legalBalls >= match.totalOvers * 6 ||
    targetChased;

  // Build updated match state snapshot
  const updateFields = {
    runs: updatedScore.runs,
    wickets: updatedScore.wickets,
    legalBalls: updatedScore.legalBalls,
    runRate: updatedScore.runRate,
    status: "live",
    latestBall: {
      seq: ballDoc.seq,
      innings: ballDoc.innings,
      over: ballDoc.over,
      ball: ballDoc.ball,
      batsman: ballDoc.batsman,
      bowler: ballDoc.bowler,
      runs: ballDoc.runs,
      extras: ballDoc.extras,
      extraType: ballDoc.extraType,
      isWicket: ballDoc.isWicket,
      wicketType: ballDoc.wicketType,
      commentary: ballDoc.commentary,
    },
  };

  let savedMatch = await Match.findOneAndUpdate(
    { matchId },
    { $set: updateFields },
    { new: true }
  );

  const formattedSnapshot = formatMatchResponse(savedMatch);
  const scoreSnapshot = {
    innings: formattedSnapshot.innings,
    inningsStartSeq: formattedSnapshot.inningsStartSeq,
    battingTeam: formattedSnapshot.battingTeam,
    bowlingTeam: formattedSnapshot.bowlingTeam,
    runs: formattedSnapshot.runs,
    wickets: formattedSnapshot.wickets,
    legalBalls: formattedSnapshot.legalBalls,
    overs: formattedSnapshot.overs,
    runRate: formattedSnapshot.runRate,
    firstInningsScore: formattedSnapshot.firstInningsScore,
    target: formattedSnapshot.target,
    runsRequired: formattedSnapshot.runsRequired,
    ballsRemaining: formattedSnapshot.ballsRemaining,
    requiredRunRate: formattedSnapshot.requiredRunRate,
  };

  // Broadcast live ball IMMEDIATELY (never wait for Gemini)
  broadcastBall(matchId, ballDoc, scoreSnapshot);
  broadcastMatchUpdate(matchId, formattedSnapshot);

  // Score predictions atomically when an over completes or innings ends
  if (updatedScore.overCompleted) {
    await scoreOverPredictions(
      matchId,
      match.innings,
      updatedScore.completedOver,
      match.inningsStartSeq || 0,
      match.cycle || 1
    );
  } else if (inningsEnded) {
    await scoreOverPredictions(
      matchId,
      match.innings,
      updatedScore.over,
      match.inningsStartSeq || 0,
      match.cycle || 1
    );
  }

  // G2: When an innings ends, trigger deduplicated async AI summary generation (never blocks live score)
  if (inningsEnded) {
    const completedSnapshot = {
      ...savedMatch.toObject(),
      inningsStartSeq: match.inningsStartSeq || 0,
    };
    setImmediate(() => {
      generateAndStoreInningsSummary(completedSnapshot).catch((err) => {
        console.warn("Innings summary generation failed:", err.message);
      });
    });
  }

  // Handle innings transition:
  // - "demo" loops indefinitely for evaluation walkthroughs.
  // - Any other match switches to Innings 2, then marks itself "completed" and stops its simulator.
  if (inningsEnded) {
    if (match.innings === 1) {
      savedMatch = await Match.findOneAndUpdate(
        { matchId },
        {
          $set: {
            innings: 2,
            battingTeam: match.teamB,
            bowlingTeam: match.teamA,
            firstInningsScore: updatedScore.runs,
            target: updatedScore.runs + 1,
            runs: 0,
            wickets: 0,
            legalBalls: 0,
            runRate: 0,
            inningsStartSeq: ballDoc.seq,
          },
        },
        { new: true }
      );
    } else if (matchId === DEMO_MATCH_ID) {
      // Restart demo match innings 1 with a new cycle while keeping nextSeq strictly increasing
      savedMatch = await Match.findOneAndUpdate(
        { matchId },
        {
          $set: {
            innings: 1,
            battingTeam: match.teamA,
            bowlingTeam: match.teamB,
            firstInningsScore: null,
            target: null,
            result: "",
            runs: 0,
            wickets: 0,
            legalBalls: 0,
            runRate: 0,
            inningsStartSeq: ballDoc.seq,
          },
          $inc: { cycle: 1 },
        },
        { new: true }
      );
    } else {
      // Complete non-demo match and stop its dedicated simulator loop
      const resultText = buildMatchResult(match, updatedScore);
      savedMatch = await Match.findOneAndUpdate(
        { matchId },
        {
          $set: {
            status: "completed",
            result: resultText,
          },
        },
        { new: true }
      );
      stopMatchSimulator(matchId);
    }
    broadcastMatchUpdate(matchId, formatMatchResponse(savedMatch));
  }

  // Asynchronously generate richer AI commentary if GEMINI_API_KEY is configured.
  // Called ONCE per ball, never blocks live scoreboard updates.
  if (process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY.trim() !== "") {
    setImmediate(async () => {
      try {
        const result = await generateBallCommentary(ballDoc);
        if (result.source === "gemini" && result.commentary) {
          await Ball.updateOne(
            { _id: ballDoc._id },
            { $set: { commentary: result.commentary } }
          );
          await Match.updateOne(
            { matchId, "latestBall.seq": ballDoc.seq },
            { $set: { "latestBall.commentary": result.commentary } }
          );
          broadcastCommentaryUpdate(matchId, ballDoc.seq, result.commentary);
        }
      } catch (err) {
        console.warn("Async AI commentary update skipped:", err.message);
      }
    });
  }

  return {
    ball: {
      seq: ballDoc.seq,
      innings: ballDoc.innings,
      over: ballDoc.over,
      ball: ballDoc.ball,
      batsman: ballDoc.batsman,
      bowler: ballDoc.bowler,
      runs: ballDoc.runs,
      extras: ballDoc.extras,
      extraType: ballDoc.extraType,
      isWicket: ballDoc.isWicket,
      wicketType: ballDoc.wicketType,
      commentary: ballDoc.commentary,
      createdAt: ballDoc.createdAt,
    },
    match: formatMatchResponse(savedMatch),
  };
}

// Acquires a short MongoDB lease so multiple server instances do not double-tick the demo simulator
async function tryAcquireSimulatorLease(matchId, leaseMs) {
  const now = new Date();
  const leaseUntil = new Date(now.getTime() + leaseMs);

  const acquired = await Match.findOneAndUpdate(
    {
      matchId,
      $or: [
        { simulatorLockUntil: null },
        { simulatorLockUntil: { $lt: now } },
      ],
    },
    { $set: { simulatorLockUntil: leaseUntil } },
    { new: true }
  );

  return Boolean(acquired);
}

// Starts an independent simulator loop for a specific matchId.
// Prevents duplicate loops for the same match and refuses to run on completed matches.
async function startMatchSimulator(matchId, customIntervalMs = null) {
  const targetMatchId = String(matchId || "").trim();
  if (!targetMatchId || simulators.has(targetMatchId)) {
    return false;
  }

  const match = await Match.findOne({ matchId: targetMatchId }).lean();
  if (!match || match.status === "completed") {
    return false;
  }

  const intervalMs = Math.max(
    1000,
    parseInt(customIntervalMs ?? process.env.SIMULATOR_INTERVAL_MS, 10) || 3000
  );

  const state = { timer: null, running: false, intervalMs };
  simulators.set(targetMatchId, state);
  console.log(`Starting ball simulator for "${targetMatchId}" (interval: ${intervalMs}ms)`);

  state.timer = setInterval(async () => {
    if (state.running) return;
    state.running = true;

    try {
      const current = await Match.findOne({ matchId: targetMatchId }).select("status").lean();
      if (!current || current.status === "completed") {
        stopMatchSimulator(targetMatchId);
        return;
      }

      const leaseMs = Math.max(800, intervalMs - 250);
      const hasLease = await tryAcquireSimulatorLease(targetMatchId, leaseMs);
      if (!hasLease) return;

      await recordSimulatedBall(targetMatchId);
    } catch (error) {
      console.error(`Simulator tick error (${targetMatchId}):`, error.message);
    } finally {
      state.running = false;
    }
  }, intervalMs);

  return true;
}

function stopMatchSimulator(matchId) {
  const targetMatchId = String(matchId || "").trim();
  const state = simulators.get(targetMatchId);
  if (!state) return false;
  clearInterval(state.timer);
  simulators.delete(targetMatchId);
  return true;
}

function getActiveSimulatorIds() {
  return Array.from(simulators.keys());
}

function stopAllSimulators() {
  for (const [matchId, state] of simulators.entries()) {
    clearInterval(state.timer);
    simulators.delete(matchId);
  }
}

// Preserves existing startup helper for the default always-live "demo" match
async function startDemoSimulator() {
  const enabled = String(process.env.ENABLE_DEMO_SIMULATOR || "true").toLowerCase() !== "false";
  if (!enabled) {
    console.log("Demo ball simulator is disabled by ENABLE_DEMO_SIMULATOR=false");
    return false;
  }

  await ensureDemoMatch();
  return startMatchSimulator(DEMO_MATCH_ID);
}

function stopDemoSimulator() {
  return stopMatchSimulator(DEMO_MATCH_ID);
}

// Admin-only endpoint controller: POST /api/matches/:id/simulate
async function simulateBallEndpoint(req, res) {
  try {
    const matchId = req.params.id;
    const match = await Match.findOne({ matchId }).select("status").lean();
    if (!match) {
      return res.status(404).json({ error: "Match not found" });
    }
    if (match.status === "completed" && matchId !== DEMO_MATCH_ID) {
      return res.status(400).json({ error: "Match is already completed" });
    }

    const result = await recordSimulatedBall(matchId);
    return res.status(201).json(result);
  } catch (error) {
    console.error("simulateBallEndpoint error:", error.message);
    return res.status(500).json({ error: "Failed to simulate delivery" });
  }
}

module.exports = {
  DEMO_MATCH_ID,
  ensureDemoMatch,
  recordSimulatedBall,
  generateAndStoreInningsSummary,
  startMatchSimulator,
  stopMatchSimulator,
  stopAllSimulators,
  getActiveSimulatorIds,
  startDemoSimulator,
  stopDemoSimulator,
  simulateBallEndpoint,
};
