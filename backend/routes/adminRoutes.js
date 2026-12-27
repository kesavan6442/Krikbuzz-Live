const express = require("express");
const authMiddleware = require("../middleware/authMiddleware");
const adminMiddleware = require("../middleware/adminMiddleware");
const {
  getAdminOverview,
  listAdminMatches,
  createMatch,
  updateMatch,
  startSimulatorAdmin,
  stopSimulatorAdmin,
  listUsers,
  updateUserRole,
  listAdminChat,
  deleteChatMessage,
} = require("../controllers/adminController");

const router = express.Router();

// Protect EVERY route in this file with both JWT auth and server-side admin role check
router.use(authMiddleware, adminMiddleware);

router.get("/overview", getAdminOverview);
router.get("/matches", listAdminMatches);
router.post("/matches", createMatch);
router.patch("/matches/:id", updateMatch);
router.post("/matches/:id/simulator/start", startSimulatorAdmin);
router.post("/matches/:id/simulator/stop", stopSimulatorAdmin);
router.get("/users", listUsers);
router.patch("/users/:id/role", updateUserRole);
router.get("/chat", listAdminChat);
router.delete("/chat/:id", deleteChatMessage);

module.exports = router;
