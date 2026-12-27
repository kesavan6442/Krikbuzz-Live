import { useState, useEffect } from "react";
import { Link } from "react-router-dom";
import { CheckCircle2, Flame, Sparkles, XCircle } from "lucide-react";
import api from "../services/api";
import ErrorMessage from "./ErrorMessage";

const BUCKETS = ["0-5", "6-10", "11+"];

function getStreak(predictions) {
  let streak = 0;
  for (const p of predictions) {
    if (p.status !== "scored") continue;
    if (p.points > 0) streak += 1;
    else break;
  }
  return streak;
}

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
  const [aiHint, setAiHint] = useState(null);
  const [hintLoading, setHintLoading] = useState(false);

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

  async function handleGetAiHint() {
    if (!match?.matchId) return;
    setHintLoading(true);
    setError("");
    try {
      const res = await api.get(`/matches/${match.matchId}/ai-prediction-hint`);
      setAiHint(res.data);
      if (BUCKETS.includes(res.data.bucket)) {
        setBucket(res.data.bucket);
      }
    } catch {
      setError("Could not load AI hint.");
    } finally {
      setHintLoading(false);
    }
  }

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

  const streak = getStreak(myPredictions);
  const parsedSelectedOver = Number(selectedOver);
  const isOverValid =
    Number.isInteger(parsedSelectedOver) &&
    parsedSelectedOver >= nextOpenOver &&
    parsedSelectedOver <= (match?.totalOvers || 20);
  const alreadyPredictedSelected = myPredictions.some(
    (p) => p.innings === match?.innings && p.over === parsedSelectedOver
  );
  // Find next unpredicted open over for one-click jump
  let nextUnpredictedOver = null;
  for (let ov = nextOpenOver; ov <= (match?.totalOvers || 20); ov++) {
    const taken = myPredictions.some(
      (p) => p.innings === match?.innings && p.over === ov
    );
    if (!taken) {
      nextUnpredictedOver = ov;
      break;
    }
  }

  return (
    <div className="kb-card p-3">
      <div className="d-flex align-items-center justify-content-between mb-2">
        <h2 className="h6 fw-bold mb-0 text-dark">Predict Next Over</h2>
        <div className="d-flex align-items-center gap-2">
          {streak > 0 && (
            <span className="badge bg-warning-subtle text-warning-emphasis border border-warning-subtle d-inline-flex align-items-center gap-1">
              <Flame size={12} strokeWidth={2.2} />
              {streak}
            </span>
          )}
          <span className="small kb-muted fw-semibold">Ov {selectedOver}</span>
        </div>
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
            <div className="d-flex align-items-center gap-2">
              <button
                type="button"
                className="btn btn-sm kb-btn-soft py-0 px-2 d-inline-flex align-items-center gap-1"
                style={{ fontSize: "0.74rem" }}
                onClick={handleGetAiHint}
                disabled={hintLoading}
              >
                <Sparkles size={12} strokeWidth={2.2} />
                {hintLoading ? "..." : "AI Hint"}
              </button>
              <input
                id="predictionOver"
                type="number"
                className="form-control form-control-sm kb-input text-center"
                style={{ width: 62 }}
                min={nextOpenOver}
                max={match?.totalOvers || 20}
                value={selectedOver}
                onChange={(e) => {
                  setSelectedOver(e.target.value);
                  setError("");
                  setSuccess("");
                }}
                required
              />
            </div>
          </div>

          {aiHint && (
            <div className="kb-ai-bar px-2 py-2 mb-2 small d-flex align-items-start gap-2">
              <Sparkles size={13} strokeWidth={2.2} className="text-primary flex-shrink-0 mt-1" />
              <div>
                <strong>AI Pick: {aiHint.bucket}</strong> &mdash; {aiHint.reason}
              </div>
            </div>
          )}

          <div className="row g-2 mb-3">
            {BUCKETS.map((value) => (
              <div className="col-4" key={value}>
                <button
                  type="button"
                  onClick={() => {
                    setBucket(value);
                    setError("");
                    setSuccess("");
                  }}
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

          {alreadyPredictedSelected && (
            <div className="small text-primary bg-primary-subtle rounded-2 px-2 py-1 mb-2 d-flex align-items-center justify-content-between gap-2 fw-semibold">
              <span>Already predicted Over {parsedSelectedOver}.</span>
              {nextUnpredictedOver && (
                <button
                  type="button"
                  className="btn btn-sm btn-primary py-0 px-2"
                  style={{ fontSize: "0.7rem" }}
                  onClick={() => {
                    setSelectedOver(nextUnpredictedOver);
                    setError("");
                    setSuccess("");
                  }}
                >
                  Pick Ov {nextUnpredictedOver}
                </button>
              )}
            </div>
          )}

          <button
            type="submit"
            className="btn kb-btn-primary btn-sm w-100 py-2"
            disabled={submitting || !isOverValid || alreadyPredictedSelected}
          >
            {submitting
              ? "Submitting..."
              : alreadyPredictedSelected
              ? `Locked for Over ${parsedSelectedOver}`
              : "Submit Prediction"}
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
                    {p.status === "scored" && p.actualRuns !== null && (
                      <span className="kb-muted"> (actual: {p.actualRuns})</span>
                    )}
                  </span>
                  {p.status === "scored" ? (
                    <span
                      className={`badge d-inline-flex align-items-center gap-1 ${
                        p.points === 10
                          ? "bg-success"
                          : p.points === 3
                          ? "bg-primary"
                          : "bg-secondary"
                      }`}
                    >
                      {p.points > 0 ? (
                        <CheckCircle2 size={11} strokeWidth={2.5} />
                      ) : (
                        <XCircle size={11} strokeWidth={2.5} />
                      )}
                      {p.points === 10
                        ? "Won +10"
                        : p.points === 3
                        ? "Close +3"
                        : "Missed 0"}
                    </span>
                  ) : (
                    <span className="badge bg-info text-dark">Pending</span>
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
