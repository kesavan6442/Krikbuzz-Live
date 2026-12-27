import { useEffect, useState, useRef, useCallback } from "react";
import { useParams } from "react-router-dom";
import { CheckCircle2, Sparkles, Target, TrendingUp, XCircle, Zap } from "lucide-react";
import api from "../services/api";
import { getSocket } from "../services/socket";
import { useAuth } from "../context/AuthContext";
import Scoreboard from "../components/Scoreboard";
import BallCommentary from "../components/BallCommentary";
import ScorecardTab from "../components/ScorecardTab";
import PredictionCard from "../components/PredictionCard";
import Leaderboard from "../components/Leaderboard";
import ChatBox from "../components/ChatBox";
import FloatingAiChat from "../components/FloatingAiChat";
import Loading from "../components/Loading";
import ErrorMessage from "../components/ErrorMessage";

const TABS = [
  { id: "feed", label: "Live Feed" },
  { id: "scorecard", label: "Scorecard" },
  { id: "predictions", label: "Predictions" },
  { id: "leaderboard", label: "Leaderboard" },
  { id: "chat", label: "Chat" },
];

export default function MatchDetails() {
  const { id } = useParams();
  const matchId = id || "demo";
  const { user, isAuthenticated, isAdmin } = useAuth();

  const [activeTab, setActiveTab] = useState("feed");
  const [match, setMatch] = useState(null);
  const [balls, setBalls] = useState([]);
  const [scorecard, setScorecard] = useState(null);
  const [pulse, setPulse] = useState(null);
  const [pulseLoading, setPulseLoading] = useState(false);
  const [leaderboard, setLeaderboard] = useState([]);
  const [chatMessages, setChatMessages] = useState([]);
  const [connected, setConnected] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [simulating, setSimulating] = useState(false);
  const [predictionRefresh, setPredictionRefresh] = useState(0);
  const [predictionNotice, setPredictionNotice] = useState(null);
  const [summaries, setSummaries] = useState([]);
  const [alertsEnabled, setAlertsEnabled] = useState(false);

  const lastSeqRef = useRef(0);
  const alertsEnabledRef = useRef(false);
  const currentUserIdRef = useRef(user?.id || null);

  useEffect(() => {
    alertsEnabledRef.current = alertsEnabled;
  }, [alertsEnabled]);

  useEffect(() => {
    currentUserIdRef.current = user?.id || null;
  }, [user?.id]);

  async function handleToggleAlerts() {
    if (alertsEnabled) {
      setAlertsEnabled(false);
      return;
    }
    if (typeof Notification === "undefined") {
      setError("Notifications are not supported in this browser.");
      return;
    }
    const permission =
      Notification.permission === "granted"
        ? "granted"
        : await Notification.requestPermission();
    if (permission === "granted") {
      setAlertsEnabled(true);
    } else {
      setError("Enable browser notifications to get wicket alerts.");
    }
  }

  const loadLeaderboard = useCallback(async () => {
    try {
      const res = await api.get(`/matches/${matchId}/leaderboard`);
      setLeaderboard(res.data.leaderboard || []);
    } catch {
      // Non-fatal UI refresh error
    }
  }, [matchId]);

  const loadScorecard = useCallback(async () => {
    try {
      const res = await api.get(`/matches/${matchId}/scorecard`);
      setScorecard(res.data);
    } catch {
      // Non-fatal UI refresh error
    }
  }, [matchId]);

  async function handleLoadPulse() {
    setPulseLoading(true);
    try {
      const res = await api.get(`/matches/${matchId}/ai-pulse`);
      setPulse(res.data);
    } catch {
      setError("Could not load AI Match Pulse.");
    } finally {
      setPulseLoading(false);
    }
  }

  useEffect(() => {
    let active = true;

    async function loadInitialData() {
      setLoading(true);
      setError("");
      // Clear previous match state immediately so switching matches never mixes data
      setMatch(null);
      setBalls([]);
      setScorecard(null);
      setPulse(null);
      setLeaderboard([]);
      setChatMessages([]);
      setSummaries([]);
      setPredictionNotice(null);
      lastSeqRef.current = 0;

      try {
        const [matchRes, ballsRes, lbRes, chatRes, scRes, sumRes] = await Promise.all([
          api.get(`/matches/${matchId}`),
          api.get(`/matches/${matchId}/balls?since=0`),
          api.get(`/matches/${matchId}/leaderboard`),
          api.get(`/matches/${matchId}/chat`),
          api.get(`/matches/${matchId}/scorecard`),
          api.get(`/matches/${matchId}/summaries`).catch(() => ({ data: null })),
        ]);

        if (!active) return;

        const fetchedBalls = ballsRes.data.balls || [];
        if (fetchedBalls.length > 0) {
          lastSeqRef.current = fetchedBalls[fetchedBalls.length - 1].seq;
        }

        setMatch(matchRes.data.match);
        setSummaries(
          sumRes?.data?.summaries || matchRes.data.match?.inningsSummaries || []
        );
        setBalls(fetchedBalls);
        setLeaderboard(lbRes.data.leaderboard || []);
        setChatMessages(chatRes.data.messages || []);
        setScorecard(scRes.data || null);
        // Load grounded AI Pulse automatically so it shows live match info right away
        api
          .get(`/matches/${matchId}/ai-pulse`)
          .then((res) => {
            if (active) setPulse(res.data);
          })
          .catch(() => {});
      } catch (err) {
        if (!active) return;
        setError(err.response?.data?.error || "Failed to load match.");
      } finally {
        if (active) setLoading(false);
      }
    }

    loadInitialData();
    return () => {
      active = false;
    };
  }, [matchId]);

  useEffect(() => {
    if (loading || !match) return;

    const socket = getSocket();

    function handleConnect() {
      setConnected(true);
      socket.emit("joinMatch", { matchId, since: lastSeqRef.current });
    }

    function handleDisconnect() {
      setConnected(false);
    }

    function handleBall(msg) {
      if (!msg || typeof msg.seq !== "number") return;
      const ballItem = { seq: msg.seq, ...msg.data };

      if (msg.seq > lastSeqRef.current) {
        lastSeqRef.current = msg.seq;
      }

      setBalls((prev) => {
        if (prev.some((b) => b.seq === msg.seq)) return prev;
        return [...prev, ballItem].sort((a, b) => a.seq - b.seq);
      });

      if (msg.data?.score) {
        setMatch((prev) =>
          prev
            ? {
                ...prev,
                innings: msg.data.score.innings,
                inningsStartSeq:
                  msg.data.score.inningsStartSeq ?? prev.inningsStartSeq,
                battingTeam: msg.data.score.battingTeam,
                bowlingTeam: msg.data.score.bowlingTeam,
                runs: msg.data.score.runs,
                wickets: msg.data.score.wickets,
                legalBalls: msg.data.score.legalBalls,
                overs: msg.data.score.overs,
                runRate: msg.data.score.runRate,
                firstInningsScore:
                  msg.data.score.firstInningsScore ?? prev.firstInningsScore,
                target: msg.data.score.target ?? prev.target,
                runsRequired: msg.data.score.runsRequired ?? prev.runsRequired,
                ballsRemaining: msg.data.score.ballsRemaining ?? prev.ballsRemaining,
                requiredRunRate:
                  msg.data.score.requiredRunRate ?? prev.requiredRunRate,
                latestBall: ballItem,
              }
            : prev
        );
      }

      // Bonus: Browser push notification when a wicket falls
      if (
        msg.data?.isWicket &&
        alertsEnabledRef.current &&
        typeof Notification !== "undefined" &&
        Notification.permission === "granted"
      ) {
        new Notification("WICKET! - Krikbuzz Live", {
          body: msg.data.commentary || `${msg.data.batsman} is out!`,
          icon: "/krikbuzz-logo.jpg",
          tag: `wicket-${msg.seq}`,
        });
      }

      loadScorecard();

      if (msg.data?.score && msg.data.score.legalBalls % 6 === 0) {
        loadLeaderboard();
        setPredictionRefresh((n) => n + 1);
      }
    }

    function handleMatchUpdate(updatedMatch) {
      if (updatedMatch && updatedMatch.matchId === matchId) {
        setMatch(updatedMatch);
      }
    }

    function handleCommentary(payload) {
      if (!payload || typeof payload.seq !== "number") return;
      if (payload.matchId && payload.matchId !== matchId) return;
      const newText = payload.data?.commentary;
      if (!newText) return;
      setBalls((prev) =>
        prev.map((b) => (b.seq === payload.seq ? { ...b, commentary: newText } : b))
      );
    }

    function handleChat(chatMsg) {
      if (!chatMsg || !chatMsg.id) return;
      if (chatMsg.matchId && chatMsg.matchId !== matchId) return;
      setChatMessages((prev) => {
        if (prev.some((m) => m.id === chatMsg.id)) return prev;
        return [...prev, chatMsg];
      });
    }

    function handleChatDeleted(payload) {
      if (!payload || !payload.id) return;
      if (payload.matchId && payload.matchId !== matchId) return;
      setChatMessages((prev) => prev.filter((m) => m.id !== payload.id));
    }

    function handleInningsSummary(summary) {
      if (!summary) return;
      if (summary.matchId && summary.matchId !== matchId) return;
      setSummaries((prev) => {
        const keyMatches = (s) =>
          (s.id && summary.id && s.id === summary.id) ||
          (s.innings === summary.innings && (s.cycle || 1) === (summary.cycle || 1));
        const filtered = prev.filter((s) => !keyMatches(s));
        return [summary, ...filtered].slice(0, 6);
      });
    }

    // Live prediction outcome toast so users instantly see Won (+10) / Close (+3) / Missed (0)
    function handlePredictionResult(result) {
      if (!result) return;
      if (result.matchId && result.matchId !== matchId) return;
      loadLeaderboard();
      if (currentUserIdRef.current && result.userId === currentUserIdRef.current) {
        setPredictionNotice(result);
        setPredictionRefresh((n) => n + 1);
      }
    }

    socket.on("connect", handleConnect);
    socket.on("disconnect", handleDisconnect);
    socket.on("ball", handleBall);
    socket.on("matchUpdate", handleMatchUpdate);
    socket.on("commentary", handleCommentary);
    socket.on("chat", handleChat);
    socket.on("chatDeleted", handleChatDeleted);
    socket.on("inningsSummary", handleInningsSummary);
    socket.on("predictionResult", handlePredictionResult);

    if (socket.connected) handleConnect();

    return () => {
      socket.emit("leaveMatch", matchId);
      socket.off("connect", handleConnect);
      socket.off("disconnect", handleDisconnect);
      socket.off("ball", handleBall);
      socket.off("matchUpdate", handleMatchUpdate);
      socket.off("commentary", handleCommentary);
      socket.off("chat", handleChat);
      socket.off("chatDeleted", handleChatDeleted);
      socket.off("inningsSummary", handleInningsSummary);
      socket.off("predictionResult", handlePredictionResult);
    };
  }, [loading, matchId, loadLeaderboard, loadScorecard, Boolean(match)]);

  async function handleSimulateBall() {
    setSimulating(true);
    setError("");
    try {
      await api.post(`/matches/${matchId}/simulate`);
    } catch (err) {
      setError(err.response?.data?.error || "Simulation failed.");
    } finally {
      setSimulating(false);
    }
  }

  function handlePredictionSubmitted() {
    setPredictionRefresh((n) => n + 1);
    loadLeaderboard();
  }

  if (loading) {
    return (
      <div className="container py-5">
        <Loading message="Loading match..." />
      </div>
    );
  }

  if (error && !match) {
    return (
      <div className="container py-5">
        <ErrorMessage message={error} />
      </div>
    );
  }

  // Strictly filter current over balls to the CURRENT innings cycle only (fixes multi-cycle piling)
  const currentOverNumber = match ? Math.floor((match.legalBalls || 0) / 6) + 1 : 1;
  const startSeq = Number(match?.inningsStartSeq || 0);
  const thisOverBalls = balls
    .filter(
      (b) =>
        match &&
        b.innings === match.innings &&
        b.over === currentOverNumber &&
        b.seq > startSeq
    )
    .slice(-12);

  return (
    <div className="container py-4">
      <ErrorMessage message={error} onDismiss={() => setError("")} />

      {!connected && !loading && (
        <div className="alert alert-warning py-2 px-3 small mb-3" role="status" aria-live="polite">
          Live feed disconnected — reconnecting automatically to catch up on missed balls...
        </div>
      )}

      {/* Live Prediction Result Banner */}
      {predictionNotice && (
        <div
          className={`alert d-flex align-items-center justify-content-between py-2 px-3 small mb-3 shadow-sm ${
            predictionNotice.outcome === "exact"
              ? "alert-success"
              : predictionNotice.outcome === "adjacent"
              ? "alert-primary"
              : "alert-secondary"
          }`}
          role="status"
          aria-live="polite"
        >
          <span className="d-inline-flex align-items-center gap-2 fw-semibold">
            {predictionNotice.points > 0 ? (
              <CheckCircle2 size={18} strokeWidth={2.2} />
            ) : (
              <XCircle size={18} strokeWidth={2.2} />
            )}
            <span>
              {predictionNotice.outcome === "exact"
                ? `You won! Over ${predictionNotice.over} had ${predictionNotice.actualRuns} runs (pick ${predictionNotice.bucket}) — +10 pts!`
                : predictionNotice.outcome === "adjacent"
                ? `Close! Over ${predictionNotice.over} had ${predictionNotice.actualRuns} runs (pick ${predictionNotice.bucket}) — +3 pts!`
                : `Missed! Over ${predictionNotice.over} had ${predictionNotice.actualRuns} runs (pick ${predictionNotice.bucket}) — 0 pts.`}
            </span>
          </span>
          <button
            type="button"
            className="btn-close btn-sm"
            aria-label="Dismiss prediction result"
            onClick={() => setPredictionNotice(null)}
          />
        </div>
      )}

      <div className="row g-4">
        <div className="col-lg-8 d-flex flex-column gap-3">
          <Scoreboard
            match={match}
            connected={connected}
            isAdmin={isAdmin}
            simulating={simulating}
            onSimulateBall={handleSimulateBall}
            alertsEnabled={alertsEnabled}
            onToggleAlerts={handleToggleAlerts}
            thisOverBalls={thisOverBalls}
            momentum={scorecard?.momentum || null}
          />

          {/* AI Match Pulse */}
          <div className="kb-ai-bar px-3 py-2 d-flex flex-wrap align-items-center justify-content-between gap-2 small">
            <span className="d-inline-flex align-items-center gap-2">
              <Sparkles size={14} strokeWidth={2.2} className="text-primary flex-shrink-0" />
              <span>
                {pulse?.pulse || "Tap AI Pulse for a live tactical read of this match."}
              </span>
            </span>
            <button
              type="button"
              className="btn btn-sm kb-btn-soft py-0 px-2"
              style={{ fontSize: "0.74rem" }}
              onClick={handleLoadPulse}
              disabled={pulseLoading}
            >
              {pulseLoading ? "..." : pulse ? "Refresh Pulse" : "AI Pulse"}
            </button>
          </div>

          {summaries.length > 0 && (
            <section className="kb-card p-3" aria-label="AI Innings Summary">
              <div className="d-flex flex-wrap align-items-center justify-content-between gap-2 mb-2">
                <span className="small fw-bold text-primary d-inline-flex align-items-center gap-1">
                  <Sparkles size={15} strokeWidth={2} />
                  AI Innings Summary &bull; {summaries[0].team} ({summaries[0].score} in {summaries[0].overs} ov)
                </span>
                <span className="badge bg-primary-subtle text-primary rounded-pill px-2 py-1">
                  Innings {summaries[0].innings}
                </span>
              </div>

              {summaries[0].status === "generating" ? (
                <div className="d-flex align-items-center gap-2 small kb-muted py-2">
                  <span className="spinner-border spinner-border-sm text-primary" aria-hidden="true" />
                  <span>Generating 3 match highlights...</span>
                </div>
              ) : (
                <div className="d-flex flex-column gap-2">
                  {(summaries[0].highlights || []).slice(0, 3).map((h, i) => {
                    const Icon = i === 0 ? TrendingUp : i === 1 ? Target : Zap;
                    return (
                      <div
                        key={i}
                        className="d-flex align-items-start gap-2 small bg-light rounded-3 px-2 py-2"
                      >
                        <Icon
                          size={15}
                          strokeWidth={2}
                          className="text-primary flex-shrink-0 mt-1"
                          aria-hidden="true"
                        />
                        <span className="text-dark">{h}</span>
                      </div>
                    );
                  })}
                  {summaries[0].status === "fallback" && (
                    <div className="kb-muted" style={{ fontSize: "0.72rem" }}>
                      Compiled directly from verified live match statistics.
                    </div>
                  )}
                </div>
              )}
            </section>
          )}

          <div className="kb-card p-3">
            <div className="kb-tabs mb-3" role="tablist">
              {TABS.map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={activeTab === tab.id}
                  className={`kb-tab-btn ${activeTab === tab.id ? "active" : ""}`}
                  onClick={() => setActiveTab(tab.id)}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            {activeTab === "feed" && <BallCommentary balls={balls} />}
            {activeTab === "scorecard" && (
              <ScorecardTab
                scorecard={scorecard}
                battingTeam={match.battingTeam}
                bowlingTeam={match.bowlingTeam}
              />
            )}
            {activeTab === "predictions" && (
              <PredictionCard
                match={match}
                isAuthenticated={isAuthenticated}
                onPredictionSubmitted={handlePredictionSubmitted}
                refreshTrigger={predictionRefresh}
                showList
              />
            )}
            {activeTab === "leaderboard" && (
              <Leaderboard leaderboard={leaderboard} currentUserId={user?.id} />
            )}
            {activeTab === "chat" && (
              <ChatBox
                matchId={matchId}
                messages={chatMessages}
                isAuthenticated={isAuthenticated}
              />
            )}
          </div>
        </div>

        <div className="col-lg-4 d-flex flex-column gap-3">
          <PredictionCard
            match={match}
            isAuthenticated={isAuthenticated}
            onPredictionSubmitted={handlePredictionSubmitted}
            refreshTrigger={predictionRefresh}
          />
          <Leaderboard
            leaderboard={leaderboard}
            currentUserId={user?.id}
            compact
          />
        </div>
      </div>

      <FloatingAiChat
        matchId={matchId}
        matchLabel={match ? `${match.teamA} vs ${match.teamB}` : "Live Match"}
      />
    </div>
  );
}
