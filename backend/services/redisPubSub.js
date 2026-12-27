// Optional Redis Pub/Sub bridge for scaling the WebSocket hub across multiple server instances (G1).
// If REDIS_URL is not set, Krikbuzz Live runs cleanly in single-instance mode without failing.

const CHANNEL_NAME = "krikbuzz:events";

let publisher = null;
let subscriber = null;
let redisEnabled = false;

async function initRedisPubSub(onRemoteEvent) {
  const redisUrl = process.env.REDIS_URL;
  if (!redisUrl || redisUrl.trim() === "") {
    return false;
  }

  try {
    const { createClient } = require("redis");
    publisher = createClient({ url: redisUrl });
    subscriber = publisher.duplicate();

    publisher.on("error", (err) => console.warn("Redis publisher error:", err.message));
    subscriber.on("error", (err) => console.warn("Redis subscriber error:", err.message));

    await publisher.connect();
    await subscriber.connect();

    await subscriber.subscribe(CHANNEL_NAME, (rawMessage) => {
      try {
        const parsed = JSON.parse(rawMessage);
        if (typeof onRemoteEvent === "function") {
          onRemoteEvent(parsed);
        }
      } catch (error) {
        console.warn("Invalid Redis pub/sub message:", error.message);
      }
    });

    redisEnabled = true;
    console.log("Redis Pub/Sub connected for multi-instance WebSocket scaling.");
    return true;
  } catch (error) {
    console.warn("Redis unavailable, continuing with single-instance broadcast:", error.message);
    redisEnabled = false;
    return false;
  }
}

async function publishEvent(event, matchId, payload) {
  if (!redisEnabled || !publisher) {
    return false;
  }

  try {
    await publisher.publish(CHANNEL_NAME, JSON.stringify({ event, matchId, payload }));
    return true;
  } catch (error) {
    console.warn("Redis publish failed:", error.message);
    return false;
  }
}

function isRedisEnabled() {
  return redisEnabled;
}

module.exports = {
  initRedisPubSub,
  publishEvent,
  isRedisEnabled,
};
