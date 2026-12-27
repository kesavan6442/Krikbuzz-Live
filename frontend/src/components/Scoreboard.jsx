import { Bell, BellOff, Globe } from "lucide-react";

function toOvers(legalBalls, oversProp) {
  if (oversProp) return oversProp;
  const safe = Math.max(0, Number(legalBalls) || 0);
  return `${Math.floor(safe / 6)}.${safe % 6}`;
}

function getTeamCode(name) {
  if (!name) return "TM";
  return name.slice(0, 3).toUpperCase();
}

export default function Scoreboard({
  match,
  connected,
  isAdmin,
  simulating,
  onSimulateBall,
  alertsEnabled,
  onToggleAlerts,
  thisOverBalls = [],
  momentum = null,
}) {
  if (!match) return null;

  const oversText = toOvers(match.legalBalls, match.overs);
  const isWorldBatting = String(match.battingTeam).toLowerCase().includes("world");
  const isChase = match.innings === 2 && Number.isFinite(match.target) && match.target > 0;
  const totalBalls = (Number(match.totalOvers) || 20) * 6;
  const ballsRemaining =
    Number.isFinite(match.ballsRemaining)
      ? match.ballsRemaining
      : Math.max(0, totalBalls - (Number(match.legalBalls) || 0));
  const runsRequired = isChase
    ? Number.isFinite(match.runsRequired)
      ? match.runsRequired
      : Math.max(0, match.target - (Number(match.runs) || 0))
    : null;
  const requiredRunRate = isChase
    ? Number.isFinite(match.requiredRunRate)
      ? match.requiredRunRate
      : runsRequired === 0
      ? 0
      : ballsRemaining > 0
      ? Number(((runsRequired * 6) / ballsRemaining).toFixed(2))
      : null
    : null;

  return (
    <section className="kb-scoreboard p-3 p-md-4" aria-label="Live scoreboard" aria-live="polite">
      <div className="d-flex flex-wrap align-items-center justify-content-between gap-2 mb-3">
        <div className="d-flex align-items-center gap-2">
          <span className="badge kb-live-badge d-inline-flex align-items-center gap-1 px-2 py-1">
            <span className="kb-live-dot" aria-hidden="true" />
            {(match.status || "live").toUpperCase()}
          </span>
          <span className="fw-bold text-dark">
            {match.teamA} vs {match.teamB}
          </span>
        </div>

        <div className="d-flex align-items-center gap-2">
          <span className="small kb-muted d-none d-sm-inline">{match.venue}</span>
          <span
            className={
              connected ? "kb-connected-badge" : "badge bg-warning text-dark rounded-pill"
            }
          >
            {connected ? "Connected" : "Reconnecting"}
          </span>
          {onToggleAlerts && (
            <button
              type="button"
              className={`btn btn-sm rounded-pill d-inline-flex align-items-center gap-1 ${
                alertsEnabled ? "kb-btn-soft" : "btn-outline-secondary"
              }`}
              onClick={onToggleAlerts}
              aria-pressed={alertsEnabled}
              title="Wicket push notifications"
            >
              {alertsEnabled ? (
                <Bell size={14} strokeWidth={2} />
              ) : (
                <BellOff size={14} strokeWidth={2} />
              )}
              <span className="d-none d-sm-inline">
                {alertsEnabled ? "Alerts On" : "Alerts"}
              </span>
            </button>
          )}
          {isAdmin && onSimulateBall && (
            <button
              type="button"
              className="btn kb-btn-primary btn-sm"
              onClick={onSimulateBall}
              disabled={simulating}
            >
              {simulating ? "..." : "Bowl Ball"}
            </button>
          )}
        </div>
      </div>

      <div className="row align-items-center g-3 py-2 kb-border-bottom">
        <div className="col-sm-6">
          <div className="d-flex align-items-center gap-3">
            {isWorldBatting ? (
              <span className="kb-team-globe" aria-hidden="true">
                <Globe size={22} strokeWidth={2} />
              </span>
            ) : (
              <span className="kb-team-flag-a">{getTeamCode(match.battingTeam)}</span>
            )}
            <div>
              <div className="small kb-muted fw-semibold">{match.battingTeam}</div>
              <div className="d-flex align-items-baseline gap-2">
                <span className="kb-score-big">
                  {match.runs}/{match.wickets}
                </span>
                <span className="kb-muted small fw-semibold">({oversText} ov)</span>
              </div>
            </div>
          </div>
        </div>

        <div className="col-sm-6">
          <div className="d-flex align-items-center justify-content-sm-end gap-3">
            <div className="text-sm-end">
              <div className="small kb-muted fw-semibold">{match.bowlingTeam}</div>
              <div className="fw-bold fs-5 text-dark">
                {isChase && Number.isFinite(match.firstInningsScore)
                  ? `${match.firstInningsScore} (Inn 1)`
                  : `Innings ${match.innings}`}
              </div>
              {isChase && (
                <div className="small text-primary fw-semibold">
                  Target: {match.target}
                </div>
              )}
            </div>
            {!isWorldBatting ? (
              <span className="kb-team-globe" aria-hidden="true">
                <Globe size={22} strokeWidth={2} />
              </span>
            ) : (
              <span className="kb-team-flag-b">{getTeamCode(match.bowlingTeam)}</span>
            )}
          </div>
        </div>
      </div>

      {isChase && (
        <div className="kb-chase-strip mt-3 px-3 py-2 d-flex flex-wrap align-items-center justify-content-between gap-2 small">
          <span className="fw-bold text-primary">
            {runsRequired === 0
              ? `${match.battingTeam} reached the target!`
              : ballsRemaining === 0 || match.wickets >= 10
              ? `Innings complete — ${runsRequired} short of target ${match.target}`
              : `${match.battingTeam} need ${runsRequired} run${runsRequired === 1 ? "" : "s"} in ${ballsRemaining} ball${ballsRemaining === 1 ? "" : "s"}`}
          </span>
          <div className="d-flex flex-wrap align-items-center gap-3">
            <span>
              <span className="kb-muted">Target:</span>{" "}
              <strong className="text-dark">{match.target}</strong>
            </span>
            {requiredRunRate !== null && runsRequired > 0 && (
              <span>
                <span className="kb-muted">RRR:</span>{" "}
                <strong className="text-dark">{requiredRunRate.toFixed(2)}</strong>
              </span>
            )}
          </div>
        </div>
      )}

      <div className="d-flex flex-wrap justify-content-between gap-3 pt-3 small">
        <span>
          <span className="kb-muted">CRR:</span>{" "}
          <strong className="text-dark">{Number(match.runRate || 0).toFixed(2)}</strong>
        </span>
        {isChase && requiredRunRate !== null && (
          <span>
            <span className="kb-muted">RRR:</span>{" "}
            <strong className="text-primary">{requiredRunRate.toFixed(2)}</strong>
          </span>
        )}
        <span>
          <span className="kb-muted">Overs:</span>{" "}
          <strong className="text-dark">
            {oversText} / {match.totalOvers}
          </strong>
        </span>
        <span>
          <span className="kb-muted">Innings:</span>{" "}
          <strong className="text-dark">{match.innings} of 2</strong>
        </span>
      </div>

      {thisOverBalls.length > 0 && (
        <div className="d-flex flex-wrap align-items-center gap-2 pt-3 mt-2 kb-border-top">
          <span className="small kb-muted fw-semibold me-1">
            Over {Math.floor((match.legalBalls || 0) / 6) + 1}:
          </span>
          {thisOverBalls.map((b) => {
            const label = b.isWicket
              ? "W"
              : b.extraType === "wide"
              ? "WD"
              : b.extraType === "noball"
              ? "NB"
              : b.extraType === "bye"
              ? "B"
              : b.extraType === "legbye"
              ? "LB"
              : String(b.runs ?? 0);
            const cls = b.isWicket
              ? "kb-ball-wicket"
              : b.extraType
              ? "kb-ball-extra"
              : b.runs === 6
              ? "kb-ball-six"
              : b.runs === 4
              ? "kb-ball-four"
              : b.runs === 0
              ? "kb-ball-dot"
              : "kb-ball-run";
            return (
              <span
                key={b.seq}
                title={b.commentary}
                aria-label={b.commentary}
                className={`kb-ball-badge ${cls}`}
                style={{ width: 28, height: 28, fontSize: "0.7rem" }}
              >
                {label}
              </span>
            );
          })}
        </div>
      )}

      {momentum && (
        <div className="pt-3 mt-2 kb-border-top">
          <div className="d-flex justify-content-between align-items-center small mb-1 gap-2">
            <span className="fw-semibold text-primary">
              {match.battingTeam} {momentum.battingPct}%
            </span>
            <span className="kb-muted text-center" style={{ fontSize: "0.7rem" }}>
              Est. Win Prob. (Estimate)
            </span>
            <span className="fw-semibold text-secondary text-end">
              {match.bowlingTeam} {momentum.bowlingPct}%
            </span>
          </div>
          <div className="progress" style={{ height: 7 }}>
            <div
              className="progress-bar bg-primary"
              style={{ width: `${momentum.battingPct}%` }}
              role="progressbar"
              aria-label={`Estimated win probability for ${match.battingTeam}`}
              aria-valuenow={momentum.battingPct}
              aria-valuemin="0"
              aria-valuemax="100"
            />
          </div>
        </div>
      )}
    </section>
  );
}
