const express = require("express");
const { getChatMessages, postChatMessage } = require("../controllers/chatController");
const authMiddleware = require("../middleware/authMiddleware");

const router = express.Router();

router.get("/:id/chat", getChatMessages);
router.post("/:id/chat", authMiddleware, postChatMessage);

module.exports = router;
