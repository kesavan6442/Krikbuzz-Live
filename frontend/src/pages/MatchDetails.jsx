import { useEffect, useState, useRef, useCallback } from "react";
import { useParams } from "react-router-dom";
import { Sparkles } from "lucide-react";
import api from "../services/api";
import { getSocket } from "../services/socket";
import { useAuth } from "../context/AuthContext";
import Scoreboard from "../components/Scoreboard";
import BallCommentary from "../components/BallCommentary";
import PredictionCard from "../components/PredictionCard";
import Leaderboard from "../components/Leaderboard";
import ChatBox from "../components/ChatBox";
import AskMatch from "../components/AskMatch";
import Loading from "../components/Loading";
import ErrorMessage from "../components/ErrorMessage";

const TABS = [
  { id: "feed", label: "Live Feed" },
  { id: "predictions", label: "Predictions" },
  { id: "leaderboard", label: "Leaderboard" },
  { id: "chat", label: "Chat" },
  { id: "ask", label: "Ask AI" },
];

export default function MatchDetails() {
  const { id } = useParams();
  const matchId = id || "demo";
  const { user, isAuthenticated, isAdmin } = useAuth();

  const [activeTab, setActiveTab] = useState("feed");
  const [match, setMatch] = useState(null);
  const [balls, setBalls] = useState([]);
  const [leaderboard, setLeaderboard] = useState([]);
  const [chatMessages, setChatMessages] = useState([]);
  const [connected, setConnected] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [simulating, setSimulating] = useState(false);
  const [predictionRefresh, setPredictionRefresh] = useState(0);
  const [summaries, setSummaries] = useState([]);
  const [alertsEnabled, setAlertsEnabled] = useState(false);

  const lastSeqRef = useRef(0);
  const alertsEnabledRef = useRef(false);

  useEffect(() => {
    alertsEnabledRef.current = alertsEnabled;
  }, [alertsEnabled]);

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

  useEffect(() => {
    let active = true;

    async function loadInitialData() {
      setLoading(true);
      setError("");
      lastSeqRef.current = 0;

      try {
        const [matchRes, ballsRes, lbRes, chatRes] = await Promise.all([
          api.get(`/matches/${matchId}`),
          api.get(`/matches/${matchId}/balls?since=0`),
          api.get(`/matches/${matchId}/leaderboard`),
          api.get(`/matches/${matchId}/chat`),
        ]);

        if (!active) return;

        const fetchedBalls = ballsRes.data.balls || [];
        if (fetchedBalls.length > 0) {
          lastSeqRef.current = fetchedBalls[fetchedBalls.length - 1].seq;
        }

        setMatch(matchRes.data.match);
        setSummaries(matchRes.data.match?.inningsSummaries || []);
        setBalls(fetchedBalls);
        setLeaderboard(lbRes.data.leaderboard || []);
        setChatMessages(chatRes.data.messages || []);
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
                battingTeam: msg.data.score.battingTeam,
                bowlingTeam: msg.data.score.bowlingTeam,
                runs: msg.data.score.runs,
                wickets: msg.data.score.wickets,
                legalBalls: msg.data.score.legalBalls,
                overs: msg.data.score.overs,
                runRate: msg.data.score.runRate,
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
          tag: `wicket-${msg.seq}`,
        });
      }

      if (msg.data?.score && msg.data.score.legalBalls % 6 === 0) {
        loadLeaderboard();
        setPredictionRefresh((n) => n + 1);
      }
    }

    function handleMatchUpdate(updatedMatch) {
      if (updatedMatch) setMatch(updatedMatch);
    }

    function handleCommentary(payload) {
      if (!payload || typeof payload.seq !== "number") return;
      const newText = payload.data?.commentary;
      if (!newText) return;
      setBalls((prev) =>
        prev.map((b) => (b.seq === payload.seq ? { ...b, commentary: newText } : b))
      );
    }

    function handleChat(chatMsg) {
      if (!chatMsg || !chatMsg.id) return;
      setChatMessages((prev) => {
        if (prev.some((m) => m.id === chatMsg.id)) return prev;
        return [...prev, chatMsg];
      });
    }

    function handleInningsSummary(summary) {
      if (!summary || !Array.isArray(summary.highlights)) return;
      setSummaries((prev) => [summary, ...prev].slice(0, 4));
    }

    socket.on("connect", handleConnect);
    socket.on("disconnect", handleDisconnect);
    socket.on("ball", handleBall);
    socket.on("matchUpdate", handleMatchUpdate);
    socket.on("commentary", handleCommentary);
    socket.on("chat", handleChat);
    socket.on("inningsSummary", handleInningsSummary);

    if (socket.connected) handleConnect();

    return () => {
      socket.emit("leaveMatch", matchId);
      socket.off("connect", handleConnect);
      socket.off("disconnect", handleDisconnect);
      socket.off("ball", handleBall);
      socket.off("matchUpdate", handleMatchUpdate);
      socket.off("commentary", handleCommentary);
      socket.off("chat", handleChat);
      socket.off("inningsSummary", handleInningsSummary);
    };
  }, [loading, matchId, loadLeaderboard, Boolean(match)]);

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

  return (
    <div className="container py-4">
      <ErrorMessage message={error} onDismiss={() => setError("")} />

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
          />

          {summaries.length > 0 && (
            <div className="kb-card p-3">
              <div className="d-flex align-items-center justify-content-between mb-2">
                <span className="small fw-bold text-primary d-inline-flex align-items-center gap-1">
                  <Sparkles size={15} strokeWidth={2} />
                  Innings Summary &bull; {summaries[0].team} ({summaries[0].score} in {summaries[0].overs} ov)
                </span>
                <span className="badge bg-light text-secondary border text-uppercase">
                  {summaries[0].source}
                </span>
              </div>
              <ul className="mb-0 ps-3 small text-dark">
                {summaries[0].highlights.map((h, i) => (
                  <li key={i} className="mb-1">
                    {h}
                  </li>
                ))}
              </ul>
            </div>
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
            {activeTab === "ask" && <AskMatch matchId={matchId} />}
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
    </div>
  );
}
