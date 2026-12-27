const Ball = require("../models/Ball");
const Match = require("../models/Match");
const Prediction = require("../models/Prediction");
const { broadcastPredictionResult } = require("../sockets/socketHandler");

const VALID_BUCKETS = ["0-5", "6-10", "11+"];

// Pure helper: maps total runs scored in an over to the official prediction bucket
function getBucketForRuns(totalRuns) {
  if (totalRuns <= 5) return "0-5";
  if (totalRuns <= 10) return "6-10";
  return "11+";
}

// Pure helper: calculates prediction points.
// Exact bucket -> 10 points
// Adjacent bucket -> 3 points
// Otherwise -> 0 points
function calculatePredictionPoints(predictedBucket, actualRuns) {
  const actualBucket = getBucketForRuns(actualRuns);
  if (predictedBucket === actualBucket) {
    return 10;
  }

  const predictedIndex = VALID_BUCKETS.indexOf(predictedBucket);
  const actualIndex = VALID_BUCKETS.indexOf(actualBucket);

  if (predictedIndex === -1 || actualIndex === -1) {
    return 0;
  }

  if (Math.abs(predictedIndex - actualIndex) === 1) {
    return 3;
  }

  return 0;
}

// Atomically scores all PENDING predictions for a completed over.
// Uses findOneAndUpdate with { status: "pending" } so simultaneous calls can NEVER double-score.
async function scoreOverPredictions(matchId, innings, over, inningsStartSeq = 0, cycle = 1) {
  try {
    const ballFilter = { matchId, innings, over };
    if (inningsStartSeq > 0) {
      ballFilter.seq = { $gt: inningsStartSeq };
    }
    const overBalls = await Ball.find(ballFilter).lean();
    if (overBalls.length === 0) {
      return { scoredCount: 0, actualRuns: 0 };
    }

    let actualRuns = 0;
    for (const ball of overBalls) {
      actualRuns += (Number(ball.runs) || 0) + (Number(ball.extras) || 0);
    }

    const pendingPredictions = await Prediction.find({
      matchId,
      cycle,
      innings,
      over,
      status: "pending",
    })
      .select("_id userId bucket")
      .lean();

    let scoredCount = 0;
    for (const pred of pendingPredictions) {
      const points = calculatePredictionPoints(pred.bucket, actualRuns);

      // Atomic transition: only succeeds if status is still "pending"
      const updated = await Prediction.findOneAndUpdate(
        { _id: pred._id, status: "pending" },
        {
          $set: {
            actualRuns,
            points,
            status: "scored",
          },
        },
        { new: true }
      );

      if (updated) {
        scoredCount += 1;
        const outcome = points === 10 ? "exact" : points === 3 ? "adjacent" : "miss";
        // Notify connected fans instantly so the predictor immediately sees Won / Close / Missed
        broadcastPredictionResult(matchId, {
          userId: pred.userId.toString(),
          matchId,
          cycle,
          innings,
          over,
          bucket: pred.bucket,
          actualBucket: getBucketForRuns(actualRuns),
          actualRuns,
          points,
          outcome,
        });
      }
    }

    return { scoredCount, actualRuns };
  } catch (error) {
    console.error("scoreOverPredictions error:", error.message);
    return { scoredCount: 0, actualRuns: 0 };
  }
}

// POST /api/matches/:id/predictions (requires auth)
async function submitPrediction(req, res) {
  try {
    const matchId = req.params.id;
    const { innings, over, bucket } = req.body;

    const parsedInnings = parseInt(innings, 10);
    const parsedOver = parseInt(over, 10);

    if (![1, 2].includes(parsedInnings)) {
      return res.status(400).json({ error: "Innings must be 1 or 2" });
    }

    if (Number.isNaN(parsedOver) || parsedOver < 1) {
      return res.status(400).json({ error: "Over must be a positive integer" });
    }

    if (!VALID_BUCKETS.includes(bucket)) {
      return res.status(400).json({ error: "Bucket must be one of: 0-5, 6-10, 11+" });
    }

    const match = await Match.findOne({ matchId }).lean();
    if (!match) {
      return res.status(404).json({ error: "Match not found" });
    }

    if (parsedOver > match.totalOvers) {
      return res.status(400).json({
        error: `Over cannot exceed total match overs (${match.totalOvers})`,
      });
    }

    // Lock check 1: reject predictions for a previous innings
    if (parsedInnings < match.innings) {
      return res.status(400).json({
        error: "Predictions are closed for a completed innings",
      });
    }

    // Lock check 2: reject if the over has already started in the CURRENT innings cycle
    if (parsedInnings === match.innings) {
      const overStartLegalBall = (parsedOver - 1) * 6;
      const ballQuery = {
        matchId,
        innings: parsedInnings,
        over: parsedOver,
      };
      if (match.inningsStartSeq > 0) {
        ballQuery.seq = { $gt: match.inningsStartSeq };
      }
      const ballAlreadyBowled = await Ball.exists(ballQuery);

      if (ballAlreadyBowled || match.legalBalls > overStartLegalBall) {
        return res.status(400).json({
          error: `Predictions are closed because over ${parsedOver} has already started`,
        });
      }
    }

    // Create prediction; MongoDB unique index guarantees one prediction per user per cycle+innings+over
    const prediction = await Prediction.create({
      userId: req.user.id,
      matchId,
      cycle: match.cycle || 1,
      innings: parsedInnings,
      over: parsedOver,
      bucket,
      points: 0,
      status: "pending",
    });

    return res.status(201).json({
      prediction: {
        id: prediction._id.toString(),
        matchId: prediction.matchId,
        innings: prediction.innings,
        over: prediction.over,
        bucket: prediction.bucket,
        points: prediction.points,
        status: prediction.status,
        createdAt: prediction.createdAt,
      },
    });
  } catch (error) {
    // Handle MongoDB duplicate key error from concurrent or repeated submissions
    if (error.code === 11000) {
      return res.status(409).json({
        error: "You have already submitted a prediction for this innings and over",
      });
    }
    console.error("submitPrediction error:", error.message);
    return res.status(500).json({ error: "Failed to submit prediction" });
  }
}

// GET /api/matches/:id/predictions/me (requires auth — helper for UI to show user's predictions)
async function getMyPredictions(req, res) {
  try {
    const matchId = req.params.id;
    const predictions = await Prediction.find({
      matchId,
      userId: req.user.id,
    })
      .sort({ innings: -1, over: -1 })
      .lean();

    return res.status(200).json({
      predictions: predictions.map((p) => ({
        id: p._id.toString(),
        matchId: p.matchId,
        innings: p.innings,
        over: p.over,
        bucket: p.bucket,
        actualRuns: p.actualRuns,
        points: p.points,
        status: p.status,
        createdAt: p.createdAt,
      })),
    });
  } catch (error) {
    console.error("getMyPredictions error:", error.message);
    return res.status(500).json({ error: "Failed to fetch predictions" });
  }
}

// GET /api/matches/:id/leaderboard
async function getLeaderboard(req, res) {
  try {
    const matchId = req.params.id;
    const matchExists = await Match.exists({ matchId });
    if (!matchExists) {
      return res.status(404).json({ error: "Match not found" });
    }

    const rows = await Prediction.aggregate([
      { $match: { matchId } },
      {
        $group: {
          _id: "$userId",
          totalPoints: { $sum: "$points" },
          predictionsCount: { $sum: 1 },
          scoredCount: {
            $sum: { $cond: [{ $eq: ["$status", "scored"] }, 1, 0] },
          },
        },
      },
      { $sort: { totalPoints: -1, scoredCount: -1 } },
      {
        $lookup: {
          from: "users",
          localField: "_id",
          foreignField: "_id",
          as: "user",
        },
      },
      { $unwind: "$user" },
      {
        $project: {
          _id: 0,
          userId: { $toString: "$user._id" },
          name: "$user.name",
          totalPoints: 1,
          predictionsCount: 1,
          scoredCount: 1,
        },
      },
    ]);

    // Assign standard competition ranking (ties share rank)
    let currentRank = 1;
    const leaderboard = rows.map((row, index) => {
      if (index > 0 && row.totalPoints < rows[index - 1].totalPoints) {
        currentRank = index + 1;
      }
      return {
        rank: currentRank,
        userId: row.userId,
        name: row.name,
        totalPoints: row.totalPoints,
        predictionsCount: row.predictionsCount,
        scoredCount: row.scoredCount,
      };
    });

    return res.status(200).json({ leaderboard });
  } catch (error) {
    console.error("getLeaderboard error:", error.message);
    return res.status(500).json({ error: "Failed to fetch leaderboard" });
  }
}

module.exports = {
  VALID_BUCKETS,
  getBucketForRuns,
  calculatePredictionPoints,
  scoreOverPredictions,
  submitPrediction,
  getMyPredictions,
  getLeaderboard,
};
