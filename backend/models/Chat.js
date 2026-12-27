const mongoose = require("mongoose");

const chatSchema = new mongoose.Schema({
  userId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: "User",
    required: true,
  },
  matchId: {
    type: String,
    required: true,
    trim: true,
  },
  username: {
    type: String,
    required: true,
    trim: true,
  },
  text: {
    type: String,
    required: true,
    trim: true,
    maxlength: 300,
  },
  createdAt: {
    type: Date,
    default: Date.now,
  },
});

// Speeds up fetching latest chat messages for a match
chatSchema.index({ matchId: 1, createdAt: -1 });

module.exports = mongoose.model("Chat", chatSchema);
