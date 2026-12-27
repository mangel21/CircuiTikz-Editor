import "katex/dist/katex.min.css";
import "./styles/tokens.css";
import "./styles/base.css";
import "./styles/app.css";
import "./styles/canvas.css";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import { CrashScreen } from "./components/CrashScreen";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <CrashScreen>
      <App />
    </CrashScreen>
  </StrictMode>,
);

if (import.meta.env.DEV) {
  // Handle for local browser checks; stripped from production builds.
  void Promise.all([import("./store/camera"), import("./store/editor"), import("./canvas/live"), import("./store/ui")]).then(
    ([cam, ed, lv, u]) => Object.assign(window, { __ctikz: { ...cam, ...ed, ...lv, ...u } }),
  );
}
