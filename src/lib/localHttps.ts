import { tr } from "./i18n";

// Words for the secure local address's state (localhttps.rs Status.phase).

export function localPhaseLabel(phase: string): { text: string; tone: "online" | "" | "bad" } {
  switch (phase) {
    case "serving":
      return { text: tr("on"), tone: "online" };
    case "claimed":
    case "addressing":
    case "certifying":
      return { text: tr("setting up"), tone: "" };
    case "error":
      return { text: tr("needs attention"), tone: "bad" };
    default:
      return { text: tr("off"), tone: "" };
  }
}
