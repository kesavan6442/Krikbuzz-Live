import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Eye, EyeOff } from "lucide-react";
import { useAuth } from "../context/AuthContext";
import ErrorMessage from "../components/ErrorMessage";

export default function Login() {
  const { login } = useAuth();
  const navigate = useNavigate();

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  async function handleSubmit(e) {
    e.preventDefault();
    setError("");
    setLoading(true);

    try {
      await login(email.trim(), password);
      navigate("/dashboard");
    } catch (err) {
      setError(err.response?.data?.error || "Invalid email or password.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="container py-4">
      <div className="kb-auth-wrapper p-4 p-md-5 d-flex align-items-center">
        <img
          src="/hero-stadium-light.jpg"
          alt="Cricket stadium under blue sky"
          className="kb-auth-bg"
        />
        <div className="kb-auth-overlay" />

        <div className="row align-items-center w-100 position-relative g-4" style={{ zIndex: 2 }}>
          <div className="col-lg-6 text-center text-lg-start">
            <img
              src="/krikbuzz-logo.jpg"
              alt="Krikbuzz Live logo"
              className="rounded-4 shadow mb-3"
              style={{ width: 88, height: 88, objectFit: "cover" }}
            />
            <h1 className="display-5 fw-bold mb-2 text-dark">
              Krikbuzz <span className="kb-brand-live">Live</span>
            </h1>
            <p className="fs-5 kb-muted mb-3">
              Login to continue your cricket journey
            </p>
            <span className="badge bg-primary-subtle text-primary border border-primary-subtle px-3 py-2 fw-semibold">
              Cricket Unites Us!
            </span>
          </div>

          <div className="col-lg-6 d-flex justify-content-center justify-content-lg-end">
            <div className="kb-auth-card p-4 w-100" style={{ maxWidth: 410 }}>
              <h2 className="h4 fw-bold text-center mb-1 text-dark">Welcome Back!</h2>
              <p className="small kb-muted text-center mb-3">
                Access live matches &amp; predictions
              </p>

              <ErrorMessage message={error} onDismiss={() => setError("")} />

              <form onSubmit={handleSubmit}>
                <div className="mb-3">
                  <label htmlFor="loginEmail" className="visually-hidden">
                    Email
                  </label>
                  <input
                    id="loginEmail"
                    type="email"
                    className="form-control kb-input"
                    placeholder="Enter your email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    required
                    autoComplete="email"
                  />
                </div>

                <div className="input-group mb-3">
                  <label htmlFor="loginPassword" className="visually-hidden">
                    Password
                  </label>
                  <input
                    id="loginPassword"
                    type={showPassword ? "text" : "password"}
                    className="form-control kb-input"
                    placeholder="Enter your password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    required
                    autoComplete="current-password"
                  />
                  <button
                    type="button"
                    className="btn btn-outline-secondary d-inline-flex align-items-center"
                    onClick={() => setShowPassword((s) => !s)}
                    aria-label={showPassword ? "Hide password" : "Show password"}
                  >
                    {showPassword ? <EyeOff size={16} strokeWidth={2} /> : <Eye size={16} strokeWidth={2} />}
                  </button>
                </div>

                <button
                  type="submit"
                  className="btn kb-btn-primary w-100 py-2"
                  disabled={loading}
                >
                  {loading ? "Logging in..." : "Login"}
                </button>
              </form>

              <div className="text-center small kb-muted mt-3">
                Don&apos;t have an account?{" "}
                <Link to="/signup" className="text-primary fw-semibold text-decoration-none">
                  Sign Up
                </Link>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
