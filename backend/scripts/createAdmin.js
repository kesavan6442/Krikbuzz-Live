// Secure server-side script to create or promote an admin account.
// Usage (from backend folder):
//   ADMIN_NAME="Admin User" ADMIN_EMAIL="admin@example.com" ADMIN_PASSWORD="strongpassword" node scripts/createAdmin.js
require("dotenv").config();
const bcrypt = require("bcryptjs");
const mongoose = require("mongoose");
const connectDB = require("../config/db");
const User = require("../models/User");

async function createAdmin() {
  const name = process.env.ADMIN_NAME || "Krikbuzz Admin";
  const email = process.env.ADMIN_EMAIL;
  const password = process.env.ADMIN_PASSWORD;

  if (!email || !password) {
    console.error("Please provide ADMIN_EMAIL and ADMIN_PASSWORD environment variables.");
    process.exit(1);
  }

  if (password.length < 6) {
    console.error("ADMIN_PASSWORD must be at least 6 characters.");
    process.exit(1);
  }

  const connected = await connectDB();
  if (!connected) {
    process.exit(1);
  }

  const normalizedEmail = email.trim().toLowerCase();
  const existing = await User.findOne({ email: normalizedEmail });

  if (existing) {
    existing.role = "admin";
    await existing.save();
    console.log(`Promoted existing user to admin: ${normalizedEmail}`);
  } else {
    const salt = await bcrypt.genSalt(10);
    const hashedPassword = await bcrypt.hash(password, salt);

    await User.create({
      name: name.trim(),
      email: normalizedEmail,
      password: hashedPassword,
      role: "admin",
    });
    console.log(`Created new admin account: ${normalizedEmail}`);
  }

  await mongoose.disconnect();
}

createAdmin().catch((err) => {
  console.error("Failed to create admin:", err.message);
  process.exit(1);
});
