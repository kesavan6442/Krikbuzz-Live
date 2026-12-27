import { useState, useEffect } from "react";
import { Link } from "react-router-dom";
import api from "../services/api";
import ErrorMessage from "./ErrorMessage";

const BUCKETS = ["0-5", "6-10", "11+"];

export default function PredictionCard({
  match,
  isAuthenticated,
  onPredictionSubmitted,
  refreshTrigger,
  showList = false,
}) {
  const currentOverStarted = Math.floor((match?.legalBalls || 0) / 6) + 1;
  const nextOpenOver = Math.min(match?.totalOvers || 20, currentOverStarted + 1);

  const [selectedOver, setSelectedOver] = useState(nextOpenOver);
  const [bucket, setBucket] = useState("6-10");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [myPredictions, setMyPredictions] = useState([]);

  useEffect(() => {
    setSelectedOver(nextOpenOver);
  }, [match?.innings, match?.matchId]);

  useEffect(() => {
    setSelectedOver((prev) => (prev < nextOpenOver ? nextOpenOver : prev));
  }, [nextOpenOver]);

  useEffect(() => {
    if (!isAuthenticated || !match?.matchId) {
      setMyPredictions([]);
      return;
    }

    async function loadMine() {
      try {
        const res = await api.get(`/matches/${match.matchId}/predictions/me`);
        setMyPredictions(res.data.predictions || []);
      } catch {
        // Non-fatal UI fetch error
      }
    }

    loadMine();
  }, [isAuthenticated, match?.matchId, refreshTrigger]);

  async function handleSubmit(e) {
    e.preventDefault();
    setError("");
    setSuccess("");
    if (!match) return;

    setSubmitting(true);
    try {
      await api.post(`/matches/${match.matchId}/predictions`, {
        innings: match.innings,
        over: Number(selectedOver),
        bucket,
      });

      setSuccess(`Locked: ${bucket} (Over ${selectedOver})`);
      if (onPredictionSubmitted) onPredictionSubmitted();
    } catch (err) {
      setError(err.response?.data?.error || "Prediction failed.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="kb-card p-3">
      <div className="d-flex align-items-center justify-content-between mb-2">
        <h2 className="h6 fw-bold mb-0 text-dark">Predict Next Over</h2>
        <span className="small kb-muted fw-semibold">Ov {selectedOver}</span>
      </div>

      {!isAuthenticated ? (
        <div className="text-center py-3 small kb-muted">
          <Link to="/login" className="text-primary fw-semibold text-decoration-none">
            Login
          </Link>{" "}
          to predict
        </div>
      ) : (
        <form onSubmit={handleSubmit}>
          <ErrorMessage message={error} onDismiss={() => setError("")} />
          {success && (
            <div className="alert alert-success py-1 px-2 small mb-2" role="status">
              {success}
            </div>
          )}

          <div className="d-flex align-items-center justify-content-between gap-2 mb-2">
            <label htmlFor="predictionOver" className="small kb-muted mb-0">
              How many runs?
            </label>
            <input
              id="predictionOver"
              type="number"
              className="form-control form-control-sm kb-input text-center"
              style={{ width: 68 }}
              min={nextOpenOver}
              max={match?.totalOvers || 20}
              value={selectedOver}
              onChange={(e) => setSelectedOver(e.target.value)}
              required
            />
          </div>

          <div className="row g-2 mb-3">
            {BUCKETS.map((value) => (
              <div className="col-4" key={value}>
                <button
                  type="button"
                  onClick={() => setBucket(value)}
                  className={`btn btn-sm w-100 py-2 kb-bucket-btn ${
                    bucket === value ? "active" : ""
                  }`}
                  aria-pressed={bucket === value}
                >
                  {value}
                </button>
              </div>
            ))}
          </div>

          <button
            type="submit"
            className="btn kb-btn-primary btn-sm w-100 py-2"
            disabled={submitting}
          >
            {submitting ? "Submitting..." : "Submit Prediction"}
          </button>

          {showList && myPredictions.length > 0 && (
            <div className="mt-3 pt-2 kb-border-top d-flex flex-column gap-1">
              {myPredictions.slice(0, 6).map((p) => (
                <div
                  key={p.id}
                  className="d-flex align-items-center justify-content-between small px-2 py-2 rounded bg-light"
                >
                  <span>
                    Inn {p.innings} &bull; Ov {p.over}: <strong>{p.bucket}</strong>
                  </span>
                  {p.status === "scored" ? (
                    <span
                      className={`badge ${
                        p.points === 10
                          ? "bg-success"
                          : p.points === 3
                          ? "bg-warning text-dark"
                          : "bg-secondary"
                      }`}
                    >
                      +{p.points} pts
                    </span>
                  ) : (
                    <span className="badge bg-primary">Pending</span>
                  )}
                </div>
              ))}
            </div>
          )}
        </form>
      )}
    </div>
  );
}
