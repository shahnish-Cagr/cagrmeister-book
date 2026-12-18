import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { bookById, bookCategories, contextSleeveIds, expenseFigures, highlights, marketBooks, positionsFor, sleeveLabel, totals, type Cashflow, type Position } from "../data/book";
import { Empty, HoldingBundle, Money, Pager, Percent, usePaged } from "../components";
import { dated } from "../format";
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
  const [open, setOpen] = useState(false);
  const count = flow.entries.length;
  return (
    <section className="cashflow" id="cashflow" aria-label="Cashflow">
      <p className="eyebrow">Cashflow</p>
      <div className="cashflow-card">
        <div className="cashflow-lines">
          <div className="cashflow-line lead">
            <span>Net invested</span>
            <Money value={flow.netInvested} />
          </div>
          <div className="cashflow-line">
            <span>Capital in</span>
            <Money value={flow.moneyIn} />
          </div>
          <div className="cashflow-line">
            <span>Capital out</span>
            <Money value={flow.moneyOut} />
          </div>
          <div className="cashflow-line cash">
            <span>Cash available</span>
            <span className="cashflow-figure">
              <Money value={flow.cash} />
              {flow.cashDate ? <small>as on <span className="num">{dated(flow.cashDate)}</span></small> : null}
            </span>
          </div>
        </div>
        {flow.note ? <p className="cashflow-note">{flow.note}</p> : null}
        {count ? (
          <button type="button" className="cashflow-toggle" aria-expanded={open} onClick={() => setOpen((value) => !value)}>
            <span>{open ? "Hide" : "View all"} <span className="num">{count}</span> {count === 1 ? "entry" : "entries"}</span>
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m6 9 6 6 6-6" /></svg>
          </button>
        ) : null}
        {open ? <CashflowLedger entries={flow.entries} /> : null}
      </div>
    </section>
  );
}

function CashflowLedger({ entries }: { entries: Cashflow["entries"] }) {
  const rows: ReactNode[] = [];
  let year = "";
  entries.forEach((entry, index) => {
    const nextYear = entry.date.slice(0, 4);
    if (nextYear && nextYear !== year) {
      year = nextYear;
      rows.push(<p className="cashflow-year" key={`year-${year}`}><span className="num">{year}</span></p>);
    }
    rows.push(
      <div className={entry.type === "in" ? "cashflow-entry in" : "cashflow-entry out"} key={`${entry.date}:${index}`}>
        <span className="when num">{dated(entry.date)}</span>
        <span className="type">{entry.type === "in" ? "Capital in" : "Capital out"}</span>
        <span className="amt">
          <span className="sign num">{entry.type === "out" ? "−" : ""}</span>
          <Money value={entry.amount} />
        </span>
        <span className="net"><Money value={entry.netInvested} /></span>
      </div>,
    );
  });
  return (
    <div className="cashflow-entries">
      <div className="cashflow-head" aria-hidden="true">
        <span>Date</span>
        <span>Type</span>
        <span>Amount</span>
        <span>Net</span>
      </div>
      {rows}
    </div>
  );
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
