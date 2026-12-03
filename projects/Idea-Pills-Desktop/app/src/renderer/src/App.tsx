import { PanelApp } from "./panel/PanelApp";
import { SettingsApp } from "./settings/SettingsApp";
import { RecorderApp } from "./recorder/RecorderApp";
import { BubbleApp } from "./bubble/BubbleApp";
import { ScrimApp } from "./scrim/ScrimApp";
import { HotzoneApp } from "./hotzone/HotzoneApp";

function route(): string {
  return window.location.hash.replace(/^#\/?/, "") || "panel";
}

const TITLES: Record<string, string> = {
  panel: "Idea-Pills-Desktop",
  settings: "设置 · Idea-Pills-Desktop",
  recorder: "语音录制 · Idea-Pills-Desktop",
  bubble: "Idea-Pills-Desktop",
  scrim: "Idea-Pills-Desktop",
  hotzone: "Idea-Pills-Desktop"
};

export function App() {
  document.title = TITLES[route()] ?? "Idea-Pills-Desktop";
  switch (route()) {
    case "settings":
      return <SettingsApp />;
    case "recorder":
      return <RecorderApp />;
    case "bubble":
      return <BubbleApp />;
    case "scrim":
      return <ScrimApp />;
    case "hotzone":
      return <HotzoneApp />;
    default:
      return <PanelApp />;
  }
}
