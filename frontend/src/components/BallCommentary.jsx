import { Sparkles } from "lucide-react";

function getBallDisplay(ball) {
  if (ball.isWicket) return { label: "W", className: "kb-ball-wicket" };
  if (ball.extraType === "wide") return { label: "WD", className: "kb-ball-extra" };
  if (ball.extraType === "noball") return { label: "NB", className: "kb-ball-extra" };
  if (ball.extraType === "bye") return { label: "B", className: "kb-ball-extra" };
  if (ball.extraType === "legbye") return { label: "LB", className: "kb-ball-extra" };
  if (ball.runs === 6) return { label: "6", className: "kb-ball-six" };
  if (ball.runs === 4) return { label: "4", className: "kb-ball-four" };
  if (ball.runs === 0) return { label: "0", className: "kb-ball-dot" };
  return { label: String(ball.runs), className: "kb-ball-run" };
}

export default function BallCommentary({ balls }) {
  const ordered = [...balls].sort((a, b) => b.seq - a.seq);
  const latest = ordered[0];

  return (
    <div>
      {latest && (
        <div className="kb-ai-bar p-2 px-3 mb-3 d-flex align-items-center gap-2 small">
          <span className="text-primary fw-bold flex-shrink-0 d-inline-flex align-items-center gap-1">
            <Sparkles size={14} strokeWidth={2.2} />
            AI Commentary:
          </span>
          <span>{latest.commentary}</span>
        </div>
      )}

      {ordered.length === 0 ? (
        <div className="text-center py-4 kb-muted small">
          Waiting for the first delivery...
        </div>
      ) : (
        <div className="kb-scroll-panel pe-1">
          {ordered.map((ball, index) => {
            const display = getBallDisplay(ball);
            const isLatest = index === 0;
            return (
              <div
                key={ball.seq}
                className={`d-flex align-items-start align-items-sm-center gap-2 gap-sm-3 py-2 px-2 kb-border-bottom kb-ball-enter ${
                  isLatest ? "kb-latest-ball-row rounded-2" : ""
                }`}
              >
                <span className="small fw-semibold kb-muted flex-shrink-0" style={{ width: 36 }}>
                  {ball.over - 1}.{ball.ball}
                </span>
                <span className={`kb-ball-badge ${display.className}`}>
                  {display.label}
                </span>
                <div className="flex-grow-1 small">
                  <div className="d-flex flex-wrap align-items-center gap-2">
                    <span className={isLatest ? "fw-semibold text-dark" : "text-dark"}>
                      {ball.commentary}
                    </span>
                    {isLatest && (
                      <span className="badge bg-primary-subtle text-primary" style={{ fontSize: "0.64rem" }}>
                        LATEST
                      </span>
                    )}
                  </div>
                  {(ball.bowler || ball.batsman) && (
                    <div className="kb-muted" style={{ fontSize: "0.72rem" }}>
                      {ball.bowler} to {ball.batsman}
                    </div>
                  )}
                </div>
                <span className="kb-muted d-none d-sm-inline flex-shrink-0" style={{ fontSize: "0.74rem" }}>
                  #{ball.seq}
                </span>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
