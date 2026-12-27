const Match = require("../models/Match");
const Ball = require("../models/Ball");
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

let simulatorTimer = null;
let isTickRunning = false;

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

  const inningsEnded =
    updatedScore.wickets >= 10 || updatedScore.legalBalls >= match.totalOvers * 6;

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

  const scoreSnapshot = {
    innings: savedMatch.innings,
    battingTeam: savedMatch.battingTeam,
    bowlingTeam: savedMatch.bowlingTeam,
    runs: savedMatch.runs,
    wickets: savedMatch.wickets,
    legalBalls: savedMatch.legalBalls,
    overs: formatOvers(savedMatch.legalBalls),
    runRate: savedMatch.runRate,
  };

  // Broadcast live ball IMMEDIATELY (never wait for Gemini)
  broadcastBall(matchId, ballDoc, scoreSnapshot);
  broadcastMatchUpdate(matchId, formatMatchResponse(savedMatch));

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

  // G2: When an innings ends, generate and save an AI summary with 3 grounded highlights
  if (inningsEnded) {
    const completedSnapshot = {
      ...savedMatch.toObject(),
      inningsStartSeq: match.inningsStartSeq || 0,
    };
    setImmediate(async () => {
      try {
        const filter = { matchId, innings: completedSnapshot.innings };
        if (completedSnapshot.inningsStartSeq > 0) {
          filter.seq = { $gt: completedSnapshot.inningsStartSeq };
        }
        const inningsBalls = await Ball.find(filter).sort({ seq: 1 }).lean();
        const facts = computeMatchFacts(completedSnapshot, inningsBalls);
        const aiSummary = await generateInningsSummary(facts);

        const summaryRecord = {
          cycle: completedSnapshot.cycle || 1,
          innings: completedSnapshot.innings,
          team: completedSnapshot.battingTeam,
          score: `${completedSnapshot.runs}/${completedSnapshot.wickets}`,
          overs: formatOvers(completedSnapshot.legalBalls),
          highlights: aiSummary.highlights,
          source: aiSummary.source,
          createdAt: new Date().toISOString(),
        };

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
      } catch (err) {
        console.warn("Innings summary generation failed:", err.message);
      }
    });
  }

  // Handle innings transition so the demo simulator continues indefinitely
  if (inningsEnded && matchId === DEMO_MATCH_ID) {
    if (match.innings === 1) {
      savedMatch = await Match.findOneAndUpdate(
        { matchId },
        {
          $set: {
            innings: 2,
            battingTeam: match.teamB,
            bowlingTeam: match.teamA,
            runs: 0,
            wickets: 0,
            legalBalls: 0,
            runRate: 0,
            inningsStartSeq: ballDoc.seq,
          },
        },
        { new: true }
      );
    } else {
      // Restart demo match innings 1 with a new cycle while keeping nextSeq strictly increasing
      savedMatch = await Match.findOneAndUpdate(
        { matchId },
        {
          $set: {
            innings: 1,
            battingTeam: match.teamA,
            bowlingTeam: match.teamB,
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

// Starts the automatic continuous ball simulator for the "demo" match.
// Guarded so it can never be started twice inside the same process.
async function startDemoSimulator() {
  if (simulatorTimer) {
    return;
  }

  const enabled = String(process.env.ENABLE_DEMO_SIMULATOR || "true").toLowerCase() !== "false";
  if (!enabled) {
    console.log("Demo ball simulator is disabled by ENABLE_DEMO_SIMULATOR=false");
    return;
  }

  await ensureDemoMatch();

  const intervalMs = Math.max(1000, parseInt(process.env.SIMULATOR_INTERVAL_MS, 10) || 3000);
  console.log(`Starting demo ball simulator (interval: ${intervalMs}ms)`);

  simulatorTimer = setInterval(async () => {
    if (isTickRunning) return;
    isTickRunning = true;

    try {
      // Leave a small safety margin so the lease expires just before the next tick
      const leaseMs = Math.max(800, intervalMs - 250);
      const hasLease = await tryAcquireSimulatorLease(DEMO_MATCH_ID, leaseMs);
      if (!hasLease) {
        return;
      }

      await recordSimulatedBall(DEMO_MATCH_ID);
    } catch (error) {
      console.error("Demo simulator tick error:", error.message);
    } finally {
      isTickRunning = false;
    }
  }, intervalMs);
}

function stopDemoSimulator() {
  if (simulatorTimer) {
    clearInterval(simulatorTimer);
    simulatorTimer = null;
  }
}

// Admin-only endpoint controller: POST /api/matches/:id/simulate
async function simulateBallEndpoint(req, res) {
  try {
    const matchId = req.params.id;
    const matchExists = await Match.exists({ matchId });
    if (!matchExists) {
      return res.status(404).json({ error: "Match not found" });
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
  startDemoSimulator,
  stopDemoSimulator,
  simulateBallEndpoint,
};
