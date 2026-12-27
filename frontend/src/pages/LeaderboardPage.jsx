import { useEffect, useState } from "react";
import { Link, NavLink, useNavigate } from "react-router-dom";
import {
  ArrowRight,
  Crown,
  LayoutDashboard,
  LogOut,
  Radio,
  Trophy,
} from "lucide-react";
import api from "../services/api";
import { useAuth } from "../context/AuthContext";
import Loading from "../components/Loading";
import ErrorMessage from "../components/ErrorMessage";

export default function LeaderboardPage() {
  const { user, isAuthenticated, logout } = useAuth();
  const navigate = useNavigate();

  const [matches, setMatches] = useState([]);
  const [selectedMatchId, setSelectedMatchId] = useState("");
  const [leaderboard, setLeaderboard] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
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
  }, []);

  useEffect(() => {
    if (!selectedMatchId) return;

    async function loadLeaderboard() {
      setLoading(true);
      setError("");
      try {
        const res = await api.get(`/matches/${selectedMatchId}/leaderboard`);
        setLeaderboard(res.data.leaderboard || []);
      } catch (err) {
        setError(err.response?.data?.error || "Could not load leaderboard.");
      } finally {
        setLoading(false);
      }
    }

    loadLeaderboard();
  }, [selectedMatchId]);

  const selectedMatch = matches.find((m) => m.matchId === selectedMatchId);

  function handleLogout() {
    logout();
    navigate("/");
  }

  return (
    <div className="container py-4">
      <div className="row g-4">
        {isAuthenticated && (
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
        )}

        <div className={isAuthenticated ? "col-lg-9" : "col-12"}>
          <div className="d-flex flex-wrap justify-content-between align-items-center mb-2 gap-2">
            <div>
              <h1 className="h4 fw-bold mb-0 text-dark d-inline-flex align-items-center gap-2">
                <Trophy size={22} strokeWidth={2} className="text-warning" />
                <span>Leaderboard</span>
              </h1>
              <div className="small kb-muted">
                {selectedMatch
                  ? `${selectedMatch.teamA} vs ${selectedMatch.teamB}`
                  : "Top fans across matches"}
              </div>
            </div>
            <Link
              to={selectedMatchId ? `/match/${selectedMatchId}` : "/#matches"}
              className="btn kb-btn-primary btn-sm px-3 rounded-pill d-inline-flex align-items-center gap-1"
            >
              <span>Predict Now</span>
              <ArrowRight size={14} strokeWidth={2} />
            </Link>
          </div>

          {matches.length > 0 && (
            <div
              className="d-flex gap-2 overflow-x-auto pb-2 mb-2"
              style={{ scrollbarWidth: "none" }}
              role="group"
              aria-label="Select match leaderboard"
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
          )}

          <ErrorMessage message={error} onDismiss={() => setError("")} />

          <div className="row g-3">
            <div className="col-md-8">
              <div className="kb-card h-100 overflow-hidden">
                {loading ? (
                  <Loading />
                ) : leaderboard.length === 0 ? (
                  <div className="text-center py-5 px-3">
                    <div className="kb-trophy-empty mb-3" aria-hidden="true">
                      <Trophy size={34} strokeWidth={1.8} />
                    </div>
                    <div className="kb-muted fw-semibold">No predictions yet.</div>
                  </div>
                ) : (
                  <div className="table-responsive">
                    <table className="table table-hover align-middle mb-0">
                      <thead className="table-light">
                        <tr className="small text-uppercase">
                          <th className="ps-3">#</th>
                          <th>Player</th>
                          <th className="text-end">Total Points</th>
                          <th className="text-end pe-3">Scored</th>
                        </tr>
                      </thead>
                      <tbody>
                        {leaderboard.map((row) => {
                          const isMe = user && row.userId === user.id;
                          return (
                            <tr key={row.userId} className={isMe ? "table-primary" : ""}>
                              <td className="ps-3 fw-bold">
                                {row.rank === 1 ? (
                                  <Crown size={16} strokeWidth={2.2} className="text-warning" />
                                ) : (
                                  row.rank
                                )}
                              </td>
                              <td>
                                <div className="d-flex align-items-center gap-2">
                                  <span
                                    className="kb-avatar"
                                    style={{ width: 28, height: 28, fontSize: "0.75rem" }}
                                  >
                                    {(row.name || "P").charAt(0).toUpperCase()}
                                  </span>
                                  <span className="fw-semibold">{row.name}</span>
                                </div>
                              </td>
                              <td className="text-end fw-bold">{row.totalPoints}</td>
                              <td className="text-end pe-3 text-muted">{row.scoredCount}</td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </div>

            <div className="col-md-4">
              <div className="kb-promo-card p-4 text-center h-100 d-flex flex-column justify-content-center align-items-center">
                <Trophy size={56} strokeWidth={1.6} className="text-warning mb-3" aria-hidden="true" />
                <h2 className="h5 fw-bold mb-1">Play. Predict. Win!</h2>
                <p className="small text-white-50 mb-3">
                  Top the Krikbuzz Live board.
                </p>
                <Link
                  to={selectedMatchId ? `/match/${selectedMatchId}` : "/#matches"}
                  className="btn kb-btn-primary btn-sm px-4"
                >
                  Open Live Match
                </Link>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
