import { NavLink } from "react-router-dom";
import { Home, LayoutDashboard, LogIn, Radio, Trophy } from "lucide-react";
import { useAuth } from "../context/AuthContext";

// Fixed bottom tab navigation bar for mobile & tablet viewports (< 992px)
export default function MobileBottomNav() {
  const { isAuthenticated } = useAuth();

  return (
    <nav className="kb-mobile-nav d-lg-none" aria-label="Mobile navigation">
      <NavLink to="/" end className="kb-mobile-nav-item">
        <Home size={20} strokeWidth={2} />
        <span>Home</span>
      </NavLink>

      <a href="/#matches" className="kb-mobile-nav-item">
        <Radio size={20} strokeWidth={2} />
        <span>Matches</span>
      </a>

      <NavLink to="/leaderboard" className="kb-mobile-nav-item">
        <Trophy size={20} strokeWidth={2} />
        <span>Board</span>
      </NavLink>

      {isAuthenticated ? (
        <NavLink to="/dashboard" className="kb-mobile-nav-item">
          <LayoutDashboard size={20} strokeWidth={2} />
          <span>Dashboard</span>
        </NavLink>
      ) : (
        <NavLink to="/login" className="kb-mobile-nav-item">
          <LogIn size={20} strokeWidth={2} />
          <span>Login</span>
        </NavLink>
      )}
    </nav>
  );
}
