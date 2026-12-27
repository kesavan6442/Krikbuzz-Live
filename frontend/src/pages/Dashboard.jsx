import { useEffect, useState, useCallback } from "react";
import { Link, NavLink, Navigate, useNavigate } from "react-router-dom";
import {
  ArrowRight,
  Calendar,
  CheckCircle2,
  Crown,
  LayoutDashboard,
  LogOut,
  MapPin,
  MessageSquare,
  Play,
  Radio,
  RefreshCw,
  Sparkles,
  Trophy,
  XCircle,
} from "lucide-react";
import api from "../services/api";
import { getSocket } from "../services/socket";
import { useAuth } from "../context/AuthContext";
import Loading from "../components/Loading";
import ErrorMessage from "../components/ErrorMessage";

function formatShortTime(dateStr) {
  if (!dateStr) return "";
  const dt = new Date(dateStr);
  if (Number.isNaN(dt.getTime())) return "";
  return dt.toLocaleString([], {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function getOutcomeBadge(prediction) {
  if (prediction.status !== "scored") {
    return { label: "Pending", className: "bg-info text-dark", icon: null };
  }
  if (prediction.points === 10) {
    return { label: "Won +10", className: "bg-success", icon: CheckCircle2 };
  }
  if (prediction.points === 3) {
    return { label: "Close +3", className: "bg-primary", icon: CheckCircle2 };
  }
  return { label: "Missed 0", className: "bg-secondary", icon: XCircle };
}

export default function Dashboard() {
  const { user, isAuthenticated, isAdmin, checkingAuth, logout } = useAuth();
  const navigate = useNavigate();

  const [matches, setMatches] = useState([]);
  const [selectedMatchId, setSelectedMatchId] = useState("");
  const [predictions, setPredictions] = useState([]);
  const [match, setMatch] = useState(null);
  const [leaderboard, setLeaderboard] = useState([]);
  const [chatCount, setChatCount] = useState(0);
  const [coachTip, setCoachTip] = useState(null);
  const [coachRefreshing, setCoachRefreshing] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [simMessage, setSimMessage] = useState("");
  const [simulating, setSimulating] = useState(false);

  // Load actual match list from MongoDB (no hardcoded "demo" dependency)
  useEffect(() => {
    if (!isAuthenticated) {
      setLoading(false);
      return;
    }

    async function loadMatches() {
      try {
        const res = await api.get("/matches");
        const list = res.data.matches || [];
        setMatches(list);
        if (list.length > 0) {
          const preferred = list.find((m) => m.status === "live") || list[0];
          setSelectedMatchId((prev) => prev || preferred.matchId);
        } else {
          setLoading(false);
        }
      } catch (err) {
        setError(err.response?.data?.error || "Could not load matches.");
        setLoading(false);
      }
    }

    loadMatches();
  }, [isAuthenticated]);

  // Keep live match preview and live match count synchronized in real time
  useEffect(() => {
    if (!isAuthenticated) return;
    const socket = getSocket();

    function handleConnect() {
      socket.emit("joinLobby");
    }

    function handleMatchCardUpdate(updated) {
      if (!updated || !updated.matchId) return;
      setMatches((prev) => {
        const exists = prev.some((m) => m.matchId === updated.matchId);
        if (!exists) return [...prev, updated];
        return prev.map((m) => (m.matchId === updated.matchId ? updated : m));
      });
      if (updated.matchId === selectedMatchId) {
        setMatch(updated);
      }
    }

    socket.on("connect", handleConnect);
    socket.on("matchCardUpdate", handleMatchCardUpdate);
    if (socket.connected) handleConnect();

    return () => {
      socket.emit("leaveLobby");
      socket.off("connect", handleConnect);
      socket.off("matchCardUpdate", handleMatchCardUpdate);
    };
  }, [isAuthenticated, selectedMatchId]);

  // Load user stats & preview strictly for the selected match (guarded against fast switching)
  useEffect(() => {
    if (!isAuthenticated || !selectedMatchId) return;
    let active = true;

    async function loadMatchStats() {
      setLoading(true);
      setError("");
      setSimMessage("");
      setPredictions([]);
      setLeaderboard([]);
      setChatCount(0);
      setCoachTip(null);

      try {
        const [predRes, matchRes, lbRes, chatRes, coachRes] = await Promise.all([
          api.get(`/matches/${selectedMatchId}/predictions/me`),
          api.get(`/matches/${selectedMatchId}`),
          api.get(`/matches/${selectedMatchId}/leaderboard`),
          api.get(`/matches/${selectedMatchId}/chat`),
          api.get(`/matches/${selectedMatchId}/ai-coach`).catch(() => ({ data: null })),
        ]);

        if (!active) return;

        setPredictions(predRes.data.predictions || []);
        setMatch(matchRes.data.match || null);
        setLeaderboard(lbRes.data.leaderboard || []);
        setCoachTip(coachRes?.data || null);
        const myMsgs = (chatRes.data.messages || []).filter(
          (m) => m.userId === user.id
        );
        setChatCount(myMsgs.length);
      } catch (err) {
        if (!active) return;
        setError(err.response?.data?.error || "Could not load dashboard.");
      } finally {
        if (active) setLoading(false);
      }
    }

    loadMatchStats();
    return () => {
      active = false;
    };
  }, [isAuthenticated, selectedMatchId, user?.id]);

  const handleRefreshCoach = useCallback(async () => {
    if (!selectedMatchId) return;
    setCoachRefreshing(true);
    try {
      const res = await api.get(`/matches/${selectedMatchId}/ai-coach`);
      setCoachTip(res.data);
    } catch {
      setError("Could not refresh AI Coach tip.");
    } finally {
      setCoachRefreshing(false);
    }
  }, [selectedMatchId]);

  if (checkingAuth) return <Loading />;
  if (!isAuthenticated) return <Navigate to="/login" replace />;

  const liveCount = matches.filter((m) => m.status === "live").length;
  const totalPoints = predictions.reduce((sum, p) => sum + (p.points || 0), 0);
  const myRow = leaderboard.find((r) => r.userId === user.id);

  async function handleAdminSimulate() {
    if (!selectedMatchId) return;
    setSimulating(true);
    setSimMessage("");
    setError("");
    try {
      const res = await api.post(`/matches/${selectedMatchId}/simulate`);
      const ball = res.data.ball;
      setMatch(res.data.match);
      setSimMessage(`Ball #${ball.seq}: ${ball.commentary}`);
    } catch (err) {
      setError(err.response?.data?.error || "Simulation failed.");
    } finally {
      setSimulating(false);
    }
  }

  function handleLogout() {
    logout();
    navigate("/");
  }

  const statusBadgeClass =
    match?.status === "live"
      ? "kb-live-outline"
      : match?.status === "upcoming"
      ? "bg-primary-subtle text-primary"
      : "bg-secondary-subtle text-secondary";

  return (
    <div className="container py-4">
      <div className="row g-4">
        <div className="col-lg-3 d-none d-lg-block">
          <aside className="kb-sidebar p-3 d-flex flex-column gap-2 h-100">
            <NavLink to="/dashboard" className="kb-side-link">
              <LayoutDashboard size={18} strokeWidth={2} />
              <span>Dashboard</span>
            </NavLink>
            <NavLink
              to={selectedMatchId ? `/match/${selectedMatchId}` : "/#matches"}
              className="kb-side-link"
            >
              <Radio size={18} strokeWidth={2} />
              <span>Live Match</span>
            </NavLink>
            <NavLink to="/leaderboard" className="kb-side-link">
              <Trophy size={18} strokeWidth={2} />
              <span>Leaderboard</span>
            </NavLink>
            <button
              type="button"
              onClick={handleLogout}
              className="btn kb-side-link text-start border-0 bg-transparent text-danger mt-auto"
            >
              <LogOut size={18} strokeWidth={2} />
              <span>Logout</span>
            </button>
          </aside>
        </div>

        <div className="col-lg-9 d-flex flex-column gap-3">
          {/* Greeting + Match Pill Selector */}
          <div className="kb-card p-3 p-md-4">
            <div className="d-flex flex-wrap align-items-center justify-content-between gap-3">
              <div className="d-flex align-items-center gap-3">
                <span className="kb-avatar" style={{ width: 46, height: 46, fontSize: "1.1rem" }}>
                  {(user.name || "U").charAt(0).toUpperCase()}
                </span>
                <div>
                  <h1 className="h4 fw-bold mb-0 text-dark">Hello, {user.name}!</h1>
                  <span className="small kb-muted text-uppercase fw-semibold">{user.role}</span>
                </div>
              </div>

              <div className="d-flex align-items-center gap-2">
                {isAdmin && match && match.status !== "completed" && (
                  <button
                    type="button"
                    className="btn kb-btn-primary btn-sm"
                    onClick={handleAdminSimulate}
                    disabled={simulating}
                  >
                    {simulating ? "..." : "Bowl Ball"}
                  </button>
                )}
                <div className="px-3 py-2 rounded-3 text-center bg-light border">
                  <div className="kb-muted" style={{ fontSize: "0.7rem" }}>
                    Match Points
                  </div>
                  <div className="fw-bold text-dark d-inline-flex align-items-center gap-1">
                    <Trophy size={15} strokeWidth={2.2} className="text-warning" />
                    <span>{totalPoints}</span>
                  </div>
                </div>
              </div>
            </div>

            {matches.length > 0 && (
              <div className="pt-3 mt-3 kb-border-top">
                <div className="small kb-muted fw-semibold mb-2">Select Match</div>
                <div
                  className="d-flex gap-2 overflow-x-auto pb-1"
                  style={{ scrollbarWidth: "none" }}
                  role="group"
                  aria-label="Select match"
                >
                  {matches.map((m) => {
                    const active = m.matchId === selectedMatchId;
                    return (
                      <button
                        key={m.matchId}
                        type="button"
                        onClick={() => setSelectedMatchId(m.matchId)}
                        className={`btn btn-sm rounded-pill px-3 flex-shrink-0 d-inline-flex align-items-center gap-2 ${
                          active ? "kb-btn-primary" : "kb-bucket-btn"
                        }`}
                        aria-pressed={active}
                      >
                        {m.status === "live" && (
                          <span
                            className="rounded-circle"
                            style={{
                              width: 7,
                              height: 7,
                              backgroundColor: active ? "#4ade80" : "#14b86a",
                              display: "inline-block",
                            }}
                            aria-hidden="true"
                          />
                        )}
                        <span>
                          {m.teamA} vs {m.teamB}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </div>

          <ErrorMessage message={error} onDismiss={() => setError("")} />
          {simMessage && (
            <div className="alert alert-success py-2 px-3 small mb-0">{simMessage}</div>
          )}

          {/* AI Coach Recommendation */}
          {coachTip?.tip && (
            <div className="kb-ai-bar px-3 py-2 small d-flex align-items-center justify-content-between gap-2">
              <span className="d-inline-flex align-items-start gap-2">
                <Sparkles size={15} strokeWidth={2.2} className="text-primary flex-shrink-0 mt-1" />
                <span>
                  <strong>AI Coach:</strong> {coachTip.tip}
                </span>
              </span>
              <button
                type="button"
                className="btn btn-sm kb-btn-soft p-1 rounded-circle flex-shrink-0"
                onClick={handleRefreshCoach}
                disabled={coachRefreshing}
                aria-label="Refresh AI Coach tip"
                title="Refresh AI Coach tip"
              >
                <RefreshCw size={13} strokeWidth={2.2} />
              </button>
            </div>
          )}

          {/* Dynamic KPI Cards */}
          <div className="row g-3">
            <div className="col-6 col-md-3">
              <div className="p-3 kb-kpi-card kb-kpi-blue h-100">
                <div className="small opacity-75 fw-semibold">Live Matches</div>
                <div className="h2 fw-bold mb-0">{liveCount}</div>
                <span className="kb-kpi-watermark" aria-hidden="true">
                  <Play size={34} strokeWidth={2} />
                </span>
              </div>
            </div>
            <div className="col-6 col-md-3">
              <div className="p-3 kb-kpi-card kb-kpi-green h-100">
                <div className="small opacity-75 fw-semibold">Predictions</div>
                <div className="h2 fw-bold mb-0">{loading ? "—" : predictions.length}</div>
                <span className="kb-kpi-watermark" aria-hidden="true">
                  <CheckCircle2 size={34} strokeWidth={2} />
                </span>
              </div>
            </div>
            <div className="col-6 col-md-3">
              <div className="p-3 kb-kpi-card kb-kpi-purple h-100">
                <div className="small opacity-75 fw-semibold">Chat Messages</div>
                <div className="h2 fw-bold mb-0">{loading ? "—" : chatCount}</div>
                <span className="kb-kpi-watermark" aria-hidden="true">
                  <MessageSquare size={34} strokeWidth={2} />
                </span>
              </div>
            </div>
            <div className="col-6 col-md-3">
              <div className="p-3 kb-kpi-card kb-kpi-orange h-100">
                <div className="small opacity-75 fw-semibold">Rank</div>
                <div className="h2 fw-bold mb-0">
                  {loading ? "—" : myRow ? `#${myRow.rank}` : "-"}
                </div>
                <span className="kb-kpi-watermark" aria-hidden="true">
                  <Crown size={34} strokeWidth={2} />
                </span>
              </div>
            </div>
          </div>

          <div className="row g-3">
            {/* Recent Activity with Outcomes, Actual Runs, and Timestamps */}
            <div className="col-md-7">
              <div className="kb-card p-3 h-100">
                <div className="d-flex justify-content-between align-items-center mb-3">
                  <h2 className="h6 fw-bold mb-0 text-dark">Your Recent Activity</h2>
                  <Link
                    to="/leaderboard"
                    className="small text-primary text-decoration-none fw-semibold d-inline-flex align-items-center gap-1"
                  >
                    <span>View All</span>
                    <ArrowRight size={14} strokeWidth={2} />
                  </Link>
                </div>

                {loading ? (
                  <Loading message="Loading activity..." />
                ) : predictions.length === 0 ? (
                  <div className="py-4 text-center">
                    <Calendar size={34} strokeWidth={1.6} className="text-secondary opacity-50 mb-2" />
                    <div className="small kb-muted mb-2">
                      No predictions for this match yet.
                    </div>
                    {selectedMatchId && (
                      <Link
                        to={`/match/${selectedMatchId}`}
                        className="btn kb-btn-soft btn-sm rounded-pill px-3"
                      >
                        Make a Prediction
                      </Link>
                    )}
                  </div>
                ) : (
                  <div className="d-flex flex-column gap-2">
                    {predictions.slice(0, 6).map((p) => {
                      const badge = getOutcomeBadge(p);
                      const Icon = badge.icon;
                      return (
                        <div
                          key={p.id}
                          className="d-flex align-items-center justify-content-between gap-2 p-2 px-3 rounded-3 bg-light"
                        >
                          <div>
                            <div className="small text-dark fw-semibold d-inline-flex align-items-center gap-2">
                              <Trophy size={14} strokeWidth={2} className="text-warning flex-shrink-0" />
                              <span>
                                Inn {p.innings}, Ov {p.over} &bull; Pick {p.bucket}
                              </span>
                            </div>
                            <div className="kb-muted ps-4" style={{ fontSize: "0.72rem" }}>
                              {p.status === "scored" && p.actualRuns !== null
                                ? `Actual: ${p.actualRuns} runs`
                                : "Awaiting over result"}
                              {p.createdAt && ` • ${formatShortTime(p.createdAt)}`}
                            </div>
                          </div>
                          <span
                            className={`badge d-inline-flex align-items-center gap-1 flex-shrink-0 ${badge.className}`}
                          >
                            {Icon && <Icon size={11} strokeWidth={2.5} />}
                            {badge.label}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>

            {/* Enhanced Match Preview Card */}
            <div className="col-md-5">
              <div className="kb-card p-3 h-100 d-flex flex-column justify-content-between">
                <div>
                  <div className="d-flex justify-content-between align-items-center mb-2 gap-2">
                    <span className="small fw-bold text-dark">Match Preview</span>
                    <div className="d-flex align-items-center gap-1">
                      {match?.format && (
                        <span className="badge bg-light text-dark border">
                          {match.format}
                        </span>
                      )}
                      <span className={`badge px-2 py-1 text-uppercase ${statusBadgeClass}`}>
                        {match?.status || "—"}
                      </span>
                    </div>
                  </div>

                  {loading ? (
                    <Loading message="Loading match..." />
                  ) : match ? (
                    <div className="py-2">
                      <div className="small kb-muted mb-1">{match.name}</div>
                      <div className="fw-bold text-dark mb-2">
                        {match.teamA} vs {match.teamB}
                      </div>

                      {match.status === "upcoming" ? (
                        <div className="small text-primary fw-semibold d-inline-flex align-items-center gap-1 mb-2">
                          <Calendar size={14} strokeWidth={2} />
                          <span>{formatShortTime(match.startTime) || "Schedule TBA"}</span>
                        </div>
                      ) : (
                        <>
                          <div className="d-flex align-items-baseline justify-content-between py-1">
                            <span className="small fw-semibold text-dark">
                              {match.battingTeam}
                            </span>
                            <span>
                              <span className="h4 fw-bold text-primary mb-0">
                                {match.runs}/{match.wickets}
                              </span>{" "}
                              <span className="small kb-muted">({match.overs} ov)</span>
                            </span>
                          </div>

                          <div className="d-flex align-items-baseline justify-content-between small kb-muted mb-2">
                            <span>{match.bowlingTeam}</span>
                            <span>
                              {Number.isFinite(match.firstInningsScore)
                                ? `${match.firstInningsScore} (Inn 1)`
                                : `Inn ${match.innings}`}
                            </span>
                          </div>

                          {match.status === "completed" && match.result ? (
                            <div className="small fw-semibold text-primary mb-2">
                              {match.result}
                            </div>
                          ) : (
                            <div className="small kb-muted mb-2">
                              CRR:{" "}
                              <strong className="text-dark">
                                {Number(match.runRate || 0).toFixed(2)}
                              </strong>
                              {match.innings === 2 && Number.isFinite(match.target) && (
                                <>
                                  {" "}
                                  &bull; Target:{" "}
                                  <strong className="text-dark">{match.target}</strong>
                                </>
                              )}
                            </div>
                          )}
                        </>
                      )}

                      <div className="small kb-muted d-inline-flex align-items-center gap-1">
                        <MapPin size={13} strokeWidth={2} />
                        <span>{match.venue}</span>
                      </div>
                    </div>
                  ) : (
                    <div className="small kb-muted py-4 text-center">
                      No match selected.
                    </div>
                  )}
                </div>

                <Link
                  to={selectedMatchId ? `/match/${selectedMatchId}` : "/#matches"}
                  className="btn kb-btn-soft btn-sm w-100 mt-3 d-inline-flex align-items-center justify-content-center gap-1"
                >
                  <span>View Match</span>
                  <ArrowRight size={14} strokeWidth={2} />
                </Link>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
