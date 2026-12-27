import { useState, useRef } from "react";
import { Mic, MicOff, Sparkles } from "lucide-react";
import api from "../services/api";
import ErrorMessage from "./ErrorMessage";

const QUICK_QUESTIONS = [
  "Top scorer?",
  "Current score?",
  "Most wickets?",
  "Extras?",
];

export default function AskMatch({ matchId }) {
  const [question, setQuestion] = useState("");
  const [answer, setAnswer] = useState("");
  const [loading, setLoading] = useState(false);
  const [listening, setListening] = useState(false);
  const [error, setError] = useState("");
  const recognitionRef = useRef(null);

  async function submitQuestion(qText) {
    const trimmed = qText.trim();
    if (!trimmed) return;

    setQuestion(trimmed);
    setError("");
    setLoading(true);

    try {
      const res = await api.post(`/matches/${matchId}/ask`, { question: trimmed });
      setAnswer(res.data.answer);
    } catch (err) {
      setError(err.response?.data?.error || "Request failed.");
    } finally {
      setLoading(false);
    }
  }

  function handleFormSubmit(e) {
    e.preventDefault();
    submitQuestion(question);
  }

  // Bonus: Voice "Ask the Match" via browser Web Speech API
  function handleVoiceToggle() {
    setError("");

    if (listening && recognitionRef.current) {
      recognitionRef.current.stop();
      setListening(false);
      return;
    }

    const SpeechRecognition =
      window.SpeechRecognition || window.webkitSpeechRecognition;

    if (!SpeechRecognition) {
      setError("Voice input is not supported in this browser. Try Chrome or Edge.");
      return;
    }

    const recognition = new SpeechRecognition();
    recognition.lang = "en-IN";
    recognition.interimResults = false;
    recognition.maxAlternatives = 1;

    recognition.onstart = () => setListening(true);
    recognition.onend = () => setListening(false);
    recognition.onerror = () => {
      setListening(false);
      setError("Could not capture voice input. Please try again.");
    };
    recognition.onresult = (event) => {
      const transcript = event.results?.[0]?.[0]?.transcript || "";
      if (transcript.trim()) {
        submitQuestion(transcript);
      }
    };

    recognitionRef.current = recognition;
    recognition.start();
  }

  return (
    <div>
      <div className="d-flex flex-wrap gap-2 mb-3">
        {QUICK_QUESTIONS.map((q) => (
          <button
            key={q}
            type="button"
            className="btn btn-sm kb-bucket-btn px-3"
            disabled={loading}
            onClick={() => submitQuestion(q)}
          >
            {q}
          </button>
        ))}
      </div>

      <form onSubmit={handleFormSubmit} className="d-flex gap-2 mb-3">
        <label htmlFor="askInput" className="visually-hidden">
          Ask about the match
        </label>
        <input
          id="askInput"
          type="text"
          className="form-control form-control-sm kb-input"
          placeholder={listening ? "Listening..." : "Ask the match..."}
          value={question}
          onChange={(e) => setQuestion(e.target.value)}
          maxLength={300}
          disabled={loading}
        />
        <button
          type="button"
          className={`btn btn-sm d-inline-flex align-items-center justify-content-center ${
            listening ? "btn-danger" : "kb-btn-soft"
          }`}
          onClick={handleVoiceToggle}
          disabled={loading}
          aria-label={listening ? "Stop voice input" : "Ask by voice"}
          title={listening ? "Stop listening" : "Ask by voice"}
        >
          {listening ? <MicOff size={16} strokeWidth={2} /> : <Mic size={16} strokeWidth={2} />}
        </button>
        <button
          type="submit"
          className="btn kb-btn-primary btn-sm px-3"
          disabled={loading || !question.trim()}
        >
          {loading ? "..." : "Ask"}
        </button>
      </form>

      <ErrorMessage message={error} onDismiss={() => setError("")} />

      {answer && (
        <div className="kb-ai-bar p-3 small d-flex align-items-start gap-2" role="status">
          <span className="text-primary fw-bold d-inline-flex align-items-center gap-1 flex-shrink-0">
            <Sparkles size={14} strokeWidth={2.2} />
            AI:
          </span>
          <span>{answer}</span>
        </div>
      )}
    </div>
  );
}
