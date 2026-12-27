import { useState, useRef, useEffect } from "react";
import { Mic, MicOff, Send, Sparkles, X } from "lucide-react";
import api from "../services/api";

const QUICK_QUESTIONS = [
  "Top scorer?",
  "Current score?",
  "Most wickets?",
  "Extras?",
];

// Floating AI assistant button that opens a compact, grounded match chat popup
export default function FloatingAiChat({ matchId, matchLabel = "Live Match" }) {
  const [open, setOpen] = useState(false);
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  const [listening, setListening] = useState(false);
  const [messages, setMessages] = useState([
    {
      id: "welcome",
      role: "ai",
      text: "Ask me anything about this match — scores, top scorer, wickets, extras, or recent overs!",
    },
  ]);

  const endRef = useRef(null);
  const recognitionRef = useRef(null);

  // Reset conversation cleanly when switching to a different match
  useEffect(() => {
    setMessages([
      {
        id: "welcome",
        role: "ai",
        text: `Ask me about ${matchLabel} — scores, top scorer, wickets, extras, or recent overs!`,
      },
    ]);
  }, [matchId, matchLabel]);

  useEffect(() => {
    if (open) {
      endRef.current?.scrollIntoView({ behavior: "smooth" });
    }
  }, [messages.length, open]);

  async function sendQuestion(rawText) {
    const question = rawText.trim();
    if (!question || loading) return;

    setInput("");
    setMessages((prev) => [
      ...prev,
      { id: `u-${Date.now()}`, role: "user", text: question },
    ]);
    setLoading(true);

    try {
      const res = await api.post(`/matches/${matchId}/ask`, { question });
      setMessages((prev) => [
        ...prev,
        {
          id: `a-${Date.now()}`,
          role: "ai",
          text: res.data.answer || "I could not find an answer for that.",
        },
      ]);
    } catch (err) {
      setMessages((prev) => [
        ...prev,
        {
          id: `e-${Date.now()}`,
          role: "ai",
          text: err.response?.data?.error || "Unable to reach AI right now.",
        },
      ]);
    } finally {
      setLoading(false);
    }
  }

  function handleSubmit(e) {
    e.preventDefault();
    sendQuestion(input);
  }

  function handleVoice() {
    if (listening && recognitionRef.current) {
      recognitionRef.current.stop();
      setListening(false);
      return;
    }

    const SpeechRecognition =
      window.SpeechRecognition || window.webkitSpeechRecognition;

    if (!SpeechRecognition) {
      setMessages((prev) => [
        ...prev,
        {
          id: `v-${Date.now()}`,
          role: "ai",
          text: "Voice input isn't supported in this browser. Try Chrome or Edge.",
        },
      ]);
      return;
    }

    const recognition = new SpeechRecognition();
    recognition.lang = "en-IN";
    recognition.interimResults = false;
    recognition.maxAlternatives = 1;

    recognition.onstart = () => setListening(true);
    recognition.onend = () => setListening(false);
    recognition.onerror = () => setListening(false);
    recognition.onresult = (event) => {
      const transcript = event.results?.[0]?.[0]?.transcript || "";
      if (transcript.trim()) sendQuestion(transcript);
    };

    recognitionRef.current = recognition;
    recognition.start();
  }

  return (
    <>
      {open && (
        <section
          className="kb-ai-popup shadow-lg"
          role="dialog"
          aria-label="Ask Krikbuzz AI"
        >
          <div className="kb-ai-popup-header d-flex align-items-center justify-content-between px-3 py-2 text-white">
            <div className="d-flex align-items-center gap-2">
              <Sparkles size={17} strokeWidth={2.2} />
              <div>
                <div className="fw-bold small lh-sm">Ask Krikbuzz AI</div>
                <div style={{ fontSize: "0.7rem", opacity: 0.85 }}>{matchLabel}</div>
              </div>
            </div>
            <button
              type="button"
              className="btn btn-sm text-white p-1 border-0 bg-transparent"
              onClick={() => setOpen(false)}
              aria-label="Close AI chat"
            >
              <X size={18} strokeWidth={2.2} />
            </button>
          </div>

          <div className="kb-ai-popup-body p-3">
            {messages.map((m) => (
              <div
                key={m.id}
                className={`d-flex mb-2 ${
                  m.role === "user" ? "justify-content-end" : "justify-content-start"
                }`}
              >
                <div
                  className={`px-3 py-2 rounded-3 small ${
                    m.role === "user" ? "kb-ai-bubble-user" : "kb-ai-bubble-bot"
                  }`}
                >
                  {m.text}
                </div>
              </div>
            ))}
            {loading && (
              <div className="d-flex justify-content-start mb-2">
                <div className="px-3 py-2 rounded-3 small kb-ai-bubble-bot kb-muted">
                  Thinking...
                </div>
              </div>
            )}
            <div ref={endRef} />
          </div>

          <div className="px-2 pt-2 pb-1 d-flex gap-1 overflow-x-auto border-top bg-white" style={{ scrollbarWidth: "none" }}>
            {QUICK_QUESTIONS.map((q) => (
              <button
                key={q}
                type="button"
                className="btn btn-sm kb-btn-soft rounded-pill py-0 px-2 flex-shrink-0"
                style={{ fontSize: "0.72rem" }}
                disabled={loading}
                onClick={() => sendQuestion(q)}
              >
                {q}
              </button>
            ))}
          </div>

          <form onSubmit={handleSubmit} className="p-2 d-flex gap-2 bg-white border-top rounded-bottom-4">
            <label htmlFor="floatingAiInput" className="visually-hidden">
              Ask AI about this match
            </label>
            <input
              id="floatingAiInput"
              type="text"
              className="form-control form-control-sm kb-input rounded-pill px-3"
              placeholder={listening ? "Listening..." : "Ask a question..."}
              value={input}
              onChange={(e) => setInput(e.target.value)}
              maxLength={300}
              disabled={loading}
            />
            <button
              type="button"
              className={`btn btn-sm rounded-circle d-inline-flex align-items-center justify-content-center flex-shrink-0 ${
                listening ? "btn-danger" : "kb-btn-soft"
              }`}
              style={{ width: 34, height: 34 }}
              onClick={handleVoice}
              disabled={loading}
              aria-label={listening ? "Stop voice input" : "Ask by voice"}
            >
              {listening ? <MicOff size={15} /> : <Mic size={15} />}
            </button>
            <button
              type="submit"
              className="btn btn-sm kb-btn-primary rounded-circle d-inline-flex align-items-center justify-content-center flex-shrink-0"
              style={{ width: 34, height: 34 }}
              disabled={loading || !input.trim()}
              aria-label="Send question"
            >
              <Send size={14} />
            </button>
          </form>
        </section>
      )}

      <button
        type="button"
        className="kb-ai-fab kb-btn-primary rounded-pill d-inline-flex align-items-center justify-content-center gap-2"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        aria-label={open ? "Close AI assistant" : "Open AI assistant"}
      >
        {open ? (
          <X size={20} strokeWidth={2.2} />
        ) : (
          <>
            <Sparkles size={19} strokeWidth={2.2} />
            <span className="fw-semibold small d-none d-sm-inline">Ask AI</span>
          </>
        )}
      </button>
    </>
  );
}
