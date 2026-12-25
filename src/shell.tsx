import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { NavLink, Outlet, useLocation, useNavigate } from "react-router";
import { useGoBack } from "./back";
import { BOOKS, bookById, bookGroups, contextName, findPosition, positionsFor, totals, type BookId, type ContextId } from "./data/book";
import { Money, Sheet } from "./components";
import logo from "./assets/logo.png";
import { usePortal } from "./state";

const PRIMARY = [
  { to: "/", label: "Overview", end: true, icon: HomeIcon },
  { to: "/holdings", label: "Holdings", icon: BriefcaseIcon },
  { to: "/performance", label: "Performance", icon: ChartIcon },
  { to: "/transactions", label: "Activity", icon: SwapIcon },
];

const MORE = [
  { to: "/allocation", label: "Allocation" },
  { to: "/family", label: "Family" },
  { to: "/reports", label: "Reports" },
  { to: "/settings", label: "Settings" },
];

type Layout = "mobile" | "ipad" | "computer";

function viewportLayout(): Layout {
  if (window.innerWidth >= 900) return "computer";
  if (window.innerWidth >= 700) return "ipad";
  return "mobile";
}

function readUseCount(key: string) {
  try {
    return Number(localStorage.getItem(key)) || 0;
  } catch {
    return 0;
  }
}

function bumpUseCount(key: string) {
  const next = readUseCount(key) + 1;
  try {
    localStorage.setItem(key, String(next));
  } catch {
    // The quieter motion still applies for this visit when storage is blocked.
  }
  return next;
}

function motionMs(count: number, full: number) {
  if (count < 5) return full;
  if (count < 15) return Math.round(full * 0.5);
  if (count < 30) return Math.round(full * 0.2);
  return 0;
}

function scrollDelta(count: number) {
  if (count < 5) return 8;
  if (count < 15) return 16;
  if (count < 30) return 28;
  return 48;
}

export function Shell() {
  const portal = usePortal();
  const location = useLocation();
  const more = location.pathname === "/more" || MORE.some((item) => location.pathname.startsWith(item.to));
  const book = bookById(portal.bookId);
  const selectedName = contextName(portal.bookId, portal.context);
  const name = portal.context === "family" && book.kind !== "single"
    ? `${book.name}'s family`
    : selectedName;
  const subtitle = portal.context === "family"
    ? book.kind === "single" ? "Portfolio" : "Consolidated family portfolio"
    : portal.context.startsWith("g:") ? "Family group" : `${selectedName}'s portfolio`;
  const holdingId = location.pathname.match(/^\/holdings\/([^/]+)$/)?.[1];
  const holding = holdingId ? findPosition(portal.bookId, decodeURIComponent(holdingId)) : undefined;
  const backHeader = /^\/transactions\/[^/]+$/.test(location.pathname)
    ? { to: "/transactions", title: "Transaction details" }
    : holding
      ? { to: "/holdings", title: holding.name }
    : location.pathname.startsWith("/allocation")
      ? { to: "/more", title: "Portfolio allocation" }
      : location.pathname === "/family"
        ? { to: "/more", title: "Family portfolio" }
        : location.pathname === "/reports"
          ? { to: "/more", title: "Reports" }
          : location.pathname === "/settings"
            ? { to: "/more", title: "Settings" }
            : null;
  const goBack = useGoBack(backHeader?.to ?? "/");
  const [layout, setLayout] = useState(viewportLayout);
  const [viewSheet, setViewSheet] = useState(false);
  const [viewClosing, setViewClosing] = useState(false);
  const [navShrunk, setNavShrunk] = useState(false);
  const [navUses, setNavUses] = useState(() => readUseCount("cagr-nav-anim"));
  const [sheetUses, setSheetUses] = useState(() => readUseCount("cagr-sheet-anim"));
  const sheetWasOpen = useRef(false);
  const navShrunkRef = useRef(false);
  const tabNavRef = useRef<HTMLElement>(null);
  const deskNavRef = useRef<HTMLElement>(null);
  const [pill, setPill] = useState({ x: 0, y: 0, w: 0, h: 0, on: false });
  const navMotion = motionMs(navUses, 280);
  const sheetMotion = motionMs(sheetUses, 520);
  const sheetCloseMs = Math.max(motionMs(sheetUses, 400), sheetMotion === 0 ? 0 : 180);
  useEffect(() => {
    const apply = () => setLayout(viewportLayout());
    window.addEventListener("resize", apply);
    return () => window.removeEventListener("resize", apply);
  }, []);
  useEffect(() => {
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (portal.contextOpen) {
      if (!sheetWasOpen.current) {
        sheetWasOpen.current = true;
        setSheetUses(bumpUseCount("cagr-sheet-anim"));
      }
      setViewClosing(false);
      setViewSheet(true);
      return;
    }
    sheetWasOpen.current = false;
    if (!viewSheet) return;
    if (reduce || sheetCloseMs === 0) {
      setViewSheet(false);
      setViewClosing(false);
      return;
    }
    setViewClosing(true);
    const timer = window.setTimeout(() => {
      setViewSheet(false);
      setViewClosing(false);
    }, sheetCloseMs);
    return () => window.clearTimeout(timer);
  }, [portal.contextOpen, viewSheet, sheetCloseMs]);
  useEffect(() => {
    setNavShrunk(false);
    navShrunkRef.current = false;
    let last = window.scrollY;
    const onScroll = () => {
      const y = window.scrollY;
      const delta = scrollDelta(readUseCount("cagr-nav-anim"));
      if (y < 24) {
        navShrunkRef.current = false;
        setNavShrunk(false);
      } else if (y > last + delta && !navShrunkRef.current) {
        navShrunkRef.current = true;
        setNavShrunk(true);
        setNavUses(bumpUseCount("cagr-nav-anim"));
      } else if (y < last - delta && navShrunkRef.current) {
        navShrunkRef.current = false;
        setNavShrunk(false);
        setNavUses(bumpUseCount("cagr-nav-anim"));
      }
      last = y;
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, [location.pathname]);
  useLayoutEffect(() => {
    const nav = layout === "computer" ? deskNavRef.current : tabNavRef.current;
    if (!nav) return;
    const place = () => {
      const active = nav.querySelector<HTMLElement>("a.active");
      if (!active) {
        setPill((current) => (current.on ? { ...current, on: false } : current));
        return;
      }
      const navBox = nav.getBoundingClientRect();
      const box = active.getBoundingClientRect();
      setPill({
        x: box.left - navBox.left,
        y: box.top - navBox.top,
        w: box.width,
        h: box.height,
        on: true,
      });
    };
    place();
    const observer = new ResizeObserver(place);
    observer.observe(nav);
    nav.querySelectorAll("a").forEach((link) => observer.observe(link));
    window.addEventListener("resize", place);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", place);
    };
  }, [layout, location.pathname, more, navShrunk]);

  return (
    <div className={`app-shell view-${layout}`}>
      <aside className="desktop-nav">
        <div className="desktop-brand">
          <img src={logo} alt="CAGRMEISTER" className="sidebar-logo" />
        </div>
        <nav ref={deskNavRef}>
          <i
            className={pill.on && layout === "computer" ? "nav-pill on" : "nav-pill"}
            aria-hidden="true"
            style={{ width: pill.w, height: pill.h, transform: `translate3d(${pill.x}px, ${pill.y}px, 0)` }}
          />
          {PRIMARY.map((item) => (
            <NavLink key={item.to} to={item.to} end={item.end} className={({ isActive }) => (isActive ? "active" : "")}>
              <item.icon />
              <span>{item.label}</span>
            </NavLink>
          ))}
          <NavLink to="/more" className={more ? "active" : ""}>
            <MoreIcon />
            <span>More</span>
          </NavLink>
        </nav>
        <div className="nav-footer">
          <span>Secure client portal</span>
          <small>Saved on this device</small>
        </div>
      </aside>
      <main>
        {portal.offline ? <p className="offline-banner">You're offline. Your last synced portfolio is available.</p> : null}
        {layout !== "ipad" ? (
          <DesktopHeader
            backHeader={backHeader}
            name={name}
            subtitle={subtitle}
            clientId={book.id}
            compact={layout === "mobile"}
            onBack={goBack}
            onSwitch={() => portal.setContextOpen(true)}
          />
        ) : (
          <header className="top-header">
            <div className="header-left">
              {backHeader ? (
                <>
                  <button type="button" className="icon-button" aria-label="Go back" onClick={goBack}>
                    <BackIcon />
                  </button>
                  <span className="plain-title">{backHeader.title}</span>
                </>
              ) : (
                <>
                  <div className="brand-mark" aria-hidden="true">{name.slice(0, 1).toUpperCase()}</div>
                  <button type="button" className="context-title" onClick={() => portal.setContextOpen(true)}>
                    <span>{name}</span>
                    <Caret />
                    <small>{subtitle}</small>
                  </button>
                </>
              )}
            </div>
            <button type="button" className={portal.status === "syncing" ? "sync-pill is-syncing" : "sync-pill"} onClick={portal.syncNow}>
              <svg width="15" height="15" viewBox="0 0 24 24" aria-hidden="true">
                <path d="M20 7h-5V2" />
                <path d="M20 7a8 8 0 1 0 1 7" />
              </svg>
              <span>{statusCopy(portal.status, portal.lastSync)}</span>
            </button>
          </header>
        )}
        <div className="screen">
          <Outlet />
        </div>
      </main>
      <nav
        ref={tabNavRef}
        className={navShrunk ? "bottom-nav shrunk" : "bottom-nav"}
        aria-label="Primary"
        style={{ ["--nav-motion" as string]: `${navMotion}ms`, ["--nav-label-motion" as string]: `${Math.round(navMotion * 0.8)}ms` }}
      >
        <i
          className={pill.on && layout !== "computer" ? "nav-pill on" : "nav-pill"}
          aria-hidden="true"
          style={{ width: pill.w, height: pill.h, transform: `translate3d(${pill.x}px, ${pill.y}px, 0)` }}
        />
        {PRIMARY.map((item) => (
          <NavLink key={item.to} to={item.to} end={item.end} className={({ isActive }) => (isActive ? "active" : "")}>
            <item.icon />
            <span>{item.label}</span>
          </NavLink>
        ))}
        <NavLink to="/more" className={more ? "active" : ""}>
          <MoreIcon />
          <span>More</span>
        </NavLink>
      </nav>
      {viewSheet ? (
        <Sheet
          title="View"
          closing={viewClosing}
          motionMs={sheetMotion}
          onClose={() => portal.setContextOpen(false)}
        >
          <ContextList
            bookId={portal.bookId}
            current={portal.context}
            onBook={(id) => {
              portal.setBook(id);
              portal.setContextOpen(false);
            }}
            onPick={(id) => {
              portal.setContext(id);
              portal.setContextOpen(false);
            }}
          />
        </Sheet>
      ) : null}
    </div>
  );
}

function ContextList({
  bookId,
  current,
  onBook,
  onPick,
}: {
  bookId: BookId;
  current: ContextId;
  onBook: (id: BookId) => void;
  onPick: (id: ContextId) => void;
}) {
  const book = bookById(bookId);
  return (
    <div>
      {BOOKS.map((item) => {
        const sum = totals(positionsFor(item.id, "family"));
        const on = item.id === bookId && current === "family";
        return (
          <button key={item.id} type="button" className={on ? "context-option selected" : "context-option"} onClick={() => onBook(item.id)}>
            <div className="member-avatar">{item.name.slice(0, 1)}</div>
            <div>
              <strong>{item.kind === "single" ? item.name : `${item.name}'s family`}</strong>
              {item.kind === "single" ? <span>Full portfolio</span> : <span>Whole family</span>}
            </div>
            <div><b><Money value={sum.value} /></b></div>
          </button>
        );
      })}
      {bookGroups(book).map((group) => {
        const sum = totals(positionsFor(bookId, `g:${group.id}`));
        const id = `g:${group.id}`;
        return (
          <button key={id} type="button" className={current === id ? "context-option selected" : "context-option"} onClick={() => onPick(id)}>
            <div className="member-avatar">{group.name.slice(0, 1)}</div>
            <div>
              <strong>{group.name}</strong>
              <span>Family group</span>
            </div>
            <div><b><Money value={sum.value} /></b></div>
          </button>
        );
      })}
      {book.members.length > 1
        ? book.members.map((member) => {
            const sum = totals(positionsFor(bookId, member.id));
            return (
              <button key={member.id} type="button" className={current === member.id ? "context-option selected" : "context-option"} onClick={() => onPick(member.id)}>
                <div className="member-avatar">{member.name.slice(0, 1)}</div>
                <div>
                  <strong>{member.name}</strong>
                  <span>Member</span>
                </div>
                <div><b><Money value={sum.value} /></b></div>
              </button>
            );
          })
        : null}
    </div>
  );
}

function DesktopHeader({
  backHeader,
  name,
  subtitle,
  clientId,
  compact,
  onBack,
  onSwitch,
}: {
  backHeader: { to: string; title: string } | null;
  name: string;
  subtitle: string;
  clientId: string;
  compact: boolean;
  onBack: () => void;
  onSwitch: () => void;
}) {
  const portal = usePortal();
  const location = useLocation();
  const [menuOpen, setMenuOpen] = useState(false);
  const [menuMounted, setMenuMounted] = useState(false);
  const [menuVisible, setMenuVisible] = useState(false);
  const [confirmOut, setConfirmOut] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [syncOpen, setSyncOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  const syncCollapsed = compact && !syncOpen;
  const syncLabel = statusCopy(portal.status, portal.lastSync);
  useEffect(() => {
    if (!menuOpen) return;
    const close = (event: MouseEvent) => {
      if (!menuRef.current?.contains(event.target as Node)) setMenuOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setMenuOpen(false);
    };
    window.addEventListener("mousedown", close);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("mousedown", close);
      window.removeEventListener("keydown", onKey);
    };
  }, [menuOpen]);
  useEffect(() => {
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (menuOpen) {
      setMenuMounted(true);
      if (reduce) {
        setMenuVisible(true);
        return;
      }
      let inner = 0;
      const frame = window.requestAnimationFrame(() => {
        inner = window.requestAnimationFrame(() => setMenuVisible(true));
      });
      return () => {
        window.cancelAnimationFrame(frame);
        window.cancelAnimationFrame(inner);
      };
    }
    setMenuVisible(false);
    if (!menuMounted) return;
    const timer = window.setTimeout(() => setMenuMounted(false), reduce ? 0 : 560);
    return () => window.clearTimeout(timer);
  }, [menuOpen, menuMounted]);
  useEffect(() => {
    setSearchOpen(false);
    setSyncOpen(false);
    setMenuOpen(false);
  }, [location.pathname, compact]);
  useEffect(() => {
    if (searchOpen) setSyncOpen(false);
  }, [searchOpen]);
  const search = compact ? (
    <div className="desk-search-slot">
      <UniversalSearch
        compact={compact}
        expanded={searchOpen}
        onExpandedChange={setSearchOpen}
        onSwitch={onSwitch}
        onLogout={() => setConfirmOut(true)}
      />
    </div>
  ) : (
    <UniversalSearch
      compact={compact}
      expanded={searchOpen}
      onExpandedChange={setSearchOpen}
      onSwitch={onSwitch}
      onLogout={() => setConfirmOut(true)}
    />
  );
  const phoneDetail = compact && Boolean(backHeader);
  return (
    <>
      <header className="top-header desk-header">
        <div className="header-left">
          {backHeader ? (
            <button type="button" className="icon-button" aria-label="Go back" onClick={onBack}>
              <BackIcon />
            </button>
          ) : null}
          {phoneDetail ? null : search}
        </div>
        <div className="desk-header-right">
          {phoneDetail ? search : null}
          <button
            type="button"
            className={`${portal.status === "syncing" ? "sync-pill is-syncing" : "sync-pill"}${syncCollapsed ? " is-collapsed" : ""}`}
            aria-label={syncCollapsed ? syncLabel : undefined}
            aria-expanded={compact ? syncOpen : undefined}
            onClick={() => {
              if (syncCollapsed) {
                setSearchOpen(false);
                setSyncOpen(true);
                return;
              }
              portal.syncNow();
            }}
          >
            <svg width="15" height="15" viewBox="0 0 24 24" aria-hidden="true">
              <path d="M20 7h-5V2" />
              <path d="M20 7a8 8 0 1 0 1 7" />
            </svg>
            <span className="sync-pill-label">{syncLabel}</span>
          </button>
          <div className="profile-menu" ref={menuRef}>
            <button
              type="button"
              className={menuOpen ? "profile-chip is-open" : "profile-chip"}
              aria-label={name}
              aria-expanded={menuOpen}
              aria-haspopup="menu"
              onClick={() => setMenuOpen((open) => !open)}
            >
              <span className="profile-chip-avatar" aria-hidden="true">{compact ? initials(name) : name.slice(0, 1).toUpperCase()}</span>
              {compact ? null : (
                <>
                  <span className="profile-chip-name">{name}</span>
                  <DownCaret />
                </>
              )}
            </button>
            {menuMounted ? (
              <div className={menuVisible ? "profile-drop is-open" : "profile-drop"} role="menu" aria-hidden={!menuOpen}>
                <div className="profile-drop-head">
                  <span className="profile-chip-avatar" aria-hidden="true">{compact ? initials(name) : name.slice(0, 1).toUpperCase()}</span>
                  <div>
                    <strong>{name}</strong>
                    <small>{subtitle}</small>
                    <small>Client ID: <span className="num">{clientId}</span></small>
                  </div>
                </div>
                <NavLink to="/settings" role="menuitem" onClick={() => setMenuOpen(false)}>
                  <UserIcon />
                  Profile & security
                </NavLink>
                <button type="button" role="menuitem" onClick={() => { setMenuOpen(false); onSwitch(); }}>
                  <SwapIcon />
                  Switch portfolio
                  <Caret />
                </button>
                <NavLink to="/settings" role="menuitem" onClick={() => setMenuOpen(false)}>
                  <DeviceIcon />
                  Devices & saved session
                  <em>Saved on this device</em>
                </NavLink>
                <button type="button" className="profile-drop-out" role="menuitem" onClick={() => { setMenuOpen(false); setConfirmOut(true); }}>
                  <LogoutIcon />
                  Log out
                </button>
              </div>
            ) : null}
          </div>
        </div>
      </header>
      {confirmOut ? (
        <div className="confirm-back" onClick={() => setConfirmOut(false)}>
          <div className="confirm" role="dialog" aria-modal="true" aria-labelledby="desk-sign-out-title" onClick={(event) => event.stopPropagation()}>
            <h2 id="desk-sign-out-title">Sign out?</h2>
            <p>Your code will be needed to open this book again.</p>
            <div className="button-row">
              <button type="button" onClick={() => setConfirmOut(false)}>Stay</button>
              <button type="button" className="sign-out" onClick={portal.signOut}>Sign out</button>
            </div>
          </div>
        </div>
      ) : null}
    </>
  );
}

function initials(name: string) {
  const parts = name.replace(/[^A-Za-z0-9 ]/g, " ").split(/\s+/).filter(Boolean);
  return ((parts[0]?.[0] ?? "") + (parts[1]?.[0] ?? "")).toUpperCase() || "•";
}

function UniversalSearch({
  compact,
  expanded,
  onExpandedChange,
  onSwitch,
  onLogout,
}: {
  compact: boolean;
  expanded: boolean;
  onExpandedChange: (open: boolean) => void;
  onSwitch: () => void;
  onLogout: () => void;
}) {
  const portal = usePortal();
  const navigate = useNavigate();
  const location = useLocation();
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const boxRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const needle = query.trim().toLowerCase();
  const book = bookById(portal.bookId);
  const go = (to: string) => navigate(to);
  const features = [
    { id: "overview", label: "Overview", hint: "Page", keywords: "home wealth dashboard markets", run: () => go("/") },
    { id: "holdings", label: "Holdings", hint: "Page", keywords: "portfolio securities list", run: () => go("/holdings") },
    { id: "performance", label: "Performance", hint: "Page", keywords: "analytics returns growth benchmark xirr", run: () => go("/performance") },
    { id: "activity", label: "Activity", hint: "Page", keywords: "transactions ledger buys sells", run: () => go("/transactions") },
    { id: "allocation", label: "Allocation", hint: "Page", keywords: "distribution asset class sector concentration", run: () => go("/allocation") },
    ...(book.kind === "single" ? [] : [{ id: "family", label: "Family", hint: "Page", keywords: "members groups consolidated", run: () => go("/family") }]),
    { id: "reports", label: "Reports", hint: "Page", keywords: "month end values documents", run: () => go("/reports") },
    { id: "more", label: "More", hint: "Page", keywords: "tools menu", run: () => go("/more") },
    { id: "settings", label: "Settings", hint: "Page", keywords: "preferences account security support", run: () => go("/settings") },
    { id: "profile", label: "Profile & security", hint: "Account", keywords: "profile security settings", run: () => go("/settings") },
    { id: "switch", label: "Switch portfolio", hint: "Account", keywords: "view context member family change portfolio", run: onSwitch },
    { id: "devices", label: "Devices & saved session", hint: "Account", keywords: "saved on this device session", run: () => go("/settings") },
    { id: "hide", label: portal.hidden ? "Show portfolio values" : "Hide portfolio values", hint: "Preference", keywords: "privacy mask blur values hide show", run: () => portal.setHidden(!portal.hidden) },
    { id: "sync", label: "Sync portfolio now", hint: "Data", keywords: "refresh update sync", run: () => portal.syncNow() },
    { id: "offline", label: portal.offline ? "Turn off offline mode" : "Simulate offline mode", hint: "Data", keywords: "offline cached", run: () => portal.setOffline(!portal.offline) },
    { id: "currency", label: "Currency", hint: "Preference", keywords: "inr rupees", run: () => go("/settings") },
    { id: "period", label: "Default performance period", hint: "Preference", keywords: "period 1y returns", run: () => go("/settings") },
    { id: "help", label: "Help & frequently asked questions", hint: "Support", keywords: "faq help", run: () => go("/settings") },
    { id: "privacy", label: "Privacy policy & terms", hint: "Support", keywords: "privacy terms", run: () => go("/settings") },
    { id: "contact", label: "Contact relationship manager", hint: "Support", keywords: "support email adviser", run: () => { window.location.href = "mailto:support@cagrmeister.in"; } },
    { id: "logout", label: "Log out", hint: "Account", keywords: "logout sign out signout exit", run: onLogout },
    ...(book.account?.cashflow ? [{ id: "cashflow", label: "Cashflow", hint: "Holdings", keywords: "capital ledger capital in capital out", run: () => {
      go("/holdings");
      window.setTimeout(() => {
        const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
        document.getElementById("cashflow")?.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "start" });
      }, 80);
    } }] : []),
  ];
  const hits = needle
    ? features.filter((item) => `${item.label} ${item.keywords}`.toLowerCase().includes(needle))
    : [];
  useEffect(() => {
    setQuery("");
    setOpen(false);
    onExpandedChange(false);
  }, [location.pathname, onExpandedChange]);
  useEffect(() => {
    if (!compact) onExpandedChange(false);
  }, [compact, onExpandedChange]);
  useEffect(() => {
    if (!expanded) return;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const timer = window.setTimeout(() => inputRef.current?.focus(), reduce ? 0 : 280);
    return () => window.clearTimeout(timer);
  }, [expanded]);
  useEffect(() => {
    if (!open && !expanded) return;
    const close = (event: MouseEvent) => {
      if (boxRef.current?.contains(event.target as Node)) return;
      if ((event.target as HTMLElement).closest(".sync-pill")) return;
      setOpen(false);
      if (compact) {
        onExpandedChange(false);
        setQuery("");
      }
    };
    window.addEventListener("mousedown", close);
    return () => window.removeEventListener("mousedown", close);
  }, [open, expanded, compact, onExpandedChange]);
  const runHit = (hit: (typeof features)[number]) => {
    setOpen(false);
    setQuery("");
    onExpandedChange(false);
    hit.run();
  };
  const collapse = () => {
    setOpen(false);
    setQuery("");
    onExpandedChange(false);
  };
  const results = open && needle ? (
    <div className="desk-search-results" role="listbox">
      {hits.map((hit) => (
        <button key={hit.id} type="button" onClick={() => runHit(hit)}>
          <strong>{hit.label}</strong>
          <small>{hit.hint}</small>
        </button>
      ))}
      {!hits.length ? <p>No matches</p> : null}
    </div>
  ) : null;
  const field = (
    <>
      <svg width="14" height="14" viewBox="0 0 24 24" aria-hidden="true">
        <circle cx="11" cy="11" r="7" />
        <path d="m20 20-4-4" />
      </svg>
      <input
        ref={inputRef}
        value={query}
        onChange={(event) => { setQuery(event.target.value); setOpen(true); }}
        onFocus={() => setOpen(true)}
        onKeyDown={(event) => {
          if (event.key === "Escape") {
            if (compact) collapse();
            else {
              setOpen(false);
              (event.target as HTMLInputElement).blur();
            }
          }
          if (event.key === "Enter" && hits[0]) runHit(hits[0]);
        }}
        placeholder="Search..."
        aria-label="Search app features"
        aria-expanded={open && Boolean(needle)}
        aria-hidden={compact && !expanded}
        tabIndex={compact && !expanded ? -1 : 0}
      />
    </>
  );
  if (compact) {
    return (
      <div className={expanded ? "desk-search is-compact is-expanded" : "desk-search is-compact is-collapsed"} ref={boxRef}>
        {field}
        <button type="button" className="desk-search-close" aria-label="Close search" aria-hidden={!expanded} tabIndex={expanded ? 0 : -1} onClick={collapse}>
          ×
        </button>
        <button
          type="button"
          className="desk-search-toggle"
          aria-label="Search app features"
          aria-expanded={expanded}
          aria-hidden={expanded}
          tabIndex={expanded ? -1 : 0}
          onClick={() => onExpandedChange(true)}
        />
        {expanded ? results : null}
      </div>
    );
  }
  return (
    <div className="desk-search" ref={boxRef}>
      {field}
      {results}
    </div>
  );
}

function statusCopy(status: string, lastSync: string) {
  if (status === "syncing") return "Syncing";
  if (status === "failed") return "Sync failed";
  if (status === "offline") return "Offline";
  return lastSync ? `Updated ${lastSync}` : "Updated";
}

function HomeIcon() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true">
      <path d="m3 10 9-7 9 7v10H3z" />
      <path d="M9 20v-6h6v6" />
    </svg>
  );
}
function BriefcaseIcon() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true">
      <rect x="3" y="7" width="18" height="13" rx="2" />
      <path d="M8 7V4h8v3M3 12h18M10 12v2h4v-2" />
    </svg>
  );
}
function ChartIcon() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true">
      <path d="M4 19V5M4 19h16" />
      <path d="m7 15 4-5 3 3 5-7" />
    </svg>
  );
}
function SwapIcon() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true">
      <path d="M7 7h12l-3-3M17 17H5l3 3" />
    </svg>
  );
}
function MoreIcon() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true">
      <circle cx="5" cy="12" r="1" />
      <circle cx="12" cy="12" r="1" />
      <circle cx="19" cy="12" r="1" />
    </svg>
  );
}
function BackIcon() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true">
      <path d="m15 18-6-6 6-6" />
      <path d="M9 12h11" />
    </svg>
  );
}
function Caret() {
  return (
    <svg width="15" height="15" viewBox="0 0 24 24" aria-hidden="true">
      <path d="m9 18 6-6-6-6" />
    </svg>
  );
}
function DownCaret() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" aria-hidden="true">
      <path d="m6 9 6 6 6-6" />
    </svg>
  );
}
function UserIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true">
      <circle cx="12" cy="8" r="3.2" />
      <path d="M5.5 19c1.2-3.2 3.5-4.8 6.5-4.8s5.3 1.6 6.5 4.8" />
    </svg>
  );
}
function DeviceIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true">
      <rect x="4" y="5" width="16" height="12" rx="2" />
      <path d="M8 21h8" />
    </svg>
  );
}
function LogoutIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true">
      <path d="M10 7V5H5v14h5v-2" />
      <path d="M10 12h9" />
      <path d="m16 8 4 4-4 4" />
    </svg>
  );
}
