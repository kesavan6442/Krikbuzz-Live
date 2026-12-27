import { createContext, useContext, useState, useEffect } from "react";
import api from "../services/api";

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(() => {
    const saved = localStorage.getItem("krikbuzz_user");
    try {
      return saved ? JSON.parse(saved) : null;
    } catch {
      return null;
    }
  });
  const [token, setToken] = useState(() => localStorage.getItem("krikbuzz_token"));
  const [checkingAuth, setCheckingAuth] = useState(Boolean(token));

  // Verify saved token on page refresh so stale/invalid tokens clear cleanly
  useEffect(() => {
    async function verifySession() {
      if (!token) {
        setCheckingAuth(false);
        return;
      }

      try {
        const res = await api.get("/auth/me");
        setUser(res.data.user);
        localStorage.setItem("krikbuzz_user", JSON.stringify(res.data.user));
      } catch {
        localStorage.removeItem("krikbuzz_token");
        localStorage.removeItem("krikbuzz_user");
        setToken(null);
        setUser(null);
      } finally {
        setCheckingAuth(false);
      }
    }

    verifySession();
  }, [token]);

  async function login(email, password) {
    const res = await api.post("/auth/login", { email, password });
    localStorage.setItem("krikbuzz_token", res.data.token);
    localStorage.setItem("krikbuzz_user", JSON.stringify(res.data.user));
    setToken(res.data.token);
    setUser(res.data.user);
    return res.data.user;
  }

  async function signup(name, email, password) {
    const res = await api.post("/auth/signup", { name, email, password });
    localStorage.setItem("krikbuzz_token", res.data.token);
    localStorage.setItem("krikbuzz_user", JSON.stringify(res.data.user));
    setToken(res.data.token);
    setUser(res.data.user);
    return res.data.user;
  }

  function logout() {
    localStorage.removeItem("krikbuzz_token");
    localStorage.removeItem("krikbuzz_user");
    setToken(null);
    setUser(null);
  }

  return (
    <AuthContext.Provider
      value={{
        user,
        token,
        isAuthenticated: Boolean(user && token),
        isAdmin: user?.role === "admin",
        checkingAuth,
        login,
        signup,
        logout,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  return useContext(AuthContext);
}
