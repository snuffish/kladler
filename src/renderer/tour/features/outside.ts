import type { FeatureGroup } from "./feature.js";

/** What happens outside the window, which the Tour can only tell about. */
export const OUTSIDE: FeatureGroup = {
  name: "Outside the window",
  features: [
    {
      id: "dock-menu",
      name: "Dock menu",
      does: "Right-click MoonVane's icon in the Dock to start a session in a folder you used recently.",
      wayIn: "Right-click the Dock icon.",
      needs: "A Mac.",
      noDemonstration: "macOS draws this menu outside MoonVane's window, so the Tour can't play it here.",
    },
    {
      id: "status-ring",
      name: "Status ring in the menu bar",
      does: "A dot shows while something waits, and its menu answers the cards.",
      wayIn: "The menu bar. Settings › Needs you & alerts turns it on and off.",
      settings: ["statusRing"],
      noDemonstration: "It stands in the system's menu bar, outside MoonVane's window, so the Tour can't play it here.",
    },
    {
      id: "answer-panel",
      name: "Answer in a panel",
      does: "A small window with the oldest card, to answer it while MoonVane is minimised.",
      wayIn: "The status ring's menu.",
      noDemonstration: "It is a window of its own, which shows while this one is out of sight.",
    },
    {
      id: "notification-that-answers",
      name: "A notification that answers",
      does: "Its buttons are the card's answers, so you can answer without opening MoonVane.",
      wayIn:
        "Comes when a card opens while MoonVane is out of sight. Settings › Needs you & alerts turns it on and off.",
      settings: ["notifications"],
      noDemonstration: "Your system shows it, and only while MoonVane is out of sight.",
    },
    {
      id: "badge-bounce-chime",
      name: "Badge, bounce and chime",
      does: "The app icon counts what waits. On a Mac it can bounce, and a chime can tell you too.",
      wayIn: "Comes when a card opens while MoonVane is out of sight. Settings › Needs you & alerts has each.",
      settings: ["dockBadge", "dockBounce", "sound"],
      noDemonstration: "They happen on the app's icon and in your speakers while MoonVane is out of sight.",
    },
    {
      id: "next-card-from-any-app",
      name: "The next waiting card, from any app",
      does: "Brings MoonVane forward on the next card that waits, whatever app you are in.",
      wayIn: "The key in any app. Settings › Keyboard turns it on and off.",
      keys: "⌥⌘J",
      shortcuts: ["Everywhere: Go to the next card that waits, from any app"],
      settings: ["systemJump"],
      noDemonstration: "It starts in another app, outside MoonVane's window, so the Tour can't play it here.",
    },
    {
      id: "moonvane-in-a-terminal",
      name: "moonvane . in a terminal",
      does: "Opens MoonVane on New session, with the folder your terminal is in.",
      wayIn: "moonvane and a folder, in a terminal.",
      noDemonstration: "It starts in your terminal, outside MoonVane's window, so the Tour can't play it here.",
    },
    {
      id: "quit-while-busy",
      name: "Quit once they are done",
      does: "Quitting while sessions are busy asks first. MoonVane can wait for them and then quit by itself.",
      wayIn: "Quit MoonVane while a session works.",
      noDemonstration: "It would quit the app you are reading this in.",
    },
  ],
};
