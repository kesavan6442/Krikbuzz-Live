const mongoose = require("mongoose");

// Connects the backend server to MongoDB using Mongoose.
async function connectDB() {
  const mongoUri = process.env.MONGODB_URI;

  // If the user has not added MONGODB_URI yet, warn clearly instead of crashing.
  if (!mongoUri || mongoUri.trim() === "") {
    console.warn("WARNING: MONGODB_URI is not set in backend/.env.");
    console.warn("Add your MongoDB Atlas connection string to enable the database.");
    return false;
  }

  try {
    await mongoose.connect(mongoUri);
    console.log("MongoDB connected successfully:", mongoose.connection.host);
    return true;
  } catch (error) {
    console.error("MongoDB connection failed:", error.message);
    return false;
  }
}

module.exports = connectDB;
