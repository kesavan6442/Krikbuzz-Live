import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import {
  ArrowRight,
  BarChart3,
  Globe,
  MessageSquare,
  Sparkles,
  Trophy,
} from "lucide-react";
import api from "../services/api";
import Loading from "../components/Loading";

function getTeamCode(name) {
  if (!name) return "TM";
  return name.slice(0, 3).toUpperCase();
}

const FEATURES = [
  { icon: BarChart3, label: "Live Score", to: "/match/demo" },
  { icon: Sparkles, label: "AI Commentary", to: "/match/demo" },
  { icon: Trophy, label: "Predictions", to: "/match/demo" },
  { icon: MessageSquare, label: "Fan Chat", to: "/match/demo" },
];

export default function Home() {
  const [match, setMatch] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    async function loadMatch() {
      try {
        const res = await api.get("/matches");
        const list = res.data.matches || [];
        setMatch(list.find((m) => m.matchId === "demo") || list[0] || null);
      } catch {
        setMatch(null);
      } finally {
        setLoading(false);
      }
    }

    loadMatch();
  }, []);

  const isWorldBatting = String(match?.battingTeam || "")
    .toLowerCase()
    .includes("world");

  return (
    <div className="container py-4">
      <section className="kb-hero p-4 p-md-5 d-flex flex-column justify-content-between">
        <img
          src="/hero-stadium-light.jpg"
          alt="Cricket batsman raising bat inside a crowded sunlit stadium"
          className="kb-hero-img"
        />
        <div className="kb-hero-overlay" />

        <div className="kb-hero-content my-3">
          <h1 className="display-4 fw-bold mb-1 text-dark">
            Krikbuzz <span className="kb-brand-live">Live</span>
          </h1>
          <p className="fs-3 fw-bold mb-2 text-dark">
            Feel Every Ball. <span className="kb-brand-live">Live!</span>
          </p>
          <p className="kb-muted mb-4" style={{ maxWidth: 420 }}>
            Real-time scores, AI commentary, predictions &amp; leaderboard.
          </p>
          <Link
            to="/match/demo"
            className="btn kb-btn-primary btn-lg px-4 rounded-pill d-inline-flex align-items-center gap-2"
          >
            <span>Watch Live Match</span>
            <ArrowRight size={18} strokeWidth={2.2} />
          </Link>
        </div>

        <div className="kb-hero-content row g-3 mt-4 align-items-stretch">
          <div className="col-lg-5">
            <Link
              to="/match/demo"
              className="kb-card p-3 d-block text-decoration-none h-100"
            >
              <div className="d-flex align-items-center justify-content-between mb-3">
                <span className="badge kb-live-badge d-inline-flex align-items-center gap-1 px-2 py-1">
                  <span className="kb-live-dot" aria-hidden="true" />
                  LIVE
                </span>
                <span className="small kb-muted fw-semibold">Demo Match</span>
              </div>

              {loading ? (
                <Loading message="Loading..." />
              ) : match ? (
                <div className="d-flex align-items-center justify-content-between gap-2">
                  <div className="d-flex align-items-center gap-2">
                    {isWorldBatting ? (
                      <span className="kb-team-globe" aria-hidden="true">
                        <Globe size={22} strokeWidth={2} />
                      </span>
                    ) : (
                      <span className="kb-team-flag-a">
                        {getTeamCode(match.battingTeam)}
                      </span>
                    )}
                    <div>
                      <div className="small kb-muted fw-semibold">
                        {match.battingTeam}
                      </div>
                      <div className="h4 fw-bold mb-0 text-dark">
                        {match.runs}/{match.wickets}
                      </div>
                      <div className="small kb-muted">({match.overs} ov)</div>
                    </div>
                  </div>

                  <span className="badge bg-light text-secondary rounded-circle p-2 fw-bold">
                    VS
                  </span>

                  <div className="d-flex align-items-center gap-2 text-end">
                    <div>
                      <div className="small kb-muted fw-semibold">
                        {match.bowlingTeam}
                      </div>
                      <div className="fw-bold text-dark">Inn {match.innings}</div>
                      <div className="small kb-muted">
                        RR {Number(match.runRate || 0).toFixed(2)}
                      </div>
                    </div>
                    {!isWorldBatting ? (
                      <span className="kb-team-globe" aria-hidden="true">
                        <Globe size={22} strokeWidth={2} />
                      </span>
                    ) : (
                      <span className="kb-team-flag-a">
                        {getTeamCode(match.bowlingTeam)}
                      </span>
                    )}
                  </div>
                </div>
              ) : (
                <div className="small kb-muted text-center py-3">
                  Match unavailable
                </div>
              )}
            </Link>
          </div>

          <div className="col-lg-7">
            <div className="kb-card p-3 h-100">
              <div className="fw-bold mb-2 text-dark">Key Features</div>
              <div className="row g-2">
                {FEATURES.map(({ icon: Icon, label, to }) => (
                  <div className="col-6 col-sm-3" key={label}>
                    <Link
                      to={to}
                      className="kb-feature-tile text-decoration-none"
                    >
                      <span className="kb-feature-icon" aria-hidden="true">
                        <Icon size={18} strokeWidth={2} />
                      </span>
                      <span>{label}</span>
                    </Link>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
