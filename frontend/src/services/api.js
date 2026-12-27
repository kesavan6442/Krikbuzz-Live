import axios from "axios";

// Base URL comes from frontend/.env (VITE_API_URL)
export const API_BASE_URL =
  import.meta.env.VITE_API_URL || "http://localhost:5000";

const api = axios.create({
  baseURL: `${API_BASE_URL}/api`,
  headers: {
    "Content-Type": "application/json",
  },
});

// Automatically attach the JWT token to every outgoing request if logged in
api.interceptors.request.use((config) => {
  const token = localStorage.getItem("krikbuzz_token");
  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

export default api;
