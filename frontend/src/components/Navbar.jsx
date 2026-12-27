import { Link, NavLink, useNavigate } from "react-router-dom";
import {
  Activity,
  Home,
  LayoutDashboard,
  LogOut,
  Trophy,
  Radio,
} from "lucide-react";
import { useAuth } from "../context/AuthContext";

export default function Navbar() {
  const { user, isAuthenticated, logout } = useAuth();
  const navigate = useNavigate();

  function handleLogout() {
    logout();
    navigate("/");
  }

  return (
    <nav className="navbar navbar-expand-md navbar-light kb-navbar sticky-top">
      <div className="container py-1">
        <Link className="navbar-brand fw-bold d-flex align-items-center gap-2 fs-5 text-dark" to="/">
          <span
            className="d-inline-flex align-items-center justify-content-center rounded-3 bg-primary text-white"
            style={{ width: 32, height: 32 }}
            aria-hidden="true"
          >
            <Activity size={18} strokeWidth={2.4} />
          </span>
          <span>
            Krikbuzz <span className="kb-brand-live">Live</span>
          </span>
        </Link>

        <button
          className="navbar-toggler"
          type="button"
          data-bs-toggle="collapse"
          data-bs-target="#mainNav"
          aria-controls="mainNav"
          aria-expanded="false"
          aria-label="Toggle navigation"
        >
          <span className="navbar-toggler-icon" />
        </button>

        <div className="collapse navbar-collapse" id="mainNav">
          <ul className="navbar-nav mx-auto mb-2 mb-md-0 gap-1">
            <li className="nav-item">
              <NavLink className="nav-link kb-nav-link d-inline-flex align-items-center gap-1" to="/" end>
                <Home size={16} strokeWidth={2} />
                <span>Home</span>
              </NavLink>
            </li>
            <li className="nav-item">
              <NavLink className="nav-link kb-nav-link d-inline-flex align-items-center gap-1" to="/match/demo">
                <Radio size={16} strokeWidth={2} />
                <span>Matches</span>
              </NavLink>
            </li>
            <li className="nav-item">
              <NavLink className="nav-link kb-nav-link d-inline-flex align-items-center gap-1" to="/leaderboard">
                <Trophy size={16} strokeWidth={2} />
                <span>Leaderboard</span>
              </NavLink>
            </li>
            {isAuthenticated && (
              <li className="nav-item">
                <NavLink className="nav-link kb-nav-link d-inline-flex align-items-center gap-1" to="/dashboard">
                  <LayoutDashboard size={16} strokeWidth={2} />
                  <span>Dashboard</span>
                </NavLink>
              </li>
            )}
          </ul>

          <div className="d-flex align-items-center gap-2">
            {isAuthenticated ? (
              <div className="dropdown">
                <button
                  className="btn btn-sm d-flex align-items-center gap-2 text-dark border-0 bg-transparent dropdown-toggle"
                  type="button"
                  data-bs-toggle="dropdown"
                  aria-expanded="false"
                >
                  <span className="kb-avatar">
                    {(user.name || "U").charAt(0).toUpperCase()}
                  </span>
                  <span className="small fw-semibold d-none d-sm-inline">
                    {user.name}
                  </span>
                </button>
                <ul className="dropdown-menu dropdown-menu-end shadow border-0">
                  <li>
                    <span className="dropdown-item-text small text-uppercase text-primary fw-semibold">
                      {user.role}
                    </span>
                  </li>
                  <li>
                    <Link className="dropdown-item d-flex align-items-center gap-2" to="/dashboard">
                      <LayoutDashboard size={15} strokeWidth={2} />
                      <span>Dashboard</span>
                    </Link>
                  </li>
                  <li>
                    <hr className="dropdown-divider" />
                  </li>
                  <li>
                    <button
                      type="button"
                      className="dropdown-item text-danger d-flex align-items-center gap-2"
                      onClick={handleLogout}
                    >
                      <LogOut size={15} strokeWidth={2} />
                      <span>Logout</span>
                    </button>
                  </li>
                </ul>
              </div>
            ) : (
              <>
                <Link className="btn btn-link text-dark text-decoration-none btn-sm fw-semibold" to="/login">
                  Login
                </Link>
                <Link className="btn kb-btn-primary btn-sm px-3" to="/signup">
                  Sign Up
                </Link>
              </>
            )}
          </div>
        </div>
      </div>
    </nav>
  );
}
