import { Link, NavLink, useNavigate } from "react-router-dom";
import {
  Home,
  LayoutDashboard,
  LogOut,
  Shield,
  Trophy,
  Radio,
} from "lucide-react";
import { useAuth } from "../context/AuthContext";

export default function Navbar() {
  const { user, isAuthenticated, isAdmin, logout } = useAuth();
  const navigate = useNavigate();

  function handleLogout() {
    logout();
    navigate("/");
  }

  return (
    <nav className="navbar navbar-light kb-navbar sticky-top">
      <div className="container py-1 d-flex align-items-center justify-content-between">
        <Link className="navbar-brand fw-bold d-flex align-items-center gap-2 fs-5 text-dark mb-0" to="/">
          <img
            src="/krikbuzz-logo.jpg"
            alt="Krikbuzz Live logo"
            className="rounded-3 shadow-sm"
            style={{ width: 34, height: 34, objectFit: "cover" }}
          />
          <span>
            Krikbuzz <span className="kb-brand-live">Live</span>
          </span>
        </Link>

        {/* Desktop center navigation (mobile uses MobileBottomNav instead) */}
        <ul className="navbar-nav d-none d-lg-flex flex-row mx-auto gap-1">
          <li className="nav-item">
            <NavLink className="nav-link kb-nav-link d-inline-flex align-items-center gap-1" to="/" end>
              <Home size={16} strokeWidth={2} />
              <span>Home</span>
            </NavLink>
          </li>
          <li className="nav-item">
            <a className="nav-link kb-nav-link d-inline-flex align-items-center gap-1" href="/#matches">
              <Radio size={16} strokeWidth={2} />
              <span>Matches</span>
            </a>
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
          {isAdmin && (
            <li className="nav-item">
              <NavLink className="nav-link kb-nav-link d-inline-flex align-items-center gap-1" to="/admin">
                <Shield size={16} strokeWidth={2} />
                <span>Admin</span>
              </NavLink>
            </li>
          )}
        </ul>

        {/* Always-visible right profile avatar dropdown (or Login / Sign Up) */}
        <div className="d-flex align-items-center gap-2">
          {isAuthenticated ? (
            <div className="dropdown">
              <button
                className="btn btn-sm d-flex align-items-center gap-2 text-dark border-0 bg-transparent p-0"
                type="button"
                data-bs-toggle="dropdown"
                aria-expanded="false"
                aria-label="Open profile menu"
              >
                <span className="kb-avatar">
                  {(user.name || "U").charAt(0).toUpperCase()}
                </span>
                <span className="small fw-semibold d-none d-sm-inline">
                  {user.name}
                </span>
              </button>
              <ul className="dropdown-menu dropdown-menu-end shadow border-0 mt-2">
                <li>
                  <span className="dropdown-item-text fw-semibold text-dark small pb-0">
                    {user.name}
                  </span>
                </li>
                <li>
                  <span className="dropdown-item-text small text-uppercase text-primary fw-semibold pt-0">
                    {user.role}
                  </span>
                </li>
                <li>
                  <hr className="dropdown-divider" />
                </li>
                <li>
                  <Link className="dropdown-item d-flex align-items-center gap-2" to="/dashboard">
                    <LayoutDashboard size={15} strokeWidth={2} />
                    <span>Dashboard</span>
                  </Link>
                </li>
                {isAdmin && (
                  <li>
                    <Link className="dropdown-item d-flex align-items-center gap-2 text-primary fw-semibold" to="/admin">
                      <Shield size={15} strokeWidth={2} />
                      <span>Admin Console</span>
                    </Link>
                  </li>
                )}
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
              <Link className="btn btn-link text-dark text-decoration-none btn-sm fw-semibold px-2" to="/login">
                Login
              </Link>
              <Link className="btn kb-btn-primary btn-sm px-3" to="/signup">
                Sign Up
              </Link>
            </>
          )}
        </div>
      </div>
    </nav>
  );
}
