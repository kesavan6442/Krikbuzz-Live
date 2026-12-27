const express = require("express");
const { getMatches, getMatchById, getMatchSummaries } = require("../controllers/matchController");
const { getMatchBalls } = require("../controllers/ballController");
const { simulateBallEndpoint } = require("../services/ballSimulator");
const authMiddleware = require("../middleware/authMiddleware");
const adminMiddleware = require("../middleware/adminMiddleware");

const router = express.Router();

router.get("/", getMatches);
router.get("/:id", getMatchById);
router.get("/:id/balls", getMatchBalls);
router.get("/:id/summaries", getMatchSummaries);

// Admin-only endpoint to trigger one simulated delivery manually
router.post("/:id/simulate", authMiddleware, adminMiddleware, simulateBallEndpoint);

module.exports = router;
