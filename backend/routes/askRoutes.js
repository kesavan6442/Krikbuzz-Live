const express = require("express");
const { askMatch } = require("../controllers/askController");

const router = express.Router();

router.post("/:id/ask", askMatch);

module.exports = router;
