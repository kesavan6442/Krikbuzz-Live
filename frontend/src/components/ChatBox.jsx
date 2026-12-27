import { useState, useRef, useEffect } from "react";
import { Link } from "react-router-dom";
import { Sparkles } from "lucide-react";
import api from "../services/api";
import ErrorMessage from "./ErrorMessage";

export default function ChatBox({ matchId, messages, isAuthenticated }) {
  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");
  const [recap, setRecap] = useState("");
  const [recapLoading, setRecapLoading] = useState(false);
  const endRef = useRef(null);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages.length]);

  async function handleRecap() {
    setRecapLoading(true);
    setError("");
    try {
      const res = await api.get(`/matches/${matchId}/chat/ai-recap`);
      setRecap(res.data.recap || "");
    } catch {
      setError("Could not generate chat recap.");
    } finally {
      setRecapLoading(false);
    }
  }

  async function handleSend(e) {
    e.preventDefault();
    setError("");

    const trimmed = text.trim();
    if (!trimmed) return;

    setSending(true);
    try {
      await api.post(`/matches/${matchId}/chat`, { text: trimmed });
      setText("");
    } catch (err) {
      setError(err.response?.data?.error || "Could not send message.");
    } finally {
      setSending(false);
    }
  }

  return (
    <div>
      <div className="d-flex justify-content-between align-items-center mb-2">
        <span className="small kb-muted">AI moderated &bull; 5 msg / 10s</span>
        <button
          type="button"
          className="btn btn-sm kb-btn-soft py-0 px-2 d-inline-flex align-items-center gap-1"
          style={{ fontSize: "0.74rem" }}
          onClick={handleRecap}
          disabled={recapLoading}
        >
          <Sparkles size={12} strokeWidth={2.2} />
          {recapLoading ? "..." : "AI Recap"}
        </button>
      </div>

      {recap && (
        <div className="kb-ai-bar px-3 py-2 mb-2 small d-flex align-items-start gap-2">
          <Sparkles size={13} strokeWidth={2.2} className="text-primary flex-shrink-0 mt-1" />
          <span>{recap}</span>
        </div>
      )}

      <div className="kb-chat-panel rounded-3 p-2 mb-3" aria-live="polite">
        {messages.length === 0 ? (
          <div className="text-center py-4 kb-muted small">No messages yet</div>
        ) : (
          messages.map((msg) => (
            <div key={msg.id} className="mb-2 rounded-2 p-2 bg-white border border-light shadow-sm">
              <div className="d-flex justify-content-between align-items-center">
                <strong className="small text-primary">{msg.username}</strong>
                <span className="kb-muted" style={{ fontSize: "0.7rem" }}>
                  {new Date(msg.createdAt).toLocaleTimeString([], {
                    hour: "2-digit",
                    minute: "2-digit",
                  })}
                </span>
              </div>
              <div className="small text-dark text-break">{msg.text}</div>
            </div>
          ))
        )}
        <div ref={endRef} />
      </div>

      <ErrorMessage message={error} onDismiss={() => setError("")} />

      {!isAuthenticated ? (
        <div className="small kb-muted text-center">
          <Link to="/login" className="text-primary fw-semibold text-decoration-none">
            Login
          </Link>{" "}
          to chat
        </div>
      ) : (
        <form onSubmit={handleSend} className="d-flex gap-2">
          <label htmlFor="chatInput" className="visually-hidden">
            Chat message
          </label>
          <input
            id="chatInput"
            type="text"
            className="form-control form-control-sm kb-input"
            placeholder="Write a message..."
            maxLength={300}
            value={text}
            onChange={(e) => setText(e.target.value)}
            disabled={sending}
          />
          <button
            type="submit"
            className="btn kb-btn-primary btn-sm px-3"
            disabled={sending || !text.trim()}
          >
            {sending ? "..." : "Send"}
          </button>
        </form>
      )}
    </div>
  );
}
