// AI Service for Krikbuzz Live
// Uses Google Gemini REST API via Node's built-in fetch (no heavy SDK required).
// Every function has a safe, clearly documented fallback when GEMINI_API_KEY is missing or unavailable.

const GEMINI_TIMEOUT_MS = 6000;

// Basic fallback moderation word/pattern list used when Gemini is unavailable
// (and as a fast first-pass check so obvious abuse is never silently approved).
const BLOCKED_PATTERNS = [
  /\b(idiot|stupid|moron|loser|dumbass|bastard|asshole|bitch|fuck|fucking|shit|bullshit|craphead|dickhead|slut|whore)\b/i,
  /\b(kill yourself|kys|go die|hope you die|you should die|threat|murder)\b/i,
  /\b(hate speech|racial slur|terrorist)\b/i,
  /(https?:\/\/\S+){2,}/i, // Simple spam check for repeated links
];

// Helper to call Gemini API safely with a timeout
async function callGemini(promptText) {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey.trim() === "") {
    return null;
  }

  const model = process.env.GEMINI_MODEL || "gemini-3.5-flash-lite";
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), GEMINI_TIMEOUT_MS);

  try {
    const response = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        contents: [
          {
            parts: [{ text: promptText }],
          },
        ],
        generationConfig: {
          temperature: 0.4,
          maxOutputTokens: 250,
        },
      }),
      signal: controller.signal,
    });

    if (!response.ok) {
      console.warn(`Gemini API returned status ${response.status}`);
      return null;
    }

    const data = await response.json();
    const text = data?.candidates?.[0]?.content?.parts?.[0]?.text;
    return typeof text === "string" && text.trim() ? text.trim() : null;
  } catch (error) {
    console.warn("Gemini API call failed:", error.message);
    return null;
  } finally {
    clearTimeout(timer);
  }
}

// Builds a short, factual fallback commentary line using ONLY the given ball fields
function buildFallbackCommentary(ballData) {
  const { batsman, bowler, runs, extras, extraType, isWicket, wicketType } = ballData;

  if (isWicket) {
    const dismissal = wicketType ? ` (${wicketType})` : "";
    return `WICKET! ${bowler} dismisses ${batsman}${dismissal}!`;
  }

  if (extraType === "wide") {
    return `Wide ball bowled by ${bowler}; ${extras} extra run added.`;
  }

  if (extraType === "noball") {
    if (runs > 0) {
      return `No-ball by ${bowler} and ${batsman} scores ${runs} off the bat!`;
    }
    return `No-ball signaled against ${bowler}; ${extras} extra run added.`;
  }

  if (extraType === "bye") {
    return `${batsman} misses, ${extras} bye run${extras === 1 ? "" : "s"} taken.`;
  }

  if (extraType === "legbye") {
    return `Off the pads, ${extras} leg-bye run${extras === 1 ? "" : "s"} added.`;
  }

  if (runs === 6) {
    return `SIX! ${batsman} sends ${bowler}'s delivery sailing over the boundary!`;
  }
  if (runs === 4) {
    return `FOUR! ${batsman} drives ${bowler} cleanly to the boundary rope!`;
  }
  if (runs === 0) {
    return `Dot ball. Good tight delivery from ${bowler} to ${batsman}.`;
  }
  return `${batsman} works ${bowler} away for ${runs} run${runs === 1 ? "" : "s"}.`;
}

// A. Generate one short AI commentary line for a single delivery.
// Never invents player statistics — only receives the supplied ball data.
async function generateBallCommentary(ballData) {
  const prompt = [
    "You are a cricket commentator.",
    "Write ONE short, lively commentary sentence (max 18 words) using ONLY the delivery data below.",
    "Do NOT invent career stats, strike rates, scores, or anything not in the data.",
    `Data: ${JSON.stringify({
      innings: ballData.innings,
      over: ballData.over,
      ball: ballData.ball,
      batsman: ballData.batsman,
      bowler: ballData.bowler,
      runs: ballData.runs,
      extras: ballData.extras,
      extraType: ballData.extraType,
      isWicket: ballData.isWicket,
      wicketType: ballData.wicketType,
    })}`,
  ].join("\n");

  const aiText = await callGemini(prompt);
  if (aiText) {
    // Strip surrounding quotes if the model wraps the sentence in quotes
    return {
      commentary: aiText.replace(/^["']|["']$/g, "").trim(),
      source: "gemini",
    };
  }

  return {
    commentary: buildFallbackCommentary(ballData),
    source: "fallback",
  };
}

// Deterministic fallback chat moderation policy.
// Clearly blocks abusive, hateful, threatening, or spammy text even without Gemini.
function runFallbackModeration(text) {
  const cleaned = String(text || "").trim();

  if (cleaned.length === 0) {
    return { allowed: false, reason: "Message cannot be empty", source: "fallback" };
  }

  // Block excessive repeated characters (simple spam filter, e.g., "aaaaaaaaaaaa")
  if (/(.)\1{9,}/.test(cleaned)) {
    return { allowed: false, reason: "Message flagged as spam", source: "fallback" };
  }

  for (const pattern of BLOCKED_PATTERNS) {
    if (pattern.test(cleaned)) {
      return {
        allowed: false,
        reason: "Message violates community guidelines",
        source: "fallback",
      };
    }
  }

  return { allowed: true, reason: "Approved by fallback filter", source: "fallback" };
}

// B. Moderate a fan chat message using AI, with explicit fallback moderation if AI is unavailable.
async function moderateChatMessage(text) {
  // Always run the fast fallback rule first so obvious abuse is blocked immediately
  const localCheck = runFallbackModeration(text);
  if (!localCheck.allowed) {
    return localCheck;
  }

  const prompt = [
    "You are a strict chat moderator for a family-friendly cricket fan chat.",
    "Decide if this message is safe (no profanity, insults, harassment, hate speech, threats, or spam).",
    'Reply ONLY with JSON in this exact format: {"allowed": true} or {"allowed": false, "reason": "short reason"}',
    `Message: ${JSON.stringify(String(text))}`,
  ].join("\n");

  const aiReply = await callGemini(prompt);
  if (!aiReply) {
    // Gemini unavailable — return the explicit fallback moderation result
    return localCheck;
  }

  try {
    const jsonMatch = aiReply.match(/\{[\s\S]*\}/);
    if (jsonMatch) {
      const parsed = JSON.parse(jsonMatch[0]);
      if (typeof parsed.allowed === "boolean") {
        return {
          allowed: parsed.allowed,
          reason: parsed.reason || (parsed.allowed ? "Approved" : "Blocked by AI moderation"),
          source: "gemini",
        };
      }
    }
  } catch (error) {
    console.warn("Could not parse Gemini moderation response:", error.message);
  }

  // If AI reply could not be parsed, keep the deterministic fallback decision
  return localCheck;
}

// Fallback answer generator using ONLY verified MongoDB match statistics
function buildFallbackAnswer(question, facts) {
  const q = String(question || "").toLowerCase();

  if (q.includes("top scorer") || q.includes("most runs") || q.includes("highest scorer") || q.includes("leading run")) {
    if (!facts.topScorer) {
      return "No batting data is available yet for this match.";
    }
    return `${facts.topScorer.name} is currently the top scorer with ${facts.topScorer.runs} runs off ${facts.topScorer.balls} balls.`;
  }

  if (/\b(who is top|who's top|whos top|top player|top performer|leading)\b/.test(q) || q.trim() === "top") {
    const parts = [];
    if (facts.topScorer) {
      parts.push(`Top scorer is ${facts.topScorer.name} (${facts.topScorer.runs} runs off ${facts.topScorer.balls} balls)`);
    }
    if (facts.topWicketTaker && facts.topWicketTaker.wickets > 0) {
      parts.push(`top wicket-taker is ${facts.topWicketTaker.name} (${facts.topWicketTaker.wickets} wkt)`);
    }
    if (parts.length === 0) {
      return "No player statistics are available yet for this match.";
    }
    return `${parts.join(", and ")}.`;
  }

  if (q.includes("top wicket") || q.includes("most wickets") || q.includes("best bowler") || q.includes("leading wicket")) {
    if (!facts.topWicketTaker || facts.topWicketTaker.wickets === 0) {
      return "No wickets have been taken yet in this match.";
    }
    return `${facts.topWicketTaker.name} leads the bowling with ${facts.topWicketTaker.wickets} wicket${facts.topWicketTaker.wickets === 1 ? "" : "s"} (${facts.topWicketTaker.runsConceded} runs conceded).`;
  }

  if (q.includes("score") || q.includes("runs") || q.includes("overs") || q.includes("run rate") || q.includes("wicket")) {
    return `${facts.battingTeam} are ${facts.runs}/${facts.wickets} in ${facts.overs} overs (run rate: ${facts.runRate}) against ${facts.bowlingTeam} in innings ${facts.innings}.`;
  }

  if (q.includes("extra") || q.includes("wide") || q.includes("no-ball") || q.includes("no ball") || q.includes("bye")) {
    return `Extras conceded so far: ${facts.extras.total} (wides: ${facts.extras.wides}, no-balls: ${facts.extras.noballs}, byes: ${facts.extras.byes}, leg-byes: ${facts.extras.legbyes}).`;
  }

  if (q.includes("last") || q.includes("recent") || q.includes("latest")) {
    if (!facts.recentBalls || facts.recentBalls.length === 0) {
      return "No deliveries have been bowled yet.";
    }
    const latest = facts.recentBalls[facts.recentBalls.length - 1];
    return `Latest ball (Over ${latest.over}.${latest.ball}): ${latest.commentary}`;
  }

  if (q.includes("four") || q.includes("six") || q.includes("boundar")) {
    const totalFours = (facts.batters || []).reduce((s, b) => s + (b.fours || 0), 0);
    const totalSixes = (facts.batters || []).reduce((s, b) => s + (b.sixes || 0), 0);
    return `In the top batters recorded this innings, there are ${totalFours} four${totalFours === 1 ? "" : "s"} and ${totalSixes} six${totalSixes === 1 ? "" : "es"}.`;
  }

  if (q.includes("weather") || q.includes("toss") || q.includes("ticket") || q.includes("world cup") || q.includes("capital") || q.includes("president")) {
    return "That information is not available in the stored live match data.";
  }

  // Clearly decline questions that aren't answerable from available match facts
  if (!/(match|cricket|ball|bat|bowl|team|innings|player|venue|status|boundary|four|six)/.test(q)) {
    return "I can only answer questions using the available live cricket match data. That information is unavailable.";
  }

  return `${facts.teamA} vs ${facts.teamB} (${facts.status}): ${facts.battingTeam} ${facts.runs}/${facts.wickets} in ${facts.overs} overs (RR ${facts.runRate}). Specific detail requested may not be available in current match records.`;
}

// G2: Builds EXACTLY 3 grounded innings highlights directly from MongoDB-computed facts:
// 1. Best batting performance  2. Important bowling performance  3. Key situation / turning point
function buildFallbackInningsHighlights(facts) {
  const battingLine = facts.topScorer
    ? `Best batting: ${facts.topScorer.name} scored ${facts.topScorer.runs} runs off ${facts.topScorer.balls} balls (${facts.topScorer.fours} fours, ${facts.topScorer.sixes} sixes).`
    : `Batting: ${facts.battingTeam} finished at ${facts.runs}/${facts.wickets} with no individual batter records available.`;

  const bowlingLine =
    facts.topWicketTaker && facts.topWicketTaker.wickets > 0
      ? `Top bowling: ${facts.topWicketTaker.name} took ${facts.topWicketTaker.wickets} wicket${facts.topWicketTaker.wickets === 1 ? "" : "s"} for ${facts.topWicketTaker.runsConceded} runs.`
      : `Bowling summary: ${facts.extras?.total || 0} extras conceded (${facts.extras?.wides || 0} wides, ${facts.extras?.noballs || 0} no-balls).`;

  let keyMomentLine = `${facts.battingTeam} posted ${facts.runs}/${facts.wickets} in ${facts.overs} overs (RR ${facts.runRate}).`;
  if (Array.isArray(facts.overSummaries) && facts.overSummaries.length > 0) {
    const bigOver = [...facts.overSummaries].sort((a, b) => b.runs - a.runs)[0];
    if (bigOver && bigOver.runs > 0) {
      keyMomentLine = `Key moment: Over ${bigOver.over} was the biggest over with ${bigOver.runs} runs, helping ${facts.battingTeam} reach ${facts.runs}/${facts.wickets} (${facts.overs} ov, RR ${facts.runRate}).`;
    }
  }

  return [battingLine, bowlingLine, keyMomentLine];
}

// G2: Generates an AI innings summary with EXACTLY 3 highlights when an innings ends.
async function generateInningsSummary(facts) {
  const prompt = [
    "You are Krikbuzz Live's cricket analyst.",
    "Summarize the completed innings in EXACTLY 3 short factual highlights using ONLY the JSON facts below:",
    "1. Best batting performance",
    "2. Important bowling performance",
    "3. Key match situation or turning point (e.g. biggest over, target set, or final run rate)",
    "Rules: Never invent player names, scores, or events. If data is missing, state only supported facts.",
    'Reply ONLY with a JSON array of exactly 3 strings: ["highlight 1", "highlight 2", "highlight 3"].',
    `Facts: ${JSON.stringify(facts)}`,
  ].join("\n");

  const aiReply = await callGemini(prompt);
  if (aiReply) {
    try {
      const jsonMatch = aiReply.match(/\[[\s\S]*\]/);
      if (jsonMatch) {
        const parsed = JSON.parse(jsonMatch[0]);
        if (
          Array.isArray(parsed) &&
          parsed.length === 3 &&
          parsed.every((x) => typeof x === "string" && x.trim().length > 0)
        ) {
          return {
            highlights: parsed.map((h) => h.trim()),
            source: "gemini",
            status: "completed",
          };
        }
      }
    } catch (error) {
      console.warn("Could not parse Gemini innings summary:", error.message);
    }
  }

  return {
    highlights: buildFallbackInningsHighlights(facts),
    source: "fallback",
    status: "fallback",
  };
}

// C. Answer a fan's question using ONLY verified MongoDB match statistics.
async function answerMatchQuestion(question, facts) {
  const prompt = [
    "You are Krikbuzz Live's match assistant.",
    "Answer the user's question ONLY using the verified match data JSON below.",
    "Rules:",
    "1. Never invent statistics, player histories, or outside facts.",
    "2. If the requested information is not in the data, clearly say that the data is unavailable.",
    "3. If the question is unrelated to this cricket match, politely say you can only answer questions about the ongoing match.",
    "4. Keep the answer concise (1-3 sentences).",
    `Match data: ${JSON.stringify(facts)}`,
    `Question: ${JSON.stringify(String(question))}`,
  ].join("\n");

  const aiAnswer = await callGemini(prompt);
  if (aiAnswer) {
    return { answer: aiAnswer, source: "gemini" };
  }

  return { answer: buildFallbackAnswer(question, facts), source: "fallback" };
}

// D. AI Over Prediction Hint (grounded ONLY in recent overs & run rate from MongoDB)
async function generatePredictionHint(facts, recentOvers) {
  const avgRecent =
    recentOvers.length > 0
      ? recentOvers.reduce((s, o) => s + o.runs, 0) / recentOvers.length
      : facts.runRate || 7;
  const fallbackBucket = avgRecent <= 5.5 ? "0-5" : avgRecent <= 10.5 ? "6-10" : "11+";
  const fallbackReason =
    recentOvers.length > 0
      ? `Recent overs averaged ${avgRecent.toFixed(1)} runs with RR ${facts.runRate}.`
      : `Based on current run rate ${facts.runRate}, ${fallbackBucket} is the steady range.`;

  const prompt = [
    "You are Krikbuzz Live's cricket prediction helper.",
    "Using ONLY the verified stats below, suggest ONE bucket from: 0-5, 6-10, 11+ for the next over.",
    "Write ONE short reason (max 16 words). Never invent stats.",
    'Reply ONLY with JSON: {"bucket": "6-10", "reason": "..."}',
    `Stats: ${JSON.stringify({ runRate: facts.runRate, wickets: facts.wickets, overs: facts.overs, recentOvers })}`,
  ].join("\n");

  const aiReply = await callGemini(prompt);
  if (aiReply) {
    try {
      const m = aiReply.match(/\{[\s\S]*\}/);
      if (m) {
        const parsed = JSON.parse(m[0]);
        if (["0-5", "6-10", "11+"].includes(parsed.bucket) && typeof parsed.reason === "string") {
          return { bucket: parsed.bucket, reason: parsed.reason.trim(), source: "gemini" };
        }
      }
    } catch {
      // Keep fallback below
    }
  }

  return { bucket: fallbackBucket, reason: fallbackReason, source: "fallback" };
}

// E. AI Match Pulse (1 short tactical read on current momentum)
async function generateMatchPulse(facts, momentum) {
  const chaseNote =
    facts.target !== null && facts.target !== undefined
      ? ` needing ${facts.runsRequired} off ${facts.ballsRemaining} balls (RRR ${facts.requiredRunRate})`
      : "";
  const fallback = `${facts.battingTeam} are ${facts.runs}/${facts.wickets} (${facts.overs} ov, CRR ${facts.runRate})${chaseNote} — estimated edge favors ${momentum.leader}.`;

  const prompt = [
    "You are Krikbuzz Live's match analyst.",
    "Write ONE crisp tactical sentence (max 22 words) describing the current match situation using ONLY the JSON below.",
    "If referring to momentum/win percentage, clearly treat it as an estimate — never a guaranteed outcome.",
    "Do NOT invent stats.",
    `Data: ${JSON.stringify({
      battingTeam: facts.battingTeam,
      bowlingTeam: facts.bowlingTeam,
      runs: facts.runs,
      wickets: facts.wickets,
      overs: facts.overs,
      runRate: facts.runRate,
      target: facts.target ?? null,
      runsRequired: facts.runsRequired ?? null,
      ballsRemaining: facts.ballsRemaining ?? null,
      requiredRunRate: facts.requiredRunRate ?? null,
      estimatedMomentum: momentum,
    })}`,
  ].join("\n");

  const aiText = await callGemini(prompt);
  if (aiText) {
    return { pulse: aiText.replace(/^["']|["']$/g, "").trim(), source: "gemini" };
  }
  return { pulse: fallback, source: "fallback" };
}

// F. AI Fan Chat Recap (summarizes mood of latest chat messages)
async function generateChatRecap(messages) {
  if (!messages || messages.length === 0) {
    return { recap: "Fan chat is quiet right now — start the conversation!", source: "fallback" };
  }

  const snippets = messages.slice(-20).map((m) => `${m.username}: ${m.text}`);
  const prompt = [
    "Summarize the mood and main talking point of these cricket fan chat messages in ONE short sentence (max 20 words).",
    "Do not quote any abuse. Only summarize what fans actually wrote.",
    snippets.join("\n"),
  ].join("\n");

  const aiText = await callGemini(prompt);
  if (aiText) {
    return { recap: aiText.replace(/^["']|["']$/g, "").trim(), source: "gemini" };
  }
  return {
    recap: `${messages.length} recent fan messages reacting to the live match.`,
    source: "fallback",
  };
}

// G. AI Personal Coach Tip for the signed-in user's Dashboard
async function generateCoachTip(userStats, matchFacts) {
  let fallback = "";

  if (matchFacts.status === "upcoming") {
    fallback = `${matchFacts.teamA} vs ${matchFacts.teamB} hasn't started yet — lock your early prediction for Over 1 or Over 2!`;
  } else if (matchFacts.status === "completed") {
    fallback =
      userStats.scoredCount === 0
        ? `Match finished (${matchFacts.result || "completed"}). Open a live match to start earning points!`
        : `Final match total: ${userStats.totalPoints} pts (${userStats.exactHits} exact, ${userStats.closeHits || 0} close).`;
  } else {
    fallback =
      userStats.scoredCount === 0
        ? `Make your first prediction — current run rate is ${matchFacts.runRate} (${matchFacts.overs} ov).`
        : `${userStats.exactHits} exact & ${userStats.closeHits || 0} close from ${userStats.scoredCount} scored overs (${userStats.totalPoints} pts). Current RR: ${matchFacts.runRate}.`;
  }

  const prompt = [
    "You are Krikbuzz Live's friendly prediction coach.",
    "Give ONE short encouraging tip (max 20 words) using ONLY the user stats and match facts below.",
    "Never invent numbers. If the match is upcoming, suggest locking an early pick. If completed, summarize their score.",
    `Data: ${JSON.stringify({
      userStats,
      status: matchFacts.status,
      teams: `${matchFacts.teamA} vs ${matchFacts.teamB}`,
      runRate: matchFacts.runRate,
      wickets: matchFacts.wickets,
      overs: matchFacts.overs,
      result: matchFacts.result || "",
    })}`,
  ].join("\n");

  const aiText = await callGemini(prompt);
  if (aiText) {
    return { tip: aiText.replace(/^["']|["']$/g, "").trim(), source: "gemini" };
  }
  return { tip: fallback, source: "fallback" };
}

module.exports = {
  generateBallCommentary,
  buildFallbackCommentary,
  moderateChatMessage,
  runFallbackModeration,
  answerMatchQuestion,
  generateInningsSummary,
  buildFallbackInningsHighlights,
  generatePredictionHint,
  generateMatchPulse,
  generateChatRecap,
  generateCoachTip,
};
