import { Navigate } from "react-router-dom";
import { useAuth } from "../context/AuthContext";
import Loading from "./Loading";

// Frontend route guard for admin pages (security is ALWAYS enforced on the backend too)
export default function AdminRoute({ children }) {
  const { isAuthenticated, isAdmin, checkingAuth } = useAuth();

  if (checkingAuth) {
    return (
      <div className="container py-5">
        <Loading message="Verifying access..." />
      </div>
    );
  }

  if (!isAuthenticated) {
    return <Navigate to="/login" replace />;
  }

  if (!isAdmin) {
    return <Navigate to="/dashboard" replace />;
  }

  return children;
}
