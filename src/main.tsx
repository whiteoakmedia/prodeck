import React from "react";
import ReactDOM from "react-dom/client";
import { initCrashReports } from "./lib/crashReports";
import { startUsageCount } from "./lib/usageCount";
import { IS_DEMO, IS_SHOTS } from "./lib/demo";
import { loadLanguage } from "./lib/i18n";

initCrashReports({ demo: IS_DEMO, shots: IS_SHOTS });
startUsageCount({ demo: IS_DEMO, shots: IS_SHOTS });

// The app loads after the dictionary: many labels are built once, when their
// file loads.
async function start() {
  await loadLanguage();
  const [{ default: App }, { ErrorBoundary }] = await Promise.all([import("./App"), import("./components/ErrorBoundary")]);
  ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
    <React.StrictMode>
      <ErrorBoundary>
        <App />
      </ErrorBoundary>
    </React.StrictMode>,
  );
}
void start();
