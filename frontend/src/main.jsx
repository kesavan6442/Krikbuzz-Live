import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "bootstrap/dist/css/bootstrap.min.css";
import "bootstrap/dist/js/bootstrap.bundle.min.js";
import "./index.css";
import App from "./App.jsx";

// Service Worker:
// - In PRODUCTION: register for offline scorecard PWA support.
// - In DEVELOPMENT: unregister any old cached worker so Vite always shows the latest UI immediately.
if ("serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    if (import.meta.env.PROD) {
      navigator.serviceWorker.register("/sw.js").catch(() => {});
    } else {
      navigator.serviceWorker.getRegistrations().then((regs) => {
        for (const reg of regs) reg.unregister();
      });
      if (window.caches) {
        caches.keys().then((keys) => {
          for (const key of keys) {
            if (key.startsWith("krikbuzz-live-")) caches.delete(key);
          }
        });
      }
    }
  });
}

createRoot(document.getElementById("root")).render(
  <StrictMode>
    <App />
  </StrictMode>
);
