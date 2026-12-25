import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { bookById, bookCategories, contextSleeveIds, expenseFigures, highlights, marketBooks, positionsFor, sleeveLabel, totals, type Cashflow, type Position } from "../data/book";
import { Empty, HoldingBundle, Money, Pager, Percent, usePaged } from "../components";
import { rememberMarket } from "../client/spark";
import { dated, inr, rupee } from "../format";
import { usePersistedState } from "../persist";
import { usePortal } from "../state";

const SORTS = [
  { id: "name", label: "Name" },
  { id: "value", label: "Value" },
] as const;

type SortId = (typeof SORTS)[number]["id"];
type SortDir = "asc" | "desc";
type HoldingsFilters = {
  query: string;
  category: string;
  result: "all" | "up" | "down";
  sort: SortId | "unrealised" | "realised";
  dir: SortDir;
  page: number;
};

const HOLDINGS_DEFAULT: HoldingsFilters = {
  query: "",
  category: "all",
  result: "all",
  sort: "value",
  dir: "desc",
  page: 0,
};

function isHoldings(value: unknown): value is HoldingsFilters {
  if (!value || typeof value !== "object") return false;
  const row = value as HoldingsFilters;
  return typeof row.query === "string"
    && typeof row.category === "string"
    && (row.result === "all" || row.result === "up" || row.result === "down")
    && (row.sort === "name" || row.sort === "value" || row.sort === "unrealised" || row.sort === "realised")
    && (row.dir === "asc" || row.dir === "desc")
    && Number.isInteger(row.page)
    && row.page >= 0;
}

export function Holdings() {
  const { bookId, context, code, expenses } = usePortal();
  const book = bookById(bookId);
  const rows = positionsFor(bookId, context);
  const all = positionsFor(bookId, context, false);
  useEffect(() => {
    rememberMarket(positionsFor(bookId, context, false));
  }, [bookId, context]);
  const facts = highlights(rows, all);
  const [filters, setFilters] = usePersistedState(code, "holdings", HOLDINGS_DEFAULT, isHoldings);
  const { query, category, result, dir } = filters;
  const sort: SortId = filters.sort === "name" ? "name" : "value";
  const setQuery = (next: string) => setFilters((current) => ({ ...current, query: next }));
  const setCategory = (next: string) => setFilters((current) => ({ ...current, category: next }));
  const setResult = (next: HoldingsFilters["result"]) => setFilters((current) => ({ ...current, result: next }));
  const sectors = [...new Set(rows.map((row) => row.sector))];
  const present = new Set(contextSleeveIds(bookId, context));
  const catalog = bookCategories(book);
  const categories = [
    ...catalog.filter((item) => present.has(item.id)),
    ...[...present].filter((id) => !catalog.some((item) => item.id === id)).map((id) => ({ id, label: sleeveLabel(id) })),
  ];
  const selected = categories.some((item) => item.id === category) ? category : "all";
  const scoped = selected === "all" ? all : all.filter((row) => row.sleeve === selected);
  const sum = totals(scoped);
  const books = marketBooks(bookId, context);
  const xirr = selected === "all"
    ? books.inv?.xirr ?? null
    : books.inv?.sleeves?.[selected]?.xirr ?? books.fo?.sleeves?.[selected]?.xirr ?? null;
  const shown = expenseFigures(selected === "all" ? book.account : null, expenses, { value: sum.value, gain: sum.gain, xirr });

  const scopedRows = selected === "all" ? rows : rows.filter((row) => row.sleeve === selected);
  const hasGainers = scopedRows.some((row) => (row.unrealisedPct ?? row.gainPct) > 0);
  const hasDecliners = scopedRows.some((row) => (row.unrealisedPct ?? row.gainPct) < 0);
  const shownResult = (result === "up" && !hasGainers) || (result === "down" && !hasDecliners) ? "all" : result;

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    const filtered = rows.filter((row) => {
      const hay = `${row.name} ${row.symbol} ${row.sector}`.toLowerCase();
      if (q && !hay.includes(q)) return false;
      if (selected !== "all" && row.sleeve !== selected) return false;
      const move = row.unrealisedPct ?? row.gainPct;
      if (shownResult === "up" && move <= 0) return false;
      if (shownResult === "down" && move >= 0) return false;
      return true;
    });
    const groups = groupFamilyHoldings(filtered);
    groups.sort((a, b) => {
      const raw = sort === "name"
        ? a.rows[0].name.localeCompare(b.rows[0].name)
        : a.rows.reduce((sum, row) => sum + row.value, 0) - b.rows.reduce((sum, row) => sum + row.value, 0);
      return dir === "asc" ? raw : -raw;
    });
    return groups;
  }, [rows, query, selected, shownResult, sort, dir]);

  const pageSize = 8;
  const paged = usePaged(visible, pageSize, `${query}|${selected}|${shownResult}|${sort}|${dir}|${bookId}|${context}`, filters.page, (page) => {
    setFilters((current) => (current.page === page ? current : { ...current, page }));
  });
  function turn(next: number) {
    paged.setPage(next);
    window.scrollTo({ top: 0 });
  }
  function pick(next: SortId) {
    setFilters((current) => (
      next === current.sort
        ? { ...current, dir: current.dir === "asc" ? "desc" : "asc" }
        : { ...current, sort: next, dir: "asc" }
    ));
  }

  return (
    <>
      <header className="page-heading">
        <div>
          <p className="eyebrow">Portfolio</p>
          <h1>Holdings</h1>
          <p><span className="num">{facts.holdingCount}</span> securities across <span className="num">{sectors.length}</span> sectors</p>
        </div>
      </header>
      {categories.length ? (
        <div className="chip-row category-row" role="group" aria-label="Category">
          <button type="button" className={selected === "all" ? "active" : ""} onClick={() => setCategory("all")}>All</button>
          {categories.map((item) => (
            <button key={item.id} type="button" className={selected === item.id ? "active" : ""} onClick={() => setCategory(item.id)}>{item.label}</button>
          ))}
        </div>
      ) : null}
      <section className="summary-band">
        <div className="metric"><span>{sum.priced ? "Current value" : "Book value"}</span><strong><Money value={shown.value} /></strong></div>
        <div className="metric"><span>Unrealised gain/loss</span><strong><Money value={shown.gain} signed /></strong></div>
        <div className="metric"><span>Realised gain/loss</span><strong><Money value={sum.realised} signed /></strong></div>
        <div className="metric"><span>XIRR</span><strong>{shown.xirr != null ? <Percent value={shown.xirr} /> : <span className="num">—</span>}</strong></div>
      </section>
      <div className="search-row">
        <label className="search-box">
          <svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="7" /><path d="m20 20-4-4" /></svg>
          <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search holdings" aria-label="Search holdings" />
          {query ? (
            <button type="button" className="search-clear" aria-label="Clear search" onClick={() => setQuery("")}>
              <svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" /></svg>
            </button>
          ) : null}
        </label>
      </div>
      {hasGainers || hasDecliners || book.account?.cashflow ? (
        <div className="chip-row" role="group" aria-label="Result">
          {hasGainers || hasDecliners ? <button type="button" className={shownResult === "all" ? "active" : ""} onClick={() => setResult("all")}>All</button> : null}
          {hasGainers ? <button type="button" className={shownResult === "up" ? "active" : ""} onClick={() => setResult("up")}>Gainers</button> : null}
          {hasDecliners ? <button type="button" className={shownResult === "down" ? "active" : ""} onClick={() => setResult("down")}>Decliners</button> : null}
          {book.account?.cashflow ? (
            <button type="button" className="cashflow-jump" onClick={jumpToCashflow}>
              Cashflow
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M6 13l6 6 6-6" /></svg>
            </button>
          ) : null}
        </div>
      ) : null}
      <div className="list-head">
        <span><span className="num">{visible.length}</span> holdings</span>
        <SortMenu sort={sort} dir={dir} onPick={pick} />
      </div>
      <div className="holding-list">
        <div className="holding-columns" role="group" aria-label="Sort holdings">
          <span />
          {SORTS.map((item) => (
            <button
              key={item.id}
              type="button"
              className={sort === item.id ? "on" : ""}
              aria-sort={sort === item.id ? (dir === "asc" ? "ascending" : "descending") : "none"}
              onClick={() => pick(item.id)}
            >
              {item.label}
              <SortArrows active={sort === item.id} dir={dir} />
            </button>
          ))}
          <span />
        </div>
        {visible.length === 0 ? <Empty>Nothing matches this search.</Empty> : paged.slice.map((group) => <HoldingBundle key={group.id} rows={group.rows} />)}
      </div>
      <Pager page={paged.page} pages={paged.pages} total={visible.length} start={paged.start} size={pageSize} onPage={turn} />
      {book.account?.cashflow ? <CashflowPanel flow={book.account.cashflow} /> : null}
    </>
  );
}

function jumpToCashflow() {
  const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  document.getElementById("cashflow")?.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "start" });
}

function CashflowPanel({ flow }: { flow: Cashflow }) {
  const [open, setOpen] = useState(true);
  const [filter, setFilter] = useState<"all" | "in" | "out">("all");
  const [query, setQuery] = useState("");
  const [month, setMonth] = useState("all");
  const [sort, setSort] = useState<"newest" | "oldest" | "amount">("newest");
  const [view, setView] = useState<"table" | "list">("table");
  const [picked, setPicked] = useState<number | null>(null);
  const phone = usePhoneLayout();
  const [phoneView, setPhoneView] = useState<"ledger" | "flow">("ledger");
  const [searchOpen, setSearchOpen] = useState(false);
  const count = flow.entries.length;
  const inflows = flow.entries.filter((entry) => entry.type === "in").length;
  const outflows = count - inflows;
  const months = [...new Set(flow.entries.map((entry) => entry.date.slice(0, 7)))];
  const years = [...new Set(flow.entries.map((entry) => entry.date.slice(0, 4)))].sort();
  const yearLabel = years.length === 1 ? years[0] : years.length ? `${years[0]}–${years[years.length - 1]}` : "";
  const newest = flow.entries[0];
  const needle = query.trim().toLowerCase().replace(/[₹,\s]/g, "");
  const shown = flow.entries
    .map((entry, index) => ({ entry, index }))
    .filter((row) => filter === "all" || row.entry.type === filter)
    .filter((row) => month === "all" || row.entry.date.startsWith(month))
    .filter((row) => !needle || cashflowHaystack(row.entry).includes(needle));
  if (!phone && sort === "oldest") shown.reverse();
  if (!phone && sort === "amount") shown.sort((a, b) => b.entry.amount - a.entry.amount || a.index - b.index);
  const selected = picked == null ? null : flow.entries[picked] ?? null;
  const clearPick = () => setPicked(null);
  const shownKey = shown.map((row) => row.index).join(",");
  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      const tag = (event.target as HTMLElement | null)?.tagName;
      if (event.key === "Escape") {
        if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") (event.target as HTMLElement).blur();
        setPicked(null);
        return;
      }
      if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
      const indexes = shownKey ? shownKey.split(",").map(Number) : [];
      if (!indexes.length) return;
      event.preventDefault();
      const current = picked == null ? -1 : indexes.indexOf(picked);
      const next = event.key === "ArrowDown"
        ? (current < indexes.length - 1 ? current + 1 : 0)
        : (current > 0 ? current - 1 : indexes.length - 1);
      setPicked(indexes[current < 0 && event.key === "ArrowUp" ? indexes.length - 1 : next]);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, picked, shownKey]);
  useEffect(() => {
    if (picked == null) return;
    document.querySelector(".cashflow-entry.on, .cashflow-list-row.on")?.scrollIntoView({ block: "nearest" });
  }, [picked]);
  useEffect(() => {
    if (phone || view !== "list" || !open) return;
    if (picked != null && shownKey.split(",").includes(String(picked))) return;
    const first = shownKey ? Number(shownKey.split(",")[0]) : null;
    setPicked(first);
  }, [phone, view, open, picked, shownKey]);
  if (phone) {
    return (
      <CashflowPhone
        flow={flow}
        shown={shown}
        filter={filter}
        query={query}
        month={month}
        picked={picked}
        phoneView={phoneView}
        searchOpen={searchOpen}
        onFilter={(next) => { setFilter(next); setPicked(null); }}
        onQuery={(next) => { setQuery(next); setPicked(null); }}
        onMonth={(next) => { setMonth(next); setPicked(null); }}
        onPick={setPicked}
        onPhoneView={setPhoneView}
        onSearchOpen={setSearchOpen}
      />
    );
  }
  return (
    <section className="cashflow" id="cashflow" aria-label="Cashflow">
      <div className="cashflow-headbar">
        <div className="cashflow-head-left">
          <div className="cashflow-brand">
            <span className="cashflow-mark" aria-hidden="true">
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path strokeLinecap="round" strokeLinejoin="round" d="M3 10h18M7 15h1m4 0h1m-7 4h12a3 3 0 003-3V8a3 3 0 00-3-3H6a3 3 0 00-3 3v8a3 3 0 003 3z" /></svg>
            </span>
            <div>
              <div className="cashflow-title">
                <h2>Capital Ledger</h2>
                {yearLabel ? <span className="cashflow-year num">{yearLabel}</span> : null}
              </div>
              <p className="cashflow-sub">Cashflow & capital movement history</p>
            </div>
          </div>
          {count ? (
            <>
              <span className="cashflow-head-rule" aria-hidden="true" />
              <button type="button" className="cashflow-toggle" aria-expanded={open} onClick={() => { setOpen((value) => !value); setPicked(null); }}>
                <span>{open ? "Hide" : "Show"} <span className="num">{count}</span> {count === 1 ? "entry" : "entries"}</span>
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" aria-hidden="true"><path strokeLinecap="round" strokeLinejoin="round" d={open ? "M5 15l7-7 7 7" : "M19 9l-7 7-7-7"} /></svg>
              </button>
            </>
          ) : null}
        </div>
        <div className="cashflow-views" role="tablist" aria-label="Ledger view">
          <button type="button" role="tab" aria-selected={view === "table"} className={view === "table" ? "on" : ""} onClick={() => { setView("table"); setPicked(null); }}>
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><path strokeLinecap="round" d="M3 10h18M3 14h18M3 6h18M3 18h18" /></svg>
            <span>Data Table + Drawer</span>
          </button>
          <button type="button" role="tab" aria-selected={view === "list"} className={view === "list" ? "on" : ""} onClick={() => { setView("list"); setOpen(true); }}>
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="2" /><path d="M14 4v16" /></svg>
            <span>Split Master-Detail</span>
          </button>
        </div>
      </div>
      <div className="cashflow-cards">
        <article className="cashflow-card lead">
          <div className="cashflow-card-top">
            <span>Current Net Capital</span>
            {newest ? <em>As of <span className="num">{shortDate(newest.date)}</span></em> : null}
          </div>
          <strong><CashAmount value={flow.netInvested} /></strong>
          <small>Reconciled across <span className="num">{count}</span> ledger {count === 1 ? "entry" : "entries"}</small>
        </article>
        <article className="cashflow-card">
          <div className="cashflow-card-top">
            <span>Total Capital In</span>
            <em className="up"><span className="num">{inflows}</span> {inflows === 1 ? "inflow" : "inflows"}</em>
          </div>
          <strong className="up"><CashAmount value={flow.moneyIn} signed="in" /></strong>
          <small>Capital added to the account</small>
        </article>
        <article className="cashflow-card">
          <div className="cashflow-card-top">
            <span>Total Capital Out</span>
            <em className="down"><span className="num">{outflows}</span> {outflows === 1 ? "outflow" : "outflows"}</em>
          </div>
          <strong className="down"><CashAmount value={flow.moneyOut} signed="out" /></strong>
          <small>Capital taken out of the account</small>
        </article>
        <article className="cashflow-card cash">
          <div className="cashflow-card-top">
            <span>Cash available</span>
          </div>
          <strong><CashAmount value={flow.cash} /></strong>
          <small>{flow.cashDate ? <>as on <span className="num">{dated(flow.cashDate)}</span></> : "No cash date"}</small>
        </article>
      </div>
      {flow.note ? <p className="cashflow-note">{flow.note}</p> : null}
      {open ? (
        <div className="cashflow-board">
          <div className="cashflow-toolbar">
            <label className="cashflow-search">
              <svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="7" /><path d="m20 20-4-4" /></svg>
              <input value={query} onChange={(event) => { setQuery(event.target.value); clearPick(); }} placeholder="Search by date, note, or amount" aria-label="Search cashflow" />
              {query ? <button type="button" className="cashflow-clear" aria-label="Clear search" onClick={() => { setQuery(""); clearPick(); }}>×</button> : null}
            </label>
            <div className="chip-row cashflow-filters" role="group" aria-label="Capital movement">
              <button type="button" className={filter === "all" ? "active" : ""} onClick={() => { setFilter("all"); clearPick(); }}>All</button>
              <button type="button" className={filter === "in" ? "active" : ""} onClick={() => { setFilter("in"); clearPick(); }}>Capital In</button>
              <button type="button" className={filter === "out" ? "active" : ""} onClick={() => { setFilter("out"); clearPick(); }}>Capital Out</button>
            </div>
            <div className="cashflow-tools">
              <CashflowMenu
                label="Month"
                value={month}
                options={[{ id: "all", label: "All Months" }, ...months.map((key) => ({ id: key, label: monthName(key) }))]}
                onChange={(value) => { setMonth(value); clearPick(); }}
              />
              <CashflowMenu
                label="Sort"
                value={sort}
                options={[
                  { id: "newest", label: "Newest first" },
                  { id: "oldest", label: "Oldest first" },
                  { id: "amount", label: "Highest amount" },
                ]}
                onChange={(value) => {
                  setSort(value === "oldest" || value === "amount" ? value : "newest");
                  clearPick();
                }}
              />
              <button type="button" className="cashflow-export" aria-label="Export CSV" onClick={() => exportCashflow(shown)}>
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" aria-hidden="true"><path strokeLinecap="round" strokeLinejoin="round" d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-4l-4 4m0 0l-4-4m4 4V4" /></svg>
              </button>
            </div>
          </div>
          {view === "table" ? (
            <div className="cashflow-main">
              <CashflowLedger entries={flow.entries} shown={shown} picked={picked} onPick={(index) => setPicked((current) => current === index ? null : index)} />
              <p className="cashflow-foot">Showing <span className="num">{shown.length}</span> of <span className="num">{count}</span> {count === 1 ? "entry" : "entries"}</p>
            </div>
          ) : (
            <CashflowSplit
              entries={flow.entries}
              shown={shown}
              picked={picked}
              sort={sort}
              total={count}
              onPick={setPicked}
            />
          )}
          {view === "table" && selected && picked != null ? (
            <>
              <button type="button" className="cashflow-backdrop" aria-label="Close entry details" onClick={clearPick} />
              <CashflowDetail entry={selected} previous={previousNet(flow.entries, picked)} onClose={clearPick} />
            </>
          ) : null}
        </div>
      ) : (
        <div className="cashflow-empty">
          <p><span className="num">{count}</span> capital ledger {count === 1 ? "entry is" : "entries are"} hidden</p>
          <small>Show the entries to search, filter, and open a row.</small>
          {count ? <button type="button" onClick={() => setOpen(true)}>Show <span className="num">{count}</span> {count === 1 ? "entry" : "entries"}</button> : null}
        </div>
      )}
    </section>
  );
}

function phonePaneClass(view: "ledger" | "flow", current: "ledger" | "flow", leaving: "ledger" | "flow" | null) {
  const direction = current === "flow" ? "to-flow" : "to-ledger";
  if (view === current) return `cashflow-phone-pane enter ${direction}`;
  if (view === leaving) return `cashflow-phone-pane leave ${direction}`;
  return "cashflow-phone-pane";
}

function usePhoneLayout() {
  const [phone, setPhone] = useState(() => window.innerWidth < 700);
  useEffect(() => {
    const apply = () => setPhone(window.innerWidth < 700);
    window.addEventListener("resize", apply);
    return () => window.removeEventListener("resize", apply);
  }, []);
  return phone;
}

function CashflowPhone({
  flow,
  shown,
  filter,
  query,
  month,
  picked,
  phoneView,
  searchOpen,
  onFilter,
  onQuery,
  onMonth,
  onPick,
  onPhoneView,
  onSearchOpen,
}: {
  flow: Cashflow;
  shown: { entry: Cashflow["entries"][number]; index: number }[];
  filter: "all" | "in" | "out";
  query: string;
  month: string;
  picked: number | null;
  phoneView: "ledger" | "flow";
  searchOpen: boolean;
  onFilter: (value: "all" | "in" | "out") => void;
  onQuery: (value: string) => void;
  onMonth: (value: string) => void;
  onPick: (index: number | null) => void;
  onPhoneView: (value: "ledger" | "flow") => void;
  onSearchOpen: (value: boolean) => void;
}) {
  const searchRef = useRef<HTMLInputElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const paneRef = useRef<HTMLDivElement>(null);
  const [entriesOpen, setEntriesOpen] = useState(false);
  const [cashOpen, setCashOpen] = useState(false);
  const [leavingView, setLeavingView] = useState<"ledger" | "flow" | null>(null);
  const [barTip, setBarTip] = useState<{ key: string; x: number; y: number; width: number } | null>(null);
  const flowChartRef = useRef<HTMLElement>(null);
  const count = flow.entries.length;
  const years = [...new Set(flow.entries.map((entry) => entry.date.slice(0, 4)))].sort();
  const yearLabel = years.length === 1 ? years[0] : years.length ? `${years[0]}–${years[years.length - 1]}` : "";
  const deployed = Math.max(flow.netInvested - flow.cash, 0);
  const cashShare = flow.netInvested > 0 ? Math.min(100, Math.max(0, (flow.cash / flow.netInvested) * 100)) : 0;
  const deployedShare = Math.max(0, 100 - cashShare);
  const liquidLabel = cashShare > 0 && cashShare < 0.1 ? "<0.1" : cashShare.toFixed(1);
  const selected = picked == null ? null : flow.entries[picked] ?? null;
  const sheetWanted = entriesOpen && picked != null && phoneView === "ledger" && !!selected;
  const [sheetIndex, setSheetIndex] = useState<number | null>(null);
  const [sheetClosing, setSheetClosing] = useState(false);
  const sheetEntry = sheetIndex == null ? null : flow.entries[sheetIndex] ?? null;
  const groups = groupShownByMonth(shown);
  const months = [...new Set(flow.entries.map((entry) => entry.date.slice(0, 7)))].sort();
  const monthBars = months.map((key) => {
    const rows = flow.entries.filter((entry) => entry.date.startsWith(key));
    return {
      key,
      short: monthShort(key).slice(0, 3),
      year: key.slice(2, 4),
      inward: rows.filter((entry) => entry.type === "in").reduce((sum, entry) => sum + entry.amount, 0),
      outward: rows.filter((entry) => entry.type === "out").reduce((sum, entry) => sum + entry.amount, 0),
    };
  });
  const maxBar = Math.max(...monthBars.flatMap((bar) => [bar.inward, bar.outward]), 1);
  useEffect(() => {
    if (!searchOpen) return;
    const timer = window.setTimeout(() => searchRef.current?.focus(), 180);
    return () => window.clearTimeout(timer);
  }, [searchOpen]);
  useEffect(() => {
    if (!leavingView) return;
    const timer = window.setTimeout(() => setLeavingView(null), 360);
    return () => window.clearTimeout(timer);
  }, [leavingView]);
  useLayoutEffect(() => {
    const stage = stageRef.current;
    const pane = paneRef.current;
    if (!stage || !pane) return;
    const apply = () => {
      stage.style.height = `${pane.offsetHeight}px`;
    };
    apply();
    const observer = new ResizeObserver(apply);
    observer.observe(pane);
    return () => observer.disconnect();
  }, [phoneView, entriesOpen, shown.length, filter, month, query, leavingView]);
  function switchPhoneView(next: "ledger" | "flow") {
    if (next === phoneView) return;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (!reduce) setLeavingView(phoneView);
    onPhoneView(next);
    if (next === "flow") onPick(null);
  }
  useEffect(() => {
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (sheetWanted && picked != null) {
      setSheetClosing(false);
      setSheetIndex(picked);
      return;
    }
    if (reduce) {
      setSheetClosing(false);
      setSheetIndex(null);
      return;
    }
    setSheetClosing(true);
    const timer = window.setTimeout(() => {
      setSheetIndex(null);
      setSheetClosing(false);
    }, 420);
    return () => window.clearTimeout(timer);
  }, [sheetWanted, picked]);
  function toggleSearch() {
    if (searchOpen) {
      onQuery("");
      onSearchOpen(false);
      return;
    }
    switchPhoneView("ledger");
    onSearchOpen(true);
    setEntriesOpen(true);
  }
  function toggleEntries() {
    if (entriesOpen) {
      onPick(null);
      onQuery("");
      onSearchOpen(false);
      setEntriesOpen(false);
      return;
    }
    setEntriesOpen(true);
  }
  function stepPick(dir: -1 | 1) {
    if (!shown.length) return;
    const current = picked == null ? -1 : shown.findIndex((row) => row.index === picked);
    const next = dir === 1
      ? (current < shown.length - 1 ? current + 1 : 0)
      : (current > 0 ? current - 1 : shown.length - 1);
    onPick(shown[next].index);
  }
  return (
    <section className="cashflow cashflow-phone" id="cashflow" aria-label="Cashflow">
      <header className="cashflow-phone-bar">
        <div className="cashflow-headbar cashflow-phone-head">
          <div className="cashflow-head-left">
            <div className="cashflow-brand">
              <span className="cashflow-mark" aria-hidden="true">
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path strokeLinecap="round" strokeLinejoin="round" d="M3 10h18M7 15h1m4 0h1m-7 4h12a3 3 0 003-3V8a3 3 0 00-3-3H6a3 3 0 00-3 3v8a3 3 0 003 3z" /></svg>
              </span>
              <div>
                <div className="cashflow-title">
                  <h2>Capital Ledger</h2>
                  {yearLabel ? <span className="cashflow-year num">{yearLabel}</span> : null}
                </div>
                <p className="cashflow-sub">Cashflow & capital movement history</p>
              </div>
            </div>
            {count ? (
              <button type="button" className="cashflow-toggle" aria-expanded={entriesOpen} onClick={toggleEntries}>
                <span>{entriesOpen ? "Hide" : "Show"} <span className="num">{count}</span> {count === 1 ? "entry" : "entries"}</span>
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" aria-hidden="true"><path strokeLinecap="round" strokeLinejoin="round" d={entriesOpen ? "M5 15l7-7 7 7" : "M19 9l-7 7-7-7"} /></svg>
              </button>
            ) : null}
          </div>
        </div>
        <div className="cashflow-phone-bar-row">
          <div className={phoneView === "flow" ? "cashflow-phone-switch flow" : "cashflow-phone-switch"} role="tablist" aria-label="Ledger view">
            <i aria-hidden="true" />
            <button type="button" role="tab" aria-selected={phoneView === "ledger"} className={phoneView === "ledger" ? "on" : ""} onClick={() => switchPhoneView("ledger")}>Ledger</button>
            <button type="button" role="tab" aria-selected={phoneView === "flow"} className={phoneView === "flow" ? "on" : ""} onClick={() => switchPhoneView("flow")}>Flow</button>
          </div>
          <div className="cashflow-phone-bar-actions">
            <button type="button" className={searchOpen ? "cashflow-phone-icon on" : "cashflow-phone-icon"} aria-label="Search entries" aria-pressed={searchOpen} onClick={toggleSearch}>
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><circle cx="11" cy="11" r="7" /><path d="m20 20-4-4" /></svg>
            </button>
            <button type="button" className="cashflow-phone-icon" aria-label="Export CSV" onClick={() => exportCashflow(shown)}>
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" aria-hidden="true"><path strokeLinecap="round" strokeLinejoin="round" d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-4l-4 4m0 0l-4-4m4 4V4" /></svg>
            </button>
          </div>
        </div>
        <div className={searchOpen ? "cashflow-phone-search-wrap open" : "cashflow-phone-search-wrap"} aria-hidden={!searchOpen}>
          <div>
            <label className="cashflow-phone-search">
              <svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="7" /><path d="m20 20-4-4" /></svg>
              <input ref={searchRef} value={query} onChange={(event) => onQuery(event.target.value)} placeholder="Search by date, note, or amount" aria-label="Search cashflow" tabIndex={searchOpen ? 0 : -1} />
              {query ? <button type="button" aria-label="Clear search" tabIndex={searchOpen ? 0 : -1} onClick={() => onQuery("")}>×</button> : null}
            </label>
          </div>
        </div>
      </header>

      <section className="cashflow-phone-hero">
        <span>Net Capital</span>
        <strong><CashAmount value={flow.netInvested} /></strong>
      </section>

      <section className="cashflow-phone-summary">
        <button type="button" className="cashflow-phone-cash" aria-expanded={cashOpen} onClick={() => setCashOpen((value) => !value)}>
          <span className="cashflow-phone-cash-label">
            <i aria-hidden="true" />
            Cash available
            <em><span className="num">{liquidLabel}%</span> liquid</em>
          </span>
          <span className="cashflow-phone-cash-amt">
            <strong><CashAmount value={flow.cash} /></strong>
            <svg className={cashOpen ? "open" : ""} width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><path strokeLinecap="round" strokeLinejoin="round" d="M19 9l-7 7-7-7" /></svg>
          </span>
          <small>{flow.cashDate ? <>as on <span className="num">{dated(flow.cashDate)}</span></> : "No cash date"}</small>
          {cashOpen ? (
            <span className="cashflow-phone-alloc">
              <span className="cashflow-phone-alloc-bar" aria-hidden="true">
                <i className="deployed" style={{ width: `${deployedShare}%` }} />
                <i className="cash" style={{ width: `${cashShare}%`, minWidth: cashShare > 0 ? 3 : 0 }} />
              </span>
              <span className="cashflow-phone-alloc-legend">
                <span>Deployed <CashAmount value={deployed} /></span>
                <span>Cash <CashAmount value={flow.cash} /></span>
              </span>
            </span>
          ) : null}
        </button>
        <div className="cashflow-phone-split">
          <button type="button" className={filter === "in" ? "on in" : "in"} onClick={() => { onFilter(filter === "in" ? "all" : "in"); switchPhoneView("ledger"); setEntriesOpen(true); }}>
            <span>↗ Total Capital In</span>
            <strong className="up"><CashAmount value={flow.moneyIn} signed="in" /></strong>
          </button>
          <button type="button" className={filter === "out" ? "on out" : "out"} onClick={() => { onFilter(filter === "out" ? "all" : "out"); switchPhoneView("ledger"); setEntriesOpen(true); }}>
            <span>↘ Total Capital Out</span>
            <strong className="down"><CashAmount value={flow.moneyOut} signed="out" /></strong>
          </button>
        </div>
      </section>

      {flow.note ? <p className="cashflow-note">{flow.note}</p> : null}

      {!entriesOpen ? (
        <div className="cashflow-empty">
          <p><span className="num">{count}</span> capital ledger {count === 1 ? "entry is" : "entries are"} hidden</p>
          <small>Show the entries to search, filter, and open a row.</small>
          {count ? <button type="button" onClick={() => setEntriesOpen(true)}><span>Show <span className="num">{count}</span> {count === 1 ? "entry" : "entries"}</span></button> : null}
        </div>
      ) : (
        <div className="cashflow-phone-stage" ref={stageRef}>
          {phoneView === "ledger" || leavingView === "ledger" ? (
            <div
              ref={phoneView === "ledger" ? paneRef : undefined}
              className={phonePaneClass("ledger", phoneView, leavingView)}
              aria-hidden={phoneView !== "ledger"}
            >
          <div className="cashflow-phone-pills" role="group" aria-label="Capital movement">
            <button type="button" className={filter === "all" ? "on" : ""} onClick={() => onFilter("all")}><span>All (<span className="num">{count}</span>)</span></button>
            <button type="button" className={filter === "in" ? "on" : ""} onClick={() => onFilter("in")}>Capital in</button>
            <button type="button" className={filter === "out" ? "on" : ""} onClick={() => onFilter("out")}>Capital out</button>
            {month !== "all" ? (
              <button type="button" className="month" onClick={() => onMonth("all")}>
                <span>{monthName(month)}</span>
                <span aria-hidden="true">×</span>
              </button>
            ) : null}
          </div>
          {!shown.length ? (
            <div className="cashflow-phone-empty">
              <p>No entries found</p>
              <small>Try adjusting your search or filter.</small>
            </div>
          ) : groups.map((group) => {
            const net = group.rows.reduce((sum, row) => sum + (row.entry.type === "in" ? row.entry.amount : -row.entry.amount), 0);
            return (
              <section className="cashflow-phone-month" key={group.key}>
                <header>
                  <span>{monthName(group.key)}</span>
                  <span className={net >= 0 ? "up" : "down"}><CashAmount value={Math.abs(net)} signed={net >= 0 ? "in" : "out"} /></span>
                </header>
                {group.rows.map((row) => {
                  const inward = row.entry.type === "in";
                  return (
                    <button type="button" className={inward ? "cashflow-phone-row in" : "cashflow-phone-row out"} key={`${row.entry.date}:${row.index}`} onClick={() => onPick(row.index)}>
                      <span className="cashflow-phone-mark" aria-hidden="true">
                        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                          {inward ? <path strokeLinecap="round" strokeLinejoin="round" d="M7 17L17 7M17 7H8M17 7v9" /> : <path strokeLinecap="round" strokeLinejoin="round" d="M17 7L7 17M7 17h9M7 17V8" />}
                        </svg>
                      </span>
                      <span className="cashflow-phone-copy">
                        <strong className="num">{shortDate(row.entry.date)}</strong>
                        <small>{inward ? "Capital in" : "Capital out"}</small>
                      </span>
                      <span className="cashflow-phone-figures">
                        <span className={inward ? "up" : ""}><CashAmount value={row.entry.amount} signed={inward ? "in" : "out"} /></span>
                        <small>Net <CashAmount value={row.entry.netInvested} /></small>
                      </span>
                    </button>
                  );
                })}
              </section>
            );
          })}
          {shown.length ? <p className="cashflow-phone-foot">Showing <span className="num">{shown.length}</span> of <span className="num">{count}</span> {count === 1 ? "entry" : "entries"}</p> : null}
            </div>
          ) : null}
          {phoneView === "flow" || leavingView === "flow" ? (
            <div
              ref={phoneView === "flow" ? paneRef : undefined}
              className={phonePaneClass("flow", phoneView, leavingView)}
              aria-hidden={phoneView !== "flow"}
            >
              <div className="cashflow-phone-flow">
                <section className="cashflow-phone-chart" ref={flowChartRef} onPointerLeave={() => setBarTip(null)}>
                  <div className="cashflow-phone-chart-head">
                    <div>
                      <h3>Monthly Flow</h3>
                      <p>Tap any month to filter ledger</p>
                    </div>
                    <div className="cashflow-phone-legend">
                      <span><i className="in" />In</span>
                      <span><i className="out" />Out</span>
                    </div>
                  </div>
                  <div className="cashflow-phone-bars">
                    {monthBars.map((bar) => (
                      <button
                        type="button"
                        key={bar.key}
                        onClick={() => { onMonth(bar.key); switchPhoneView("ledger"); }}
                        onPointerEnter={(event) => showBarTip(event, bar.key, flowChartRef.current, setBarTip)}
                        onPointerMove={(event) => showBarTip(event, bar.key, flowChartRef.current, setBarTip)}
                        onPointerDown={(event) => showBarTip(event, bar.key, flowChartRef.current, setBarTip)}
                      >
                        <span className="pair">
                          <i className="in" style={{ height: `${bar.inward > 0 ? Math.max((bar.inward / maxBar) * 100, 8) : 0}%` }} />
                          <i className="out" style={{ height: `${bar.outward > 0 ? Math.max((bar.outward / maxBar) * 100, 8) : 0}%` }} />
                        </span>
                        <span>{bar.short}</span>
                        <small className="num">{bar.year}</small>
                      </button>
                    ))}
                  </div>
                  {barTip ? <CashflowBarTip bar={monthBars.find((bar) => bar.key === barTip.key)} tip={barTip} /> : null}
                </section>
                <div className="cashflow-phone-months">
                  {[...monthBars].reverse().map((bar) => {
                    const net = bar.inward - bar.outward;
                    return (
                      <button type="button" key={bar.key} onClick={() => { onMonth(bar.key); switchPhoneView("ledger"); }}>
                        <span>
                          <strong>{monthName(bar.key)}</strong>
                          <small>In <CashAmount value={bar.inward} /> · Out <CashAmount value={bar.outward} /></small>
                        </span>
                        <span className={net >= 0 ? "up" : "down"}>
                          <CashAmount value={Math.abs(net)} signed={net >= 0 ? "in" : "out"} />
                          <small>Filter</small>
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          ) : null}
        </div>
      )}

      {sheetEntry && sheetIndex != null ? (
        <>
          <button type="button" className={sheetClosing ? "cashflow-phone-backdrop closing" : "cashflow-phone-backdrop"} aria-label="Close entry details" onClick={() => onPick(null)} />
          <aside className={sheetClosing ? "cashflow-phone-sheet closing" : "cashflow-phone-sheet"} aria-label="Entry details">
            <button type="button" className="cashflow-phone-handle" aria-label="Close sheet" onClick={() => onPick(null)} />
            <div className="cashflow-phone-sheet-hero">
              <span className={sheetEntry.type === "in" ? "cashflow-phone-mark in" : "cashflow-phone-mark out"} aria-hidden="true">
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                  {sheetEntry.type === "in" ? <path strokeLinecap="round" strokeLinejoin="round" d="M7 17L17 7M17 7H8M17 7v9" /> : <path strokeLinecap="round" strokeLinejoin="round" d="M17 7L7 17M7 17h9M7 17V8" />}
                </svg>
              </span>
              <strong className={sheetEntry.type === "in" ? "up" : ""}><CashAmount value={sheetEntry.amount} signed={sheetEntry.type === "in" ? "in" : "out"} /></strong>
              <p>
                <em className={sheetEntry.type === "in" ? "in" : "out"}>{sheetEntry.type === "in" ? "Capital in" : "Capital out"}</em>
                <span className="num">{dated(sheetEntry.date)}</span>
              </p>
            </div>
            <div className="cashflow-phone-bridge">
              <div>
                <span>Before</span>
                <strong><CashAmount value={previousNet(flow.entries, sheetIndex)} /></strong>
              </div>
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><path strokeLinecap="round" strokeLinejoin="round" d="M14 5l7 7m0 0l-7 7m7-7H3" /></svg>
              <div>
                <span>After</span>
                <strong><CashAmount value={sheetEntry.netInvested} /></strong>
              </div>
            </div>
            <p className="cashflow-phone-sheet-note">{cashflowNote(sheetEntry)}</p>
            <div className="cashflow-phone-steps">
              <button type="button" onClick={() => stepPick(-1)}>‹ Prev</button>
              <button type="button" onClick={() => stepPick(1)}>Next ›</button>
            </div>
          </aside>
        </>
      ) : null}
    </section>
  );
}

function CashflowLedger({
  entries,
  shown,
  picked,
  onPick,
}: {
  entries: Cashflow["entries"];
  shown: { entry: Cashflow["entries"][number]; index: number }[];
  picked: number | null;
  onPick: (index: number) => void;
}) {
  const rows: ReactNode[] = [];
  let month = "";
  for (const row of shown) {
    const key = row.entry.date.slice(0, 7);
    if (key !== month) {
      month = key;
      const count = shown.filter((item) => item.entry.date.slice(0, 7) === key).length;
      rows.push(
        <p className="cashflow-month" key={`month-${key}`}>
          <span>{monthName(key)}</span>
          <span><span className="num">{count}</span> {count === 1 ? "entry" : "entries"}</span>
        </p>,
      );
    }
    const inward = row.entry.type === "in";
    rows.push(
      <button
        type="button"
        className={[inward ? "cashflow-entry in" : "cashflow-entry out", picked === row.index ? "on" : ""].filter(Boolean).join(" ")}
        key={`${row.entry.date}:${row.index}`}
        aria-pressed={picked === row.index}
        onClick={() => onPick(row.index)}
      >
        <span className="mark" aria-hidden="true">{inward ? "↓" : "↑"}</span>
        <span className="when">
          <strong>
            <svg className="arrow" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" aria-hidden="true">
              {inward ? <path strokeLinecap="round" strokeLinejoin="round" d="M19 5L5 19M5 19h10M5 19V9" /> : <path strokeLinecap="round" strokeLinejoin="round" d="M5 19L19 5M19 5H9m10 0v10" />}
            </svg>
            {inward ? "Capital in" : "Capital out"}
          </strong>
          <small className="num">{shortDate(row.entry.date)}</small>
        </span>
        <span className="day">
          <strong className="num">{dated(row.entry.date)}</strong>
        </span>
        <span className="ref">
          <strong>{cashflowNote(row.entry)}</strong>
          <small>{inward ? "Capital in" : "Capital out"}</small>
        </span>
        <span className={inward ? "amt up" : "amt down"}><CashAmount value={row.entry.amount} signed={inward ? "in" : "out"} /></span>
        <span className="net"><small>Net</small> <CashAmount value={row.entry.netInvested} /></span>
      </button>,
    );
    if (picked === row.index) {
      rows.push(
        <CashflowDetail
          key={`detail-${row.index}`}
          entry={row.entry}
          previous={previousNet(entries, row.index)}
          onClose={() => onPick(row.index)}
          inline
        />,
      );
    }
  }
  return (
    <div className="cashflow-entries">
      <div className="cashflow-columns" aria-hidden="true">
        <span>Date</span>
        <span>Entry type</span>
        <span>Note / Reference</span>
        <span>Amount</span>
        <span>Running net balance</span>
      </div>
      {rows.length ? rows : <p className="cashflow-foot">No entries match this filter.</p>}
    </div>
  );
}

function CashflowSplit({
  entries,
  shown,
  picked,
  sort,
  total,
  onPick,
}: {
  entries: Cashflow["entries"];
  shown: { entry: Cashflow["entries"][number]; index: number }[];
  picked: number | null;
  sort: "newest" | "oldest" | "amount";
  total: number;
  onPick: (index: number) => void;
}) {
  const selectedIndex = picked != null && shown.some((row) => row.index === picked) ? picked : shown[0]?.index ?? null;
  const selected = selectedIndex == null ? null : entries[selectedIndex] ?? null;
  const grouped = sort === "amount" ? null : groupShownByMonth(shown);
  return (
    <div className="cashflow-split">
      <div className="cashflow-split-list">
        {!shown.length ? (
          <div className="cashflow-main"><p className="cashflow-foot">No entries match this filter.</p></div>
        ) : grouped ? grouped.map((group) => (
          <section className="cashflow-group" key={group.key}>
            <header className="cashflow-group-head">
              <span>{monthShort(group.key)}</span>
              <span><span className="num">{group.rows.length}</span> {group.rows.length === 1 ? "entry" : "entries"}</span>
            </header>
            <div className="cashflow-group-rows">
              {group.rows.map((row) => <CashflowListRow key={`${row.entry.date}:${row.index}`} row={row} selected={selectedIndex === row.index} onPick={onPick} />)}
            </div>
          </section>
        )) : (
          <section className="cashflow-group">
            <div className="cashflow-group-rows">
              {shown.map((row) => <CashflowListRow key={`${row.entry.date}:${row.index}`} row={row} selected={selectedIndex === row.index} onPick={onPick} />)}
            </div>
          </section>
        )}
        <p className="cashflow-split-count">Showing <span className="num">{shown.length}</span> of <span className="num">{total}</span> {total === 1 ? "entry" : "entries"}</p>
      </div>
      <div className="cashflow-split-side">
        <CashflowFlowChart entries={entries} />
        {selected && selectedIndex != null ? (
          <CashflowDetail entry={selected} previous={previousNet(entries, selectedIndex)} onClose={() => onPick(selectedIndex)} panel />
        ) : (
          <div className="cashflow-detail panel">
            <h3>Selected Entry Inspector</h3>
            <p className="cashflow-foot">Select an entry to inspect details.</p>
          </div>
        )}
      </div>
    </div>
  );
}

function CashflowListRow({
  row,
  selected,
  onPick,
}: {
  row: { entry: Cashflow["entries"][number]; index: number };
  selected: boolean;
  onPick: (index: number) => void;
}) {
  const inward = row.entry.type === "in";
  return (
    <button type="button" className={["cashflow-list-row", inward ? "in" : "out", selected ? "on" : ""].filter(Boolean).join(" ")} aria-pressed={selected} onClick={() => onPick(row.index)}>
      <span className="cashflow-list-copy">
        <span className="cashflow-list-title">
          <strong>{inward ? "Capital in" : "Capital out"}</strong>
          <small className="num">• {dated(row.entry.date)}</small>
        </span>
        <small className="cashflow-list-note">{cashflowNote(row.entry)}</small>
      </span>
      <span className="cashflow-list-figures">
        <span className={inward ? "in" : "out"}><CashAmount value={row.entry.amount} signed={inward ? "in" : "out"} /></span>
        <small>Net <CashAmount value={row.entry.netInvested} /></small>
      </span>
    </button>
  );
}

function showBarTip(
  event: { clientX: number; clientY: number },
  key: string,
  host: HTMLElement | null,
  setTip: (tip: { key: string; x: number; y: number; width: number } | null) => void,
) {
  if (!host) return;
  const box = host.getBoundingClientRect();
  setTip({ key, x: event.clientX - box.left, y: event.clientY - box.top, width: box.width });
}

function CashflowBarTip({
  bar,
  tip,
}: {
  bar?: { key: string; inward: number; outward: number };
  tip: { x: number; y: number; width: number };
}) {
  const { hidden } = usePortal();
  if (!bar) return null;
  const left = Math.max(8, Math.min(Math.max(tip.width - 8, 8), tip.x));
  return (
    <div
      className="chart-pop"
      role="tooltip"
      style={{
        position: "absolute",
        left,
        top: Math.max(8, tip.y),
        transform: tip.x > tip.width * 0.58 ? "translate(-100%, calc(-100% - 10px))" : "translate(0, calc(-100% - 10px))",
      }}
    >
      <span>{monthName(bar.key)}</span>
      <span>
        <i style={{ background: "#10b981" }} />
        In
        <strong className={`num${hidden ? " privacy-blur" : ""}`}>{rupee(bar.inward)}</strong>
      </span>
      <span>
        <i style={{ background: "#f43f5e" }} />
        Out
        <strong className={`num${hidden ? " privacy-blur" : ""}`}>{rupee(bar.outward)}</strong>
      </span>
    </div>
  );
}

function CashflowFlowChart({ entries }: { entries: Cashflow["entries"] }) {
  const chartRef = useRef<HTMLElement>(null);
  const [barTip, setBarTip] = useState<{ key: string; x: number; y: number; width: number } | null>(null);
  const months = [...new Set(entries.map((entry) => entry.date.slice(0, 7)))].sort();
  const bars = months.map((key) => {
    const rows = entries.filter((entry) => entry.date.startsWith(key));
    return {
      key,
      month: monthName(key).slice(0, 3),
      year: key.slice(2, 4),
      inward: rows.filter((entry) => entry.type === "in").reduce((sum, entry) => sum + entry.amount, 0),
      outward: rows.filter((entry) => entry.type === "out").reduce((sum, entry) => sum + entry.amount, 0),
    };
  });
  const max = Math.max(...bars.flatMap((bar) => [bar.inward, bar.outward]), 1);
  return (
    <section className="cashflow-chart" aria-label="Monthly capital flow" ref={chartRef} onPointerLeave={() => setBarTip(null)}>
      <div className="cashflow-chart-head">
        <div>
          <h3>Monthly Capital Flow</h3>
          <p>Inflow vs Outflow{yearsLabel(entries)}</p>
        </div>
        <div className="cashflow-chart-legend">
          <span><i className="in" />In</span>
          <span><i className="out" />Out</span>
        </div>
      </div>
      <div className="cashflow-chart-bars">
        {bars.map((bar) => (
          <div
            className="cashflow-chart-col"
            key={bar.key}
            onPointerEnter={(event) => showBarTip(event, bar.key, chartRef.current, setBarTip)}
            onPointerMove={(event) => showBarTip(event, bar.key, chartRef.current, setBarTip)}
            onPointerDown={(event) => showBarTip(event, bar.key, chartRef.current, setBarTip)}
          >
            <div className="cashflow-chart-pair">
              <i className="in" style={{ height: `${Math.max((bar.inward / max) * 100, bar.inward > 0 ? 6 : 0)}%` }} />
              <i className="out" style={{ height: `${Math.max((bar.outward / max) * 100, bar.outward > 0 ? 6 : 0)}%` }} />
            </div>
            <span><b>{bar.month}</b><small className="num">{bar.year}</small></span>
          </div>
        ))}
      </div>
      {barTip ? <CashflowBarTip bar={bars.find((bar) => bar.key === barTip.key)} tip={barTip} /> : null}
    </section>
  );
}

function groupShownByMonth(shown: { entry: Cashflow["entries"][number]; index: number }[]) {
  const groups: { key: string; rows: { entry: Cashflow["entries"][number]; index: number }[] }[] = [];
  for (const row of shown) {
    const key = row.entry.date.slice(0, 7);
    const last = groups[groups.length - 1];
    if (last && last.key === key) last.rows.push(row);
    else groups.push({ key, rows: [row] });
  }
  return groups;
}

function CashflowDetail({ entry, previous, onClose, inline = false, panel = false }: { entry: Cashflow["entries"][number]; previous: number; onClose: () => void; inline?: boolean; panel?: boolean }) {
  const inward = entry.type === "in";
  return (
    <aside className={inline ? "cashflow-detail inline" : panel ? "cashflow-detail panel" : "cashflow-detail"} aria-label="Entry details">
      {panel ? (
        <h3 className="cashflow-inspector-title">Selected Entry Inspector</h3>
      ) : (
        <div className="cashflow-detail-head">
          <div>
            <strong>Entry Details</strong>
            <small>Press Esc to close</small>
          </div>
          <button type="button" onClick={onClose}>Close</button>
        </div>
      )}
      <div className="cashflow-detail-hero">
        <div className="cashflow-detail-hero-top">
          <p className={inward ? "cashflow-pill in" : "cashflow-pill out"}>{inward ? "Capital in" : "Capital out"}</p>
          <p className="num">{dated(entry.date)}</p>
        </div>
        <p className={inward ? "cashflow-detail-amt up" : "cashflow-detail-amt down"}><CashAmount value={entry.amount} signed={inward ? "in" : "out"} /></p>
        <p className="cashflow-detail-note">{cashflowNote(entry)}</p>
      </div>
      <p className="cashflow-detail-label">Balance bridge</p>
      <dl>
        <div><dt>Previous net</dt><dd><CashAmount value={previous} /></dd></div>
        <div><dt>Movement</dt><dd className={inward ? "up" : "down"}><CashAmount value={entry.amount} signed={inward ? "in" : "out"} /></dd></div>
        <div><dt>New net balance</dt><dd><CashAmount value={entry.netInvested} /></dd></div>
      </dl>
    </aside>
  );
}

function CashAmount({ value, signed }: { value: number; signed?: "in" | "out" }) {
  const { hidden } = usePortal();
  const [whole, frac] = inr(Math.abs(value)).split(".");
  const sign = signed === "in" ? "+" : signed === "out" || value < 0 ? "−" : "";
  return (
    <span className={`num cash-amt${hidden ? " privacy-blur" : ""}`}>
      {sign}₹{whole}<span className="cash-paise">.{frac}</span>
    </span>
  );
}

function previousNet(entries: Cashflow["entries"], index: number) {
  const entry = entries[index];
  const older = entries[index + 1];
  if (older) return older.netInvested;
  return entry.type === "in" ? entry.netInvested - entry.amount : entry.netInvested + entry.amount;
}

function cashflowNote(entry: Cashflow["entries"][number]) {
  return entry.type === "in" ? "Capital added to the account" : "Capital taken out of the account";
}

function cashflowHaystack(entry: Cashflow["entries"][number]) {
  const label = entry.type === "in" ? "capital in" : "capital out";
  return [entry.date, dated(entry.date), shortDate(entry.date), label, cashflowNote(entry), entry.amount.toFixed(2), entry.netInvested.toFixed(2)]
    .join(" ")
    .toLowerCase()
    .replace(/[₹,\s]/g, "");
}

function exportCashflow(rows: { entry: Cashflow["entries"][number] }[]) {
  const lines = ["Date,Entry type,Amount,Running net balance"];
  for (const row of rows) {
    const signed = row.entry.type === "in" ? row.entry.amount : -row.entry.amount;
    lines.push([row.entry.date, row.entry.type === "in" ? "Capital in" : "Capital out", signed.toFixed(2), row.entry.netInvested.toFixed(2)].join(","));
  }
  const blob = new Blob([lines.join("\n")], { type: "text/csv" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = "cashflow.csv";
  link.click();
  URL.revokeObjectURL(url);
}

function CashflowMenu({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: string;
  options: { id: string; label: string }[];
  onChange: (value: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const anchor = useRef<HTMLDivElement>(null);
  const current = options.find((item) => item.id === value) ?? options[0];
  useEffect(() => {
    if (!open) return;
    function close(event: MouseEvent) {
      if (!anchor.current?.contains(event.target as Node)) setOpen(false);
    }
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") setOpen(false);
    }
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", close);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);
  return (
    <div className="cashflow-menu" ref={anchor}>
      <button type="button" className="cashflow-menu-button" aria-haspopup="menu" aria-expanded={open} aria-label={label} onClick={() => setOpen((value) => !value)}>
        <span>{current?.label ?? label}</span>
        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" aria-hidden="true"><path strokeLinecap="round" strokeLinejoin="round" d="M6 9l6 6 6-6" /></svg>
      </button>
      {open ? (
        <div className="cashflow-menu-pop" role="menu" aria-label={label}>
          {options.map((item) => (
            <button
              key={item.id}
              type="button"
              role="menuitemradio"
              aria-checked={item.id === value}
              className={item.id === value ? "on" : ""}
              onClick={() => {
                onChange(item.id);
                setOpen(false);
              }}
            >
              {item.label}
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}

function monthName(key: string) {
  const [year, month] = key.split("-");
  const names = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
  return `${names[Number(month) - 1] ?? ""} ${year}`;
}

function monthShort(key: string) {
  const [year, month] = key.split("-");
  const names = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  return `${names[Number(month) - 1] ?? ""} ${year}`;
}

function yearsLabel(entries: Cashflow["entries"]) {
  const years = [...new Set(entries.map((entry) => entry.date.slice(0, 4)))].sort();
  if (!years.length) return "";
  return years.length === 1 ? ` (${years[0]})` : ` (${years[0]}–${years[years.length - 1]})`;
}

function shortDate(iso: string) {
  const [, month, day] = iso.split("-");
  const names = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  return `${Number(day)} ${names[Number(month) - 1] ?? ""}`;
}

type HoldingGroup = { id: string; rows: Position[] };

function groupFamilyHoldings(rows: Position[]): HoldingGroup[] {
  const order: string[] = [];
  const buckets = new Map<string, Position[]>();
  for (const row of rows) {
    const security = (row.symbol || row.isin || row.name).trim().toLowerCase();
    const bucket = buckets.get(security);
    if (bucket) bucket.push(row);
    else {
      buckets.set(security, [row]);
      order.push(security);
    }
  }
  const groups: HoldingGroup[] = [];
  for (const key of order) {
    const items = buckets.get(key) ?? [];
    const members = new Set(items.map((row) => row.member));
    if (members.size < 2) {
      for (const row of items) groups.push({ id: row.id, rows: [row] });
    } else {
      groups.push({ id: key, rows: items });
    }
  }
  return groups;
}

function SortMenu({ sort, dir, onPick }: { sort: SortId; dir: SortDir; onPick: (next: SortId) => void }) {
  const [open, setOpen] = useState(false);
  const anchor = useRef<HTMLDivElement>(null);
  const current = SORTS.find((item) => item.id === sort) ?? SORTS[1];

  useEffect(() => {
    if (!open) return;
    function close(event: MouseEvent) {
      if (!anchor.current?.contains(event.target as Node)) setOpen(false);
    }
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") setOpen(false);
    }
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", close);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  return (
    <div className="sort-menu" ref={anchor}>
      <button
        type="button"
        className="sort-button"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={`Sort by ${current.label}`}
        onClick={() => setOpen((value) => !value)}
      >
        <span>Sort</span>
        <strong>{current.label}</strong>
        <SortChevron dir={dir} />
      </button>
      {open ? (
        <div className="sort-pop" role="menu" aria-label="Sort holdings">
          {SORTS.map((item) => (
            <button
              key={item.id}
              type="button"
              role="menuitemradio"
              aria-checked={sort === item.id}
              className={sort === item.id ? "on" : ""}
              onClick={() => {
                onPick(item.id);
                setOpen(false);
              }}
            >
              {item.label}
              {sort === item.id ? <SortChevron dir={dir} /> : null}
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}

function SortChevron({ dir }: { dir: SortDir }) {
  return (
    <svg className="sort-chevron" viewBox="0 0 10 10" aria-hidden="true">
      <path d={dir === "asc" ? "M2 6.5 5 3.5 8 6.5" : "M2 3.5 5 6.5 8 3.5"} />
    </svg>
  );
}

function SortArrows({ active, dir }: { active: boolean; dir: SortDir }) {
  return (
    <span className="sort-arrows" aria-hidden="true">
      <svg className={active && dir === "desc" ? "on" : ""} viewBox="0 0 8 14"><path d="M4 1v8M2.2 6.2 4 12.4 5.8 6.2" /></svg>
      <svg className={active && dir === "asc" ? "on" : ""} viewBox="0 0 8 14"><path d="M4 13V5M2.2 7.8 4 1.6l1.6 6.2" /></svg>
    </span>
  );
}
