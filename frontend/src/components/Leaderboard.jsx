import { Link } from "react-router-dom";
import { ArrowRight, Crown, Trophy } from "lucide-react";

export default function Leaderboard({ leaderboard, currentUserId, compact = false }) {
  const rows = compact ? leaderboard.slice(0, 5) : leaderboard;

  return (
    <div className="kb-card p-3">
      <div className="d-flex align-items-center justify-content-between mb-3">
        <h2 className="h6 fw-bold mb-0 text-dark d-inline-flex align-items-center gap-2">
          <Trophy size={16} strokeWidth={2} className="text-warning" />
          <span>Leaderboard</span>
        </h2>
        {compact && (
          <Link
            to="/leaderboard"
            className="small text-primary text-decoration-none fw-semibold d-inline-flex align-items-center gap-1"
          >
            <span>View All</span>
            <ArrowRight size={14} strokeWidth={2} />
          </Link>
        )}
      </div>

      {rows.length === 0 ? (
        <div className="text-center py-4">
          <div className="kb-trophy-empty mb-2" aria-hidden="true">
            <Trophy size={30} strokeWidth={1.8} />
          </div>
          <div className="small kb-muted">No entries yet</div>
        </div>
      ) : (
        <div className="d-flex flex-column gap-2">
          {rows.map((row) => {
            const isMe = currentUserId && row.userId === currentUserId;
            return (
              <div
                key={row.userId}
                className="d-flex align-items-center justify-content-between px-2 py-2 rounded-3"
                style={{
                  background: isMe ? "#e6f0ff" : "#f6f9fe",
                  border: isMe ? "1px solid #9dc3ff" : "1px solid #e7effa",
                }}
              >
                <div className="d-flex align-items-center gap-2">
                  <span
                    className="small fw-bold text-center text-warning d-inline-flex align-items-center justify-content-center"
                    style={{ width: 22 }}
                  >
                    {row.rank === 1 ? <Crown size={15} strokeWidth={2.2} /> : row.rank}
                  </span>
                  <span className="kb-avatar" style={{ width: 26, height: 26, fontSize: "0.7rem" }}>
                    {(row.name || "P").charAt(0).toUpperCase()}
                  </span>
                  <span className="small fw-semibold text-dark">{row.name}</span>
                </div>
                <span className="small fw-bold text-dark">{row.totalPoints} pts</span>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
