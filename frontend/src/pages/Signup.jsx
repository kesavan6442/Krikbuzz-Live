import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Eye, EyeOff } from "lucide-react";
import { useAuth } from "../context/AuthContext";
import ErrorMessage from "../components/ErrorMessage";

export default function Signup() {
  const { signup } = useAuth();
  const navigate = useNavigate();

  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  async function handleSubmit(e) {
    e.preventDefault();
    setError("");

    if (password.length < 6) {
      setError("Password must be at least 6 characters.");
      return;
    }

    setLoading(true);
    try {
      await signup(name.trim(), email.trim(), password);
      navigate("/dashboard");
    } catch (err) {
      setError(err.response?.data?.error || "Could not create account.");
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
            <p className="fs-4 fw-bold mb-2 text-dark">Join the Cricket Community!</p>
            <p className="kb-muted mb-0">
              Predict &bull; Chat &bull; Enjoy
            </p>
          </div>

          <div className="col-lg-6 d-flex justify-content-center justify-content-lg-end">
            <div className="kb-auth-card p-4 w-100" style={{ maxWidth: 410 }}>
              <h2 className="h4 fw-bold text-center mb-1 text-dark">Create Account</h2>
              <p className="small kb-muted text-center mb-3">
                Be a part of Krikbuzz Live
              </p>

              <ErrorMessage message={error} onDismiss={() => setError("")} />

              <form onSubmit={handleSubmit}>
                <div className="mb-3">
                  <label htmlFor="signupName" className="visually-hidden">
                    Full Name
                  </label>
                  <input
                    id="signupName"
                    type="text"
                    className="form-control kb-input"
                    placeholder="Full Name"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    minLength={2}
                    required
                    autoComplete="name"
                  />
                </div>

                <div className="mb-3">
                  <label htmlFor="signupEmail" className="visually-hidden">
                    Email Address
                  </label>
                  <input
                    id="signupEmail"
                    type="email"
                    className="form-control kb-input"
                    placeholder="Email Address"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    required
                    autoComplete="email"
                  />
                </div>

                <div className="input-group mb-3">
                  <label htmlFor="signupPassword" className="visually-hidden">
                    Password
                  </label>
                  <input
                    id="signupPassword"
                    type={showPassword ? "text" : "password"}
                    className="form-control kb-input"
                    placeholder="Password (min 6 chars)"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    minLength={6}
                    required
                    autoComplete="new-password"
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
                  {loading ? "Creating..." : "Sign Up"}
                </button>
              </form>

              <div className="text-center small kb-muted mt-3">
                Already have an account?{" "}
                <Link to="/login" className="text-primary fw-semibold text-decoration-none">
                  Login
                </Link>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
