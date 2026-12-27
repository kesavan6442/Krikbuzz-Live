// Optional Redis Pub/Sub bridge for scaling the WebSocket hub across multiple server instances (G1).
// If REDIS_URL is not set, Krikbuzz Live runs cleanly in single-instance mode without failing.

const crypto = require("crypto");

const CHANNEL_NAME = "krikbuzz:events";
const INSTANCE_ID =
  (process.env.INSTANCE_ID && process.env.INSTANCE_ID.trim()) ||
  `node-${process.pid}-${crypto.randomBytes(3).toString("hex")}`;

let publisher = null;
let subscriber = null;
let ioSubscriber = null;
let redisEnabled = false;
let redisStatus = "disabled"; // "disabled" | "connected" | "disconnected"
let hasConnectedOnce = false;

function buildReconnectStrategy() {
  return (retries) => {
    // Fail fast on initial startup if Redis isn't running locally so dev boots cleanly
    if (!hasConnectedOnce && retries >= 2) {
      return new Error("Redis unavailable during startup");
    }
    // Once connected, keep reconnecting with capped exponential backoff
    return Math.min(retries * 200, 3000);
  };
}

function attachClientLifecycleHandlers(client, label, isPrimary = false) {
  client.on("error", (err) => {
    console.warn(`Redis ${label} error:`, err.message);
    if (isPrimary && hasConnectedOnce) {
      redisEnabled = false;
      redisStatus = "disconnected";
    }
  });

  client.on("reconnecting", () => {
    console.warn(`Redis ${label} reconnecting...`);
    if (isPrimary) {
      redisEnabled = false;
      redisStatus = "disconnected";
    }
  });

  client.on("ready", () => {
    if (isPrimary) {
      hasConnectedOnce = true;
      redisEnabled = true;
      redisStatus = "connected";
    }
  });

  client.on("end", () => {
    if (isPrimary) {
      redisEnabled = false;
      redisStatus = "disconnected";
    }
  });
}

async function safeDisconnect(client) {
  if (!client) return;
  try {
    if (client.isReady) {
      await Promise.race([
        client.quit(),
        new Promise((resolve) => setTimeout(resolve, 1500)),
      ]);
    } else if (client.isOpen) {
      if (typeof client.destroy === "function") {
        client.destroy();
      } else {
        await client.disconnect();
      }
    }
  } catch {
    try {
      if (typeof client.destroy === "function") {
        client.destroy();
      } else if (typeof client.disconnect === "function") {
        await client.disconnect();
      }
    } catch {
      // Ignore disconnect errors during teardown
    }
  }
}

/**
 * Initializes three Redis connections when REDIS_URL is configured:
 *  - publisher: publishes native WS events and serves Socket.IO adapter publishing
 *  - subscriber: listens on krikbuzz:events (string JSON) for native /ws clients
 *  - ioSubscriber: dedicated to @socket.io/redis-adapter (uses buffer mode internally)
 */
async function initRedisPubSub(onRemoteEvent, redisUrlOverride) {
  const redisUrl = (redisUrlOverride ?? process.env.REDIS_URL ?? "").trim();
  if (!redisUrl) {
    redisEnabled = false;
    redisStatus = "disabled";
    return false;
  }

  hasConnectedOnce = false;
  redisStatus = "disconnected";

  try {
    const { createClient } = require("redis");

    publisher = createClient({
      url: redisUrl,
      socket: {
        connectTimeout: 3000,
        reconnectStrategy: buildReconnectStrategy(),
      },
    });
    subscriber = publisher.duplicate();
    ioSubscriber = publisher.duplicate();

    attachClientLifecycleHandlers(publisher, "publisher", true);
    attachClientLifecycleHandlers(subscriber, "subscriber", false);
    attachClientLifecycleHandlers(ioSubscriber, "ioSubscriber", false);

    await Promise.all([
      publisher.connect(),
      subscriber.connect(),
      ioSubscriber.connect(),
    ]);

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

    hasConnectedOnce = true;
    redisEnabled = true;
    redisStatus = "connected";
    console.log(
      `Redis Pub/Sub connected (instance: ${INSTANCE_ID}) for multi-instance WebSocket scaling.`
    );
    return true;
  } catch (error) {
    console.warn(
      "Redis unavailable, continuing with single-instance broadcast:",
      error.message
    );
    await closeRedisPubSub();
    redisStatus = "disconnected";
    return false;
  }
}

async function publishEvent(event, matchId, payload) {
  if (!redisEnabled || !publisher || !publisher.isOpen) {
    return false;
  }

  try {
    const message = JSON.stringify({
      event,
      matchId,
      payload,
      originInstanceId: INSTANCE_ID,
    });
    await publisher.publish(CHANNEL_NAME, message);
    return true;
  } catch (error) {
    console.warn("Redis publish failed:", error.message);
    return false;
  }
}

function isRedisEnabled() {
  return redisEnabled;
}

function getRedisStatus() {
  return redisStatus;
}

function getRedisClients() {
  if (!redisEnabled || !publisher || !ioSubscriber) {
    return null;
  }
  return { publisher, ioSubscriber };
}

function getInstanceId() {
  return INSTANCE_ID;
}

async function closeRedisPubSub() {
  const clients = [subscriber, ioSubscriber, publisher];
  publisher = null;
  subscriber = null;
  ioSubscriber = null;
  redisEnabled = false;
  hasConnectedOnce = false;

  await Promise.all(clients.map((client) => safeDisconnect(client)));
  redisStatus =
    process.env.REDIS_URL && process.env.REDIS_URL.trim() !== ""
      ? "disconnected"
      : "disabled";
}

module.exports = {
  CHANNEL_NAME,
  initRedisPubSub,
  publishEvent,
  isRedisEnabled,
  getRedisStatus,
  getRedisClients,
  getInstanceId,
  closeRedisPubSub,
};
