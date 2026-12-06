export type MobileTab = "projects" | "chat" | "review";

type Props = {
  active: MobileTab;
  reviewEnabled: boolean;
  onSelect: (tab: MobileTab) => void;
};

const TABS: { id: MobileTab; label: string }[] = [
  { id: "projects", label: "Projects" },
  { id: "chat", label: "Chat" },
  { id: "review", label: "Review" },
];

export function MobileTabBar({ active, reviewEnabled, onSelect }: Props) {
  return (
    <nav className="mobile-tabbar" aria-label="App sections">
      {TABS.map((tab) => {
        const disabled = tab.id === "review" && !reviewEnabled;
        return (
          <button
            key={tab.id}
            type="button"
            className={`mobile-tab ${active === tab.id ? "active" : ""}`}
            aria-current={active === tab.id ? "page" : undefined}
            disabled={disabled}
            onClick={() => onSelect(tab.id)}
          >
            <TabGlyph id={tab.id} />
            <span>{tab.label}</span>
          </button>
        );
      })}
    </nav>
  );
}

function TabGlyph({ id }: { id: MobileTab }) {
  if (id === "projects") {
    return (
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <path d="M4 6.5h16M4 12h16M4 17.5h10" />
      </svg>
    );
  }
  if (id === "review") {
    return (
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <path d="M6 4.5h9.5L18 7v12.5H6z" />
        <path d="M15 4.5V7.5h3.5M8.5 12h7M8.5 15.5h5" />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M5 6.5h14v9H8.5L5 18.5z" />
    </svg>
  );
}
