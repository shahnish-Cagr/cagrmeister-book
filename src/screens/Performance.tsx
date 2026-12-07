import { useEffect } from "react";
import { PERIODS, asOfLabel, bookById, periodMeta, periodTwrr, type PeriodId } from "../data/book";
import { ExpenseToggle, Percent, PeriodChips, Spark, seriesReturn, windowPoints } from "../components";
import { usePersistedState } from "../persist";
import { usePortal } from "../state";

function Compared({ value }: { value: number | null }) {
  if (value == null) return <span className="num compared">—</span>;
  const sign = value > 0 ? "+" : value < 0 ? "−" : "\u00a0";
  const [whole, frac] = (Math.abs(value) * 100).toFixed(2).split(".");
  const tone = value > 0 ? "up" : value < 0 ? "down" : "";
  return (
    <span className={`num compared ${tone}`}>
      <span>{sign}</span>
      <span>{whole}</span>
      <span>.{frac}%</span>
    </span>
  );
}

function isLabels(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((item) => typeof item === "string");
}

const BENCHMARKS = [
  { label: "Nifty 50", color: "#2c6cb0", test: (name: string) => /\bnifty\s*50\b/i.test(name) && !/\b500\b/.test(name) },
  { label: "Nifty 500", color: "#6b4c9a", test: (name: string) => /\bnifty\s*500\b/i.test(name) },
];

export function Performance() {
  const portal = usePortal();
  const [picked, setPicked] = usePersistedState(portal.code, "performance", [] as string[], isLabels);
  const months = periodMeta(portal.period).months;
  const market = bookById(portal.bookId).market;
  const source = market?.benchmark.lines ?? [];
  const end = source[0]?.points.at(-1)?.date;
  const portfolio = source[0]
    ? {
        id: source[0].label,
        label: "Portfolio",
        color: "#287b78",
        points: windowPoints(source[0].points, months, end),
      }
    : null;
  const indices = BENCHMARKS.flatMap((benchmark) => {
    const line = source.slice(1).find((item) => benchmark.test(item.label));
    if (!line) return [];
    return [{
      id: benchmark.label,
      label: benchmark.label,
      color: benchmark.color,
      dashed: true,
      points: windowPoints(line.points, months, end),
    }];
  });
  const available = indices.map((line) => line.label).join("|");
  const chosen = picked.filter((label) => indices.some((line) => line.label === label));
  const selected = chosen.length ? chosen : indices.some((line) => line.label === "Nifty 50") ? ["Nifty 50"] : [];
  useEffect(() => {
    const next = chosen.length ? chosen : selected;
    if (next.join("|") !== picked.join("|")) setPicked(next);
  }, [available]);
  const shown = [portfolio, ...indices.filter((line) => selected.includes(line.label))].filter((line): line is NonNullable<typeof portfolio> => line != null && line.points.length > 1);
  const lead = portfolio ? seriesReturn(portfolio.points) : null;
  const compared = indices.find((line) => selected.includes(line.label));
  const bench = compared ? seriesReturn(compared.points) : null;
  const periodLabel = portal.period === "all" ? "Since inception" : periodMeta(portal.period).label;
  const chargedReturn = periodTwrr(bookById(portal.bookId).account, portal.expenses, portal.period);
  const shownLead = chargedReturn != null ? chargedReturn : lead;

  function toggle(label: string) {
    setPicked((current) => {
      const active = current.filter((item) => indices.some((line) => line.label === item));
      const base = active.length ? active : selected;
      const next = base.includes(label) ? base.filter((item) => item !== label) : [...base, label];
      return next.length ? next : base;
    });
  }

  return (
    <>
      <header className="page-heading">
        <div>
          <p className="eyebrow">Analytics</p>
          <h1>Performance</h1>
          <p>Measured against your selected benchmark</p>
        </div>
        <ExpenseToggle surface="light" />
      </header>
      <section className="performance-hero">
        <div>
          <span>Portfolio return · {periodMeta(portal.period).label}</span>
          <strong>{shownLead != null ? <Percent value={shownLead} /> : "—"}</strong>
        </div>
        <div>
          <span>Outperformance</span>
          <b>{shownLead != null && bench != null ? <Percent value={shownLead - bench} /> : "—"}</b>
          <small>{compared ? `vs ${compared.label}` : "Choose an index below"}</small>
        </div>
      </section>
      {source[0] ? (
        <section className="section chart-section">
          <div className="section-head">
            <div>
              <p className="eyebrow">Growth of ₹ 100</p>
              <h2>Portfolio vs benchmark</h2>
            </div>
          </div>
          {indices.length ? (
            <div className="compare-picks" role="group" aria-label="Indexes to compare">
              {indices.map((line) => (
                <button key={line.id} type="button" className={selected.includes(line.label) ? "on" : ""} aria-pressed={selected.includes(line.label)} onClick={() => toggle(line.label)}>
                  <i style={{ background: line.color }} />
                  {line.label}
                </button>
              ))}
            </div>
          ) : null}
          <div className="chart-legend">
            {portfolio ? (
              <span><i className="legend-dot" style={{ background: portfolio.color }} />{portfolio.label} {lead != null ? <b><Percent value={lead} tone={false} /></b> : null}</span>
            ) : null}
            {indices.filter((line) => selected.includes(line.label)).map((line) => {
              const value = seriesReturn(line.points);
              return (
                <span key={line.id}><i className="legend-dot" style={{ background: line.color }} />{line.label} {value != null ? <b><Percent value={value} tone={false} /></b> : null}</span>
              );
            })}
          </div>
          {shown.length ? <Spark series={shown} /> : <p className="quiet">No points in this period.</p>}
          <PeriodChips ids={PERIODS.map((period) => ({ id: period.id, label: period.label }))} value={portal.period} onChange={(id) => portal.setPeriod(id as PeriodId)} />
        </section>
      ) : null}
      {portfolio && indices.length ? (
        <section className="section">
          <div className="section-head">
            <div>
              <p className="eyebrow">Return comparison</p>
              <h2>{periodLabel}</h2>
            </div>
          </div>
          <div className="return-table">
            <div className="return-head">
              <span>Index</span>
              <span>Portfolio</span>
              <span>Benchmark</span>
              <span>Difference</span>
            </div>
            {indices.map((line) => {
              const value = seriesReturn(line.points);
              return (
                <div className="return-row" key={line.id}>
                  <b>{line.label}</b>
                  <Compared value={lead} />
                  <Compared value={value} />
                  <Compared value={lead != null && value != null ? lead - value : null} />
                </div>
              );
            })}
          </div>
          {end ? <p className="method-note">Growth of ₹ 100 over this period, through <span className="num">{asOfLabel(end)}</span>.</p> : null}
        </section>
      ) : null}
    </>
  );
}
