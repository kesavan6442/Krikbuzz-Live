import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import {
  ArrowRight,
  BarChart3,
  Calendar,
  Globe,
  MapPin,
  MessageSquare,
  Sparkles,
  Trophy,
} from "lucide-react";
import api from "../services/api";
import { getSocket } from "../services/socket";
import Loading from "../components/Loading";

const FILTERS = [
  { id: "all", label: "All Matches" },
  { id: "live", label: "Live" },
  { id: "upcoming", label: "Upcoming" },
  { id: "completed", label: "Completed" },
];

const FEATURES = [
  { icon: BarChart3, label: "Live Score", to: "#matches" },
  { icon: Sparkles, label: "AI Commentary", to: "#matches" },
  { icon: Trophy, label: "Predictions", to: "#matches" },
  { icon: MessageSquare, label: "Fan Chat", to: "#matches" },
];

function getTeamCode(name) {
  if (!name) return "TM";
  return name.slice(0, 3).toUpperCase();
}

function renderTeamBadge(name, variant = "a") {
  if (String(name || "").toLowerCase().includes("world")) {
    return (
      <span className="kb-team-globe" aria-hidden="true">
        <Globe size={20} strokeWidth={2} />
      </span>
    );
  }
  return (
    <span className={variant === "a" ? "kb-team-flag-a" : "kb-team-flag-b"}>
      {getTeamCode(name)}
    </span>
  );
}

function formatSchedule(dateStr) {
  if (!dateStr) return "Schedule TBA";
  const dt = new Date(dateStr);
  if (Number.isNaN(dt.getTime())) return "Schedule TBA";
  return dt.toLocaleString([], {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export default function Home() {
  const [matches, setMatches] = useState([]);
  const [filter, setFilter] = useState("all");
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    async function loadMatches() {
      try {
        const res = await api.get("/matches");
        setMatches(res.data.matches || []);
      } catch {
        setMatches([]);
      } finally {
        setLoading(false);
      }
    }

    loadMatches();
  }, []);

  // Live lobby updates so match cards reflect real-time score changes without refreshing
  useEffect(() => {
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
    }

    socket.on("connect", handleConnect);
    socket.on("matchCardUpdate", handleMatchCardUpdate);
    if (socket.connected) handleConnect();

    return () => {
      socket.emit("leaveLobby");
      socket.off("connect", handleConnect);
      socket.off("matchCardUpdate", handleMatchCardUpdate);
    };
  }, []);

  const featuredMatch =
    matches.find((m) => m.status === "live") || matches[0] || null;

  const filteredMatches =
    filter === "all"
      ? matches
      : matches.filter((m) => m.status === filter);

  const counts = {
    all: matches.length,
    live: matches.filter((m) => m.status === "live").length,
    upcoming: matches.filter((m) => m.status === "upcoming").length,
    completed: matches.filter((m) => m.status === "completed").length,
  };

  return (
    <div className="container py-4">
      <section className="kb-hero p-4 p-md-5 d-flex flex-column justify-content-between mb-4">
        <img
          src="/hero-stadium-light.jpg"
          alt="Cricket batsman raising bat inside a crowded sunlit stadium"
          className="kb-hero-img"
        />
        <div className="kb-hero-overlay" />

        <div className="kb-hero-content my-2 my-md-3">
          <div className="d-flex align-items-center gap-2 gap-sm-3 mb-2">
            <img
              src="/krikbuzz-logo.jpg"
              alt="Krikbuzz Live logo"
              className="rounded-4 shadow d-none d-sm-block"
              style={{ width: 64, height: 64, objectFit: "cover" }}
            />
            <h1 className="display-4 fw-bold mb-0 text-dark">
              Krikbuzz <span className="kb-brand-live">Live</span>
            </h1>
          </div>
          <p className="fs-3 fw-bold mb-2 text-dark">
            Feel Every Ball.{" "}
            <span className="kb-brand-live kb-live-underline">Live!</span>
          </p>
          <p className="kb-muted mb-3 mb-md-4" style={{ maxWidth: 420 }}>
            Real-time scores, AI commentary, predictions &amp; leaderboard.
          </p>
          <Link
            to={featuredMatch ? `/match/${featuredMatch.matchId}` : "/match/demo"}
            className="btn kb-btn-primary btn-lg px-4 rounded-pill d-inline-flex align-items-center gap-2"
          >
            <span>Watch Live Match</span>
            <ArrowRight size={18} strokeWidth={2.2} />
          </Link>
        </div>

        <div className="kb-hero-content row g-3 mt-4 align-items-stretch">
          <div className="col-lg-5">
            {featuredMatch ? (
              <Link
                to={`/match/${featuredMatch.matchId}`}
                className="kb-card p-3 d-block text-decoration-none h-100"
              >
                <div className="d-flex align-items-center justify-content-between mb-3">
                  <span
                    className={`badge d-inline-flex align-items-center gap-1 px-2 py-1 ${
                      featuredMatch.status === "live"
                        ? "kb-live-badge"
                        : featuredMatch.status === "upcoming"
                        ? "bg-primary-subtle text-primary rounded-pill"
                        : "bg-secondary-subtle text-secondary rounded-pill"
                    }`}
                  >
                    {featuredMatch.status === "live" && (
                      <span className="kb-live-dot" aria-hidden="true" />
                    )}
                    {(featuredMatch.status || "live").toUpperCase()}
                  </span>
                  <span className="small kb-muted fw-semibold">
                    {featuredMatch.format || "T20"}
                  </span>
                </div>

                <div className="d-flex align-items-center justify-content-between gap-2">
                  <div className="d-flex align-items-center gap-2">
                    {renderTeamBadge(featuredMatch.battingTeam, "a")}
                    <div>
                      <div className="small kb-muted fw-semibold">
                        {featuredMatch.battingTeam}
                      </div>
                      <div className="h4 fw-bold mb-0 text-dark">
                        {featuredMatch.runs}/{featuredMatch.wickets}
                      </div>
                      <div className="small kb-muted">({featuredMatch.overs} ov)</div>
                    </div>
                  </div>

                  <span className="badge bg-light text-secondary rounded-circle p-2 fw-bold">
                    VS
                  </span>

                  <div className="d-flex align-items-center gap-2 text-end">
                    <div>
                      <div className="small kb-muted fw-semibold">
                        {featuredMatch.bowlingTeam}
                      </div>
                      <div className="fw-bold text-dark">
                        Inn {featuredMatch.innings}
                      </div>
                      <div className="small kb-muted">
                        RR {Number(featuredMatch.runRate || 0).toFixed(2)}
                      </div>
                    </div>
                    {renderTeamBadge(featuredMatch.bowlingTeam, "b")}
                  </div>
                </div>
              </Link>
            ) : (
              <div className="kb-card p-3 h-100 d-flex align-items-center justify-content-center">
                {loading ? <Loading message="Loading..." /> : <span className="small kb-muted">No matches available</span>}
              </div>
            )}
          </div>

          <div className="col-lg-7">
            <div className="kb-card p-3 h-100">
              <div className="fw-bold mb-2 text-dark">Key Features</div>
              <div className="row g-2">
                {FEATURES.map(({ icon: Icon, label, to }) => (
                  <div className="col-6 col-sm-3" key={label}>
                    <a
                      href={to}
                      className="kb-feature-tile text-decoration-none"
                    >
                      <span className="kb-feature-icon" aria-hidden="true">
                        <Icon size={18} strokeWidth={2} />
                      </span>
                      <span>{label}</span>
                    </a>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Multi-Match Directory & Filters */}
      <section id="matches" aria-label="Matches">
        <div className="d-flex flex-wrap align-items-center justify-content-between gap-2 mb-3">
          <h2 className="h5 fw-bold mb-0 text-dark">Matches</h2>
          <div className="d-flex flex-wrap gap-2" role="group" aria-label="Filter matches by status">
            {FILTERS.map((item) => (
              <button
                key={item.id}
                type="button"
                className={`btn btn-sm rounded-pill px-3 fw-semibold ${
                  filter === item.id ? "kb-btn-primary" : "kb-bucket-btn"
                }`}
                onClick={() => setFilter(item.id)}
                aria-pressed={filter === item.id}
              >
                {item.label}{" "}
                <span className="opacity-75 ms-1">{counts[item.id]}</span>
              </button>
            ))}
          </div>
        </div>

        {loading ? (
          <Loading message="Loading matches..." />
        ) : filteredMatches.length === 0 ? (
          <div className="kb-card p-4 text-center kb-muted small">
            No {filter === "all" ? "" : filter} matches found.
          </div>
        ) : (
          <div className="row g-3">
            {filteredMatches.map((m) => (
              <div className="col-md-6 col-lg-4" key={m.matchId}>
                <Link
                  to={`/match/${m.matchId}`}
                  className="kb-card p-3 d-flex flex-column justify-content-between text-decoration-none h-100"
                >
                  <div>
                    <div className="d-flex align-items-center justify-content-between gap-2 mb-2">
                      <span
                        className={`badge d-inline-flex align-items-center gap-1 px-2 py-1 ${
                          m.status === "live"
                            ? "kb-live-badge"
                            : m.status === "upcoming"
                            ? "bg-primary-subtle text-primary rounded-pill"
                            : "bg-secondary-subtle text-secondary rounded-pill"
                        }`}
                      >
                        {m.status === "live" && (
                          <span className="kb-live-dot" aria-hidden="true" />
                        )}
                        {(m.status || "live").toUpperCase()}
                      </span>
                      <span className="badge bg-light text-dark border">
                        {m.format || "T20"}
                      </span>
                    </div>

                    <div className="small kb-muted fw-semibold mb-2">
                      {m.name}
                    </div>

                    <div className="d-flex align-items-center justify-content-between gap-2 py-2 kb-border-bottom">
                      <div className="d-flex align-items-center gap-2">
                        {renderTeamBadge(m.battingTeam, "a")}
                        <div>
                          <div className="fw-semibold text-dark small">
                            {m.battingTeam}
                          </div>
                          <div className="h5 fw-bold mb-0 text-dark">
                            {m.status === "upcoming"
                              ? "—"
                              : `${m.runs}/${m.wickets}`}
                          </div>
                        </div>
                      </div>
                      <span className="small kb-muted fw-semibold">
                        {m.status === "upcoming" ? "vs" : `(${m.overs} ov)`}
                      </span>
                    </div>

                    <div className="d-flex align-items-center justify-content-between gap-2 pt-2">
                      <div className="d-flex align-items-center gap-2">
                        {renderTeamBadge(m.bowlingTeam, "b")}
                        <span className="fw-semibold text-dark small">
                          {m.bowlingTeam}
                        </span>
                      </div>
                      {Number.isFinite(m.firstInningsScore) && (
                        <span className="small kb-muted fw-semibold">
                          {m.firstInningsScore}
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="pt-3 mt-2 kb-border-top d-flex flex-column gap-1 small">
                    <span className="kb-muted d-inline-flex align-items-center gap-1">
                      <MapPin size={13} strokeWidth={2} />
                      <span className="text-truncate">{m.venue}</span>
                    </span>
                    {m.status === "completed" && m.result && (
                      <span className="fw-semibold text-primary">{m.result}</span>
                    )}
                    {m.status === "upcoming" && (
                      <span className="text-primary fw-semibold d-inline-flex align-items-center gap-1">
                        <Calendar size={13} strokeWidth={2} />
                        {formatSchedule(m.startTime)}
                      </span>
                    )}
                    {m.status === "live" && (
                      <span className="fw-semibold text-success d-inline-flex align-items-center justify-content-between">
                        <span>RR {Number(m.runRate || 0).toFixed(2)}</span>
                        <span>Open →</span>
                      </span>
                    )}
                  </div>
                </Link>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
