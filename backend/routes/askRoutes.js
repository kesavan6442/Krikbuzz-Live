const express = require("express");
const {
  askMatch,
  getMatchScorecard,
  getPredictionHint,
  getMatchPulse,
  getChatRecap,
  getCoachTip,
} = require("../controllers/askController");
const authMiddleware = require("../middleware/authMiddleware");

const router = express.Router();

router.post("/:id/ask", askMatch);
router.get("/:id/scorecard", getMatchScorecard);
router.get("/:id/ai-prediction-hint", getPredictionHint);
router.get("/:id/ai-pulse", getMatchPulse);
router.get("/:id/chat/ai-recap", getChatRecap);
router.get("/:id/ai-coach", authMiddleware, getCoachTip);

module.exports = router;
