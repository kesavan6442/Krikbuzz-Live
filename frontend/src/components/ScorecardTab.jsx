// Live Batting/Bowling Scorecard + Over-by-Over Manhattan Runs Chart (pure CSS bars)
export default function ScorecardTab({ scorecard, battingTeam, bowlingTeam }) {
  if (!scorecard) {
    return (
      <div className="text-center py-4 small kb-muted">
        Loading scorecard...
      </div>
    );
  }

  const batters = scorecard.batters || [];
  const bowlers = scorecard.bowlers || [];
  const overs = scorecard.overSummaries || [];
  const maxRuns = Math.max(10, ...overs.map((o) => o.runs));

  return (
    <div className="d-flex flex-column gap-4">
      {/* Over-by-Over Runs Chart */}
      <div>
        <div className="d-flex align-items-center justify-content-between mb-2">
          <h3 className="h6 fw-bold mb-0 text-dark">Runs Per Over</h3>
          <span className="small kb-muted">Red dot = wicket</span>
        </div>
        {overs.length === 0 ? (
          <div className="small kb-muted py-3 text-center bg-light rounded-3">
            No completed overs yet
          </div>
        ) : (
          <div
            className="d-flex align-items-end gap-2 p-3 bg-light rounded-3 border overflow-x-auto"
            style={{ minHeight: 150 }}
          >
            {overs.map((o) => {
              const heightPx = Math.max(10, Math.round((o.runs / maxRuns) * 95));
              return (
                <div
                  key={o.over}
                  className="d-flex flex-column align-items-center flex-shrink-0"
                  style={{ width: 26 }}
                  title={`Over ${o.over}: ${o.runs} runs, ${o.wickets} wkt`}
                >
                  {o.wickets > 0 && (
                    <span
                      className="rounded-circle bg-danger mb-1"
                      style={{ width: 7, height: 7 }}
                    />
                  )}
                  <span className="fw-semibold" style={{ fontSize: "0.68rem", color: "#334155" }}>
                    {o.runs}
                  </span>
                  <div
                    className="w-100 rounded-top"
                    style={{
                      height: heightPx,
                      background:
                        o.runs >= 11
                          ? "linear-gradient(180deg, #14b86a, #0e8e51)"
                          : o.runs >= 6
                          ? "linear-gradient(180deg, #1d75ff, #0b58d1)"
                          : "linear-gradient(180deg, #94a3b8, #64748b)",
                    }}
                  />
                  <span className="kb-muted mt-1" style={{ fontSize: "0.68rem" }}>
                    {o.over}
                  </span>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Batting Table */}
      <div>
        <h3 className="h6 fw-bold mb-2 text-dark">{battingTeam} — Batting</h3>
        {batters.length === 0 ? (
          <div className="small kb-muted py-2">No batting stats yet</div>
        ) : (
          <div className="table-responsive">
            <table className="table table-sm align-middle mb-0">
              <thead className="table-light small">
                <tr>
                  <th>Batter</th>
                  <th className="text-end">R</th>
                  <th className="text-end">B</th>
                  <th className="text-end">4s</th>
                  <th className="text-end">6s</th>
                  <th className="text-end">SR</th>
                </tr>
              </thead>
              <tbody className="small">
                {batters.map((b) => (
                  <tr key={b.name}>
                    <td className="fw-semibold">{b.name}</td>
                    <td className="text-end fw-bold">{b.runs}</td>
                    <td className="text-end">{b.balls}</td>
                    <td className="text-end">{b.fours}</td>
                    <td className="text-end">{b.sixes}</td>
                    <td className="text-end">{b.strikeRate}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Bowling Table */}
      <div>
        <h3 className="h6 fw-bold mb-2 text-dark">{bowlingTeam} — Bowling</h3>
        {bowlers.length === 0 ? (
          <div className="small kb-muted py-2">No bowling stats yet</div>
        ) : (
          <div className="table-responsive">
            <table className="table table-sm align-middle mb-0">
              <thead className="table-light small">
                <tr>
                  <th>Bowler</th>
                  <th className="text-end">O</th>
                  <th className="text-end">R</th>
                  <th className="text-end">W</th>
                  <th className="text-end">Econ</th>
                </tr>
              </thead>
              <tbody className="small">
                {bowlers.map((bw) => (
                  <tr key={bw.name}>
                    <td className="fw-semibold">{bw.name}</td>
                    <td className="text-end">{bw.overs}</td>
                    <td className="text-end">{bw.runsConceded}</td>
                    <td className="text-end fw-bold">{bw.wickets}</td>
                    <td className="text-end">{bw.economy}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
