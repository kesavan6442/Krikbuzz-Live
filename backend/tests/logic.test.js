// Unit tests for core cricket scoring, prediction scoring, and fallback moderation logic.
// Run from backend folder with: node --test tests/logic.test.js
const test = require("node:test");
const assert = require("node:assert/strict");

const {
  formatOvers,
  calculateRunRate,
  isLegalDelivery,
  calculateUpdatedScore,
} = require("../controllers/ballController");

const {
  getBucketForRuns,
  calculatePredictionPoints,
} = require("../controllers/predictionController");

const {
  runFallbackModeration,
  buildFallbackInningsHighlights,
} = require("../services/aiService");
const { computeChaseStats } = require("../controllers/matchController");
const { computeMomentum } = require("../controllers/askController");

test("formatOvers uses cricket notation (not decimal division)", () => {
  assert.equal(formatOvers(0), "0.0");
  assert.equal(formatOvers(1), "0.1");
  assert.equal(formatOvers(5), "0.5");
  assert.equal(formatOvers(6), "1.0");
  assert.equal(formatOvers(63), "10.3");
});

test("calculateRunRate computes runs per 6 legal balls", () => {
  assert.equal(calculateRunRate(0, 0), 0);
  assert.equal(calculateRunRate(12, 6), 12);
  assert.equal(calculateRunRate(36, 24), 9);
  assert.equal(calculateRunRate(10, 4), 15);
});

test("isLegalDelivery excludes wides and no-balls, includes byes and leg-byes", () => {
  assert.equal(isLegalDelivery(null), true);
  assert.equal(isLegalDelivery("bye"), true);
  assert.equal(isLegalDelivery("legbye"), true);
  assert.equal(isLegalDelivery("wide"), false);
  assert.equal(isLegalDelivery("noball"), false);
});

test("calculateUpdatedScore handles wides, no-balls, byes, leg-byes, wickets, and over transitions", () => {
  let state = { runs: 0, wickets: 0, legalBalls: 0 };

  // Ball 1: normal 4
  state = calculateUpdatedScore(state, { runs: 4, extras: 0, extraType: null, isWicket: false });
  assert.equal(state.over, 1);
  assert.equal(state.ball, 1);
  assert.equal(state.runs, 4);
  assert.equal(state.legalBalls, 1);
  assert.equal(state.overs, "0.1");
  assert.equal(state.overCompleted, false);

  // Wide: adds 1 run, does NOT increment legalBalls
  state = calculateUpdatedScore(state, { runs: 0, extras: 1, extraType: "wide", isWicket: false });
  assert.equal(state.over, 1);
  assert.equal(state.ball, 2);
  assert.equal(state.runs, 5);
  assert.equal(state.legalBalls, 1);
  assert.equal(state.overs, "0.1");
  assert.equal(state.isLegal, false);

  // No-ball + 2 bat runs: adds 3 runs, does NOT increment legalBalls
  state = calculateUpdatedScore(state, { runs: 2, extras: 1, extraType: "noball", isWicket: false });
  assert.equal(state.runs, 8);
  assert.equal(state.legalBalls, 1);
  assert.equal(state.overs, "0.1");

  // Bye: adds 1 run, DOES increment legalBalls
  state = calculateUpdatedScore(state, { runs: 0, extras: 1, extraType: "bye", isWicket: false });
  assert.equal(state.runs, 9);
  assert.equal(state.legalBalls, 2);
  assert.equal(state.overs, "0.2");

  // Leg-bye: adds 2 runs, DOES increment legalBalls
  state = calculateUpdatedScore(state, { runs: 0, extras: 2, extraType: "legbye", isWicket: false });
  assert.equal(state.runs, 11);
  assert.equal(state.legalBalls, 3);
  assert.equal(state.overs, "0.3");

  // Wicket on 4th legal ball
  state = calculateUpdatedScore(state, { runs: 0, extras: 0, extraType: null, isWicket: true });
  assert.equal(state.wickets, 1);
  assert.equal(state.legalBalls, 4);
  assert.equal(state.overs, "0.4");

  // 5th legal ball
  state = calculateUpdatedScore(state, { runs: 1, extras: 0, extraType: null, isWicket: false });
  assert.equal(state.legalBalls, 5);
  assert.equal(state.overCompleted, false);

  // 6th legal ball completes Over 1
  state = calculateUpdatedScore(state, { runs: 0, extras: 0, extraType: null, isWicket: false });
  assert.equal(state.runs, 12);
  assert.equal(state.legalBalls, 6);
  assert.equal(state.overs, "1.0");
  assert.equal(state.overCompleted, true);
  assert.equal(state.completedOver, 1);
  assert.equal(state.runRate, 12);
});

test("prediction bucket mapping and scoring awards 10 / 3 / 0 points", () => {
  assert.equal(getBucketForRuns(0), "0-5");
  assert.equal(getBucketForRuns(5), "0-5");
  assert.equal(getBucketForRuns(6), "6-10");
  assert.equal(getBucketForRuns(10), "6-10");
  assert.equal(getBucketForRuns(11), "11+");
  assert.equal(getBucketForRuns(22), "11+");

  // Exact match
  assert.equal(calculatePredictionPoints("0-5", 3), 10);
  assert.equal(calculatePredictionPoints("6-10", 8), 10);
  assert.equal(calculatePredictionPoints("11+", 14), 10);

  // Adjacent match
  assert.equal(calculatePredictionPoints("0-5", 7), 3);
  assert.equal(calculatePredictionPoints("6-10", 4), 3);
  assert.equal(calculatePredictionPoints("6-10", 12), 3);
  assert.equal(calculatePredictionPoints("11+", 8), 3);

  // Non-adjacent miss
  assert.equal(calculatePredictionPoints("0-5", 15), 0);
  assert.equal(calculatePredictionPoints("11+", 2), 0);
});

test("fallback moderation blocks abusive and spammy messages without false-positiving cricket talk", () => {
  assert.equal(runFallbackModeration("What a great cover drive!").allowed, true);
  assert.equal(runFallbackModeration("That ball died on the pitch").allowed, true);
  assert.equal(runFallbackModeration("You are an idiot").allowed, false);
  assert.equal(runFallbackModeration("aaaaaaaaaaaaa").allowed, false);
  assert.equal(runFallbackModeration("   ").allowed, false);
});

test("buildFallbackInningsHighlights returns exactly 3 grounded highlights", () => {
  const highlights = buildFallbackInningsHighlights({
    battingTeam: "India XI",
    runs: 165,
    wickets: 6,
    overs: "20.0",
    runRate: 8.25,
    topScorer: { name: "A. Sharma", runs: 54, balls: 32, fours: 6, sixes: 2 },
    topWicketTaker: { name: "M. Starc", wickets: 3, runsConceded: 28 },
    extras: { wides: 4, noballs: 1, byes: 1, legbyes: 2, total: 8 },
  });
  assert.equal(highlights.length, 3);
  assert.ok(highlights[0].includes("A. Sharma"));
  assert.ok(highlights[1].includes("M. Starc"));
  assert.ok(highlights[2].includes("165/6"));
});

test("computeChaseStats computes target, runsRequired, ballsRemaining, and requiredRunRate", () => {
  const inn1 = computeChaseStats({ innings: 1, totalOvers: 20, runs: 50, legalBalls: 30, target: null });
  assert.equal(inn1.target, null);
  assert.equal(inn1.requiredRunRate, null);

  const chase = computeChaseStats({
    innings: 2,
    totalOvers: 20,
    firstInningsScore: 160,
    target: 161,
    runs: 101,
    legalBalls: 90,
  });
  assert.equal(chase.target, 161);
  assert.equal(chase.runsRequired, 60);
  assert.equal(chase.ballsRemaining, 30);
  assert.equal(chase.requiredRunRate, 12);

  const won = computeChaseStats({
    innings: 2,
    totalOvers: 20,
    firstInningsScore: 160,
    target: 161,
    runs: 162,
    legalBalls: 112,
  });
  assert.equal(won.runsRequired, 0);
  assert.equal(won.requiredRunRate, 0);
});

test("computeMomentum favors bowling team when chase RRR far exceeds CRR", () => {
  const m = computeMomentum(
    { battingTeam: "World XI", bowlingTeam: "India XI", runRate: 8.77, wickets: 3 },
    { innings: 2, totalOvers: 20, firstInningsScore: 207, target: 208, runs: 133, legalBalls: 91 }
  );
  assert.equal(m.isEstimate, true);
  assert.ok(m.bowlingPct > m.battingPct, `Expected bowling edge when needing 75 off 29, got ${JSON.stringify(m)}`);
  assert.equal(m.leader, "India XI");
});
