const express = require("express");
const {
  submitPrediction,
  getMyPredictions,
  getLeaderboard,
} = require("../controllers/predictionController");
const authMiddleware = require("../middleware/authMiddleware");

const router = express.Router();

router.post("/:id/predictions", authMiddleware, submitPrediction);
router.get("/:id/predictions/me", authMiddleware, getMyPredictions);
router.get("/:id/leaderboard", getLeaderboard);

module.exports = router;
