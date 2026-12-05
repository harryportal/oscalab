import { Suspense, useEffect, useMemo, useRef, useState } from "react";
import { ChevronDown, Cpu, Menu, PanelLeftClose, PanelLeftOpen, Search, Settings, X } from "lucide-react";
import ErrorBoundary from "./ErrorBoundary";
import { GROUPS, PAGES, SECTIONS, page as pageInfo, type NavPage } from "./nav";
import { renderPage } from "./pages";
import { LESSONS } from "./lessons";
import { GLOSSARY } from "./reference-data";
import { pushRecent, settingsStore, useSettings, progressStore, recentStore } from "./store";
import { BACKEND_URL, BackendContext, LabActiveContext, useBackendStatus } from "./ui";
import { parseRoute, routeHash, routeParam, searchScore, type PageId } from "./ui-logic";

function useHashRoute() {
  const [hash, setHash] = useState(window.location.hash);
  useEffect(() => {
    const sync = () => setHash(window.location.hash);
    window.addEventListener("hashchange", sync);
    return () => window.removeEventListener("hashchange", sync);
  }, []);
  const navigate = (id: PageId, param?: string) => {
    const next = routeHash(id, param);
    if (window.location.hash !== next) window.location.hash = next;
  };
  return { page: parseRoute(hash), param: routeParam(hash), navigate };
}

type Result = { key: string; title: string; detail: string; kind: string; icon: typeof Cpu; go: () => void };

function CommandPalette({
  onClose,
  navigate,
}: {
  onClose: () => void;
  navigate: (id: PageId, p?: string) => void;
}) {
  const [query, setQuery] = useState("");
  const [index, setIndex] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => input.current?.focus(), []);
  const results = useMemo<Result[]>(() => {
    const all: (Result & { score: number })[] = [
      ...PAGES.map((p) => ({
        key: "p" + p.id,
        title: p.title,
        detail: p.description,
        kind: p.group,
        icon: p.icon,
        go: () => navigate(p.id),
        score: query ? searchScore(query, p.title, p.keywords ?? "", p.description) : 1,
      })),
      ...LESSONS.map((l) => ({
        key: "l" + l.id,
        title: l.title,
        detail: l.chapter,
        kind: "Lesson",
        icon: pageInfo("learn").icon,
        go: () => navigate("learn", l.id),
        score: query ? searchScore(query, l.title, l.summary, l.chapter) * 0.9 : 0,
      })),
      ...GLOSSARY.map((g) => ({
        key: "g" + g.term,
        title: g.term,
        detail: g.definition,
        kind: "Glossary",
        icon: pageInfo("reference").icon,
        go: () => navigate("reference", g.term),
        score: query ? searchScore(query, g.term, g.definition) * 0.8 : 0,
      })),
    ];
    return all
      .filter((r) => r.score > 0)
      .sort((a, b) => b.score - a.score)
      .slice(0, 14);
  }, [query, navigate]);
  const choose = (r: Result | undefined) => {
    if (!r) return;
    r.go();
    onClose();
  };
  return (
    <div className="dialog-backdrop" onMouseDown={onClose}>
      <div
        className="dialog"
        role="dialog"
        aria-modal="true"
        aria-label="Search OS Lab Studio"
        onMouseDown={(e) => e.stopPropagation()}
      >
        <div className="palette-input">
          <Search size={16} color="var(--text-muted)" />
          <input
            ref={input}
            value={query}
            placeholder="Search experiments, lessons and glossary…"
            aria-label="Search"
            aria-controls="palette-results"
            aria-activedescendant={results[index] ? `palette-${results[index].key}` : undefined}
            onChange={(e) => {
              setQuery(e.target.value);
              setIndex(0);
            }}
            onKeyDown={(e) => {
              if (e.key === "ArrowDown") {
                e.preventDefault();
                setIndex((i) => Math.min(results.length - 1, i + 1));
              } else if (e.key === "ArrowUp") {
                e.preventDefault();
                setIndex((i) => Math.max(0, i - 1));
              } else if (e.key === "Enter") choose(results[index]);
              else if (e.key === "Escape") onClose();
            }}
          />
          <kbd>Esc</kbd>
        </div>
        <div className="palette-results" id="palette-results" role="listbox" aria-label="Results">
          {results.length === 0 && <div className="nav-empty">No matches for “{query}”.</div>}
          {results.map((r, i) => (
            <button
              key={r.key}
              id={`palette-${r.key}`}
              role="option"
              aria-selected={i === index}
              className="palette-item"
              onMouseEnter={() => setIndex(i)}
              onClick={() => choose(r)}
            >
              <r.icon size={16} color="var(--accent-cyan)" />
              <span style={{ minWidth: 0 }}>
                {r.title}
                <small>{r.detail.length > 110 ? r.detail.slice(0, 110) + "…" : r.detail}</small>
              </span>
              <span className="kind">{r.kind}</span>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

function SettingsDialog({ onClose }: { onClose: () => void }) {
  const settings = useSettings();
  const close = useRef<HTMLButtonElement>(null);
  useEffect(() => close.current?.focus(), []);
  return (
    <div className="dialog-backdrop" onMouseDown={onClose}>
      <div
        className="dialog"
        role="dialog"
        aria-modal="true"
        aria-label="Settings"
        onMouseDown={(e) => e.stopPropagation()}
        onKeyDown={(e) => e.key === "Escape" && onClose()}
      >
        <div className="dialog-head">
          Settings
          <button ref={close} className="icon-button" aria-label="Close settings" onClick={onClose}>
            <X size={16} />
          </button>
        </div>
        <div className="dialog-body">
          <label className="setting-row">
            <span>
              Density
              <small>Compact reduces padding in panels and tables.</small>
            </span>
            <select
              className="tb-select"
              value={settings.density}
              onChange={(e) => settingsStore.set({ density: e.target.value as "comfortable" | "compact" })}
            >
              <option value="comfortable">Comfortable</option>
              <option value="compact">Compact</option>
            </select>
          </label>
          <label className="setting-row">
            <span>
              Default playback speed
              <small>Used by Run in every experiment.</small>
            </span>
            <select
              className="tb-select"
              value={settings.speed}
              onChange={(e) => settingsStore.set({ speed: Number(e.target.value) as 0.5 | 1 | 2 })}
            >
              <option value={0.5}>0.5×</option>
              <option value={1}>1×</option>
              <option value={2}>2×</option>
            </select>
          </label>
          <label className="setting-row">
            <span>
              Reduce motion
              <small>Disables transitions and animated highlights.</small>
            </span>
            <input
              type="checkbox"
              checked={settings.reducedMotion}
              onChange={(e) => settingsStore.set({ reducedMotion: e.target.checked })}
            />
          </label>
          <div className="setting-row">
            <span>
              Local data
              <small>Lesson progress, recent experiments and panel sizes are stored in this browser.</small>
            </span>
            <button
              className="tb-btn"
              onClick={() => {
                progressStore.set({ lessons: {}, last: undefined });
                recentStore.set({ pages: [] });
                Object.keys(localStorage)
                  .filter((k) => k.startsWith("oslab.split."))
                  .forEach((k) => localStorage.removeItem(k));
              }}
            >
              Reset local data
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

export default function App() {
  const { page, param, navigate } = useHashRoute();
  const settings = useSettings();
  const backend = useBackendStatus(`${BACKEND_URL}/api/health`);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [palette, setPalette] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [filter, setFilter] = useState("");
  // Visited pages stay mounted (hidden) so switching away does not discard their state.
  const [visited, setVisited] = useState<PageId[]>(() => [page]);
  if (!visited.includes(page)) setVisited([...visited, page]);
  const main = useRef<HTMLElement>(null);
  const first = useRef(true);
  const current = pageInfo(page);
  useEffect(() => {
    document.title = `${current.title} · OS Lab Studio`;
    pushRecent(page);
    setMobileOpen(false);
    if (first.current) first.current = false;
    else {
      main.current?.scrollTo({ top: 0 });
      main.current?.focus({ preventScroll: true });
    }
  }, [page]);
  useEffect(() => {
    const root = document.documentElement;
    root.dataset.density = settings.density;
    root.dataset.reducedMotion = String(settings.reducedMotion);
  }, [settings.density, settings.reducedMotion]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setPalette((v) => !v);
      } else if ((e.metaKey || e.ctrlKey) && e.key === "\\") {
        e.preventDefault();
        settingsStore.set((s) => ({ sidebarCollapsed: !s.sidebarCollapsed }));
      } else if (e.key === "Escape") {
        setMobileOpen(false);
        setSettingsOpen(false);
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);
  const filtered = filter
    ? PAGES.filter((p) => searchScore(filter, p.title, p.keywords ?? "", p.description) > 0)
    : PAGES;
  const collapsed = settings.sidebarCollapsed;
  const toggleGroup = (g: string) =>
    settingsStore.set((s) => ({
      collapsedGroups: s.collapsedGroups.includes(g)
        ? s.collapsedGroups.filter((x) => x !== g)
        : [...s.collapsedGroups, g],
    }));
  const navLink = (p: NavPage) => (
    <button
      key={p.id}
      className="nav-link"
      aria-current={p.id === page ? "page" : undefined}
      title={collapsed ? p.title : undefined}
      onClick={() => navigate(p.id)}
    >
      <p.icon size={15} />
      <span>{p.title}</span>
    </button>
  );
  const conn = { checking: "checking", online: "backend online", offline: "backend offline" }[backend.status];
  return (
    <BackendContext.Provider value={backend}>
      <div
        className={"studio" + (collapsed ? " sidebar-collapsed" : "") + (mobileOpen ? " mobile-open" : "")}
      >
        <a
          className="skip-link"
          href="#studio-main"
          onClick={(e) => {
            e.preventDefault();
            main.current?.focus();
          }}
        >
          Skip to content
        </a>
        <header className="studio-top">
          <button
            className="icon-button mobile-only"
            aria-label={mobileOpen ? "Close navigation" : "Open navigation"}
            aria-expanded={mobileOpen}
            onClick={() => setMobileOpen((v) => !v)}
          >
            {mobileOpen ? <X size={17} /> : <Menu size={17} />}
          </button>
          <button className="studio-brand" onClick={() => navigate("home")} aria-label="OS Lab Studio home">
            <span className="studio-brand-mark">
              <Cpu size={16} />
            </span>
            <span className="studio-brand-text">
              OS Lab <small>Studio</small>
            </span>
          </button>
          <nav className="studio-sections" aria-label="Sections">
            {SECTIONS.map((s) => (
              <button key={s.id} aria-current={current.section === s.id} onClick={() => navigate(s.landing)}>
                {s.title}
              </button>
            ))}
          </nav>
          <div className="studio-top-right">
            <button className="studio-search" onClick={() => setPalette(true)} aria-label="Search (Ctrl+K)">
              <Search size={14} />
              <span>Search…</span>
              <kbd>⌘K</kbd>
            </button>
            <button
              className={"conn " + backend.status}
              title={`Local tracing backend at ${BACKEND_URL}. Click to re-check.`}
              onClick={() => void backend.recheck()}
            >
              <i /> {conn}
            </button>
            <button className="icon-button" aria-label="Settings" onClick={() => setSettingsOpen(true)}>
              <Settings size={16} />
            </button>
          </div>
        </header>
        <div className="studio-body">
          <aside className="studio-sidebar" aria-label="Experiments">
            <div className="sidebar-filter">
              <input
                value={filter}
                onChange={(e) => setFilter(e.target.value)}
                placeholder="Filter experiments"
                aria-label="Filter experiments"
              />
            </div>
            <nav className="sidebar-scroll">
              {GROUPS.map((g) => {
                const items = filtered.filter((p) => p.group === g);
                if (!items.length) return null;
                const open = !!filter || collapsed || !settings.collapsedGroups.includes(g);
                return (
                  <div className="nav-group" key={g}>
                    <button className="nav-group-head" aria-expanded={open} onClick={() => toggleGroup(g)}>
                      <ChevronDown size={12} /> {g}
                    </button>
                    {open && items.map(navLink)}
                  </div>
                );
              })}
              {filtered.length === 0 && <div className="nav-empty">No experiments match.</div>}
            </nav>
            <div className="sidebar-foot">
              <span>OS LAB STUDIO · 0.2</span>
              <button
                className="icon-button"
                aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
                title={`${collapsed ? "Expand" : "Collapse"} sidebar (Ctrl+\\)`}
                onClick={() => settingsStore.set({ sidebarCollapsed: !collapsed })}
              >
                {collapsed ? <PanelLeftOpen size={15} /> : <PanelLeftClose size={15} />}
              </button>
            </div>
          </aside>
          <div className="scrim" onClick={() => setMobileOpen(false)} />
          <main className="studio-main" id="studio-main" ref={main} tabIndex={-1}>
            {visited.map((id) => {
              const info = pageInfo(id);
              return (
                <section
                  key={id}
                  data-page={id}
                  data-layout={info.layout}
                  hidden={id !== page}
                  aria-label={info.title}
                >
                  <LabActiveContext.Provider value={id === page}>
                    <ErrorBoundary title={info.title}>
                      <Suspense fallback={<div className="page-loading" role="status">Loading {info.title}…</div>}>
                        {info.layout === "page" ? (
                          <div className="page-container">
                            {renderPage(id, navigate, id === page ? param : null)}
                          </div>
                        ) : (
                          renderPage(id, navigate, id === page ? param : null)
                        )}
                      </Suspense>
                    </ErrorBoundary>
                  </LabActiveContext.Provider>
                </section>
              );
            })}
          </main>
        </div>
        {palette && <CommandPalette onClose={() => setPalette(false)} navigate={navigate} />}
        {settingsOpen && <SettingsDialog onClose={() => setSettingsOpen(false)} />}
      </div>
    </BackendContext.Provider>
  );
}
