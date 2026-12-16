import { useEffect, useRef, useState } from "react";
import { downloadMonthEndValues, loadMonthEndDates, type MonthEndDates } from "../client/api";
import { usePortal } from "../state";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const WEEKDAYS = ["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"];

export function Reports() {
  const { code } = usePortal();
  const anchor = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [limits, setLimits] = useState<MonthEndDates | null>(null);
  const [day, setDay] = useState<string | null>(null);
  const [cursor, setCursor] = useState("");
  const [loading, setLoading] = useState(false);
  const [preparing, setPreparing] = useState<"pdf" | "xlsx" | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!code) return;
    let cancel = false;
    setLoading(true);
    setError(null);
    void loadMonthEndDates(code).then((result) => {
      if (cancel) return;
      setLoading(false);
      if ("message" in result) {
        setLimits(null);
        setDay(null);
        setError(result.message);
        return;
      }
      const picked = defaultDate(result.from, result.to);
      setLimits(result);
      setDay(picked);
      setCursor(picked.slice(0, 7));
    });
    return () => {
      cancel = true;
    };
  }, [code]);

  useEffect(() => {
    if (!open) return;
    function close(event: MouseEvent) {
      if (!anchor.current?.contains(event.target as Node)) setOpen(false);
    }
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, [open]);

  async function download(format: "pdf" | "xlsx") {
    if (!code || !day || preparing) return;
    setError(null);
    setPreparing(format);
    try {
      await downloadMonthEndValues(code, day, format);
    } catch (reason) {
      setError(reason instanceof Error && reason.message ? reason.message : "Something went wrong");
    } finally {
      setPreparing(null);
    }
  }

  return (
    <>
      <header className="page-heading">
        <p className="eyebrow">Documents</p>
        <h1>Reports</h1>
        <p>One report for this book</p>
      </header>
      <div className="report-anchor" ref={anchor}>
        <button type="button" className="report-period" aria-expanded={open} onClick={() => setOpen((value) => !value)}>
          <div>
            <CalendarIcon />
            <span>
              <small>Values as on</small>
              <b className="num">{day ? dateLabel(day) : loading ? "Loading" : "Choose a date"}</b>
            </span>
          </div>
          <Chevron open={open} />
        </button>
        {open ? (
          <div className="report-pop" role="dialog" aria-label="Values date">
            {limits && day ? (
              <div className="report-calendar">
                <DayCalendar from={limits.from} to={limits.to} cursor={cursor} day={day} onCursor={setCursor} onPick={setDay} />
              </div>
            ) : (
              <p className="month-end-pop-note">{loading ? "Preparing…" : error ?? "Choose a date"}</p>
            )}
          </div>
        ) : null}
      </div>
      <div className="reports-list">
        <div>
          <span className="report-icon"><FileIcon /></span>
          <span>
            <strong>Month end Values</strong>
            <span>Portfolio value on a chosen date</span>
          </span>
          <span className="report-downloads">
            <button type="button" disabled={!day || preparing != null} onClick={() => void download("xlsx")}>
              {preparing === "xlsx" ? <Spinner /> : <DownloadIcon />}
              <span>Excel</span>
            </button>
            <button type="button" disabled={!day || preparing != null} onClick={() => void download("pdf")}>
              {preparing === "pdf" ? <Spinner /> : <DownloadIcon />}
              <span>PDF</span>
            </button>
          </span>
        </div>
      </div>
      <p className={error ? "method-note with-icon alert" : "method-note with-icon"} role={error || preparing ? "status" : undefined}>
        {preparing ? <Spinner /> : <InfoIcon />}
        {preparing
          ? "Preparing…"
          : error
            ? error
            : "Values use the closing prices for the date you pick. A date with no price uses the last close before it."}
      </p>
    </>
  );
}

function DayCalendar({
  from,
  to,
  cursor,
  day,
  onCursor,
  onPick,
}: {
  from: string;
  to: string;
  cursor: string;
  day: string;
  onCursor: (value: string) => void;
  onPick: (iso: string) => void;
}) {
  const [yearText, monthText] = cursor.split("-");
  const year = Number(yearText);
  const month = Number(monthText) - 1;
  const cells = monthCells(year, month);
  function shift(step: number) {
    const next = new Date(Date.UTC(year, month + step, 1));
    onCursor(`${next.getUTCFullYear()}-${String(next.getUTCMonth() + 1).padStart(2, "0")}`);
  }
  return (
    <div className="calendar">
      <div className="calendar-head">
        <button type="button" aria-label="Previous month" onClick={() => shift(-1)}><Caret dir="left" /></button>
        <strong>{MONTHS[month]} <span className="num">{year}</span></strong>
        <button type="button" aria-label="Next month" onClick={() => shift(1)}><Caret dir="right" /></button>
      </div>
      <div className="calendar-grid" role="grid">
        {WEEKDAYS.map((name) => <span key={name}>{name}</span>)}
        {cells.map((cell) => (
          <button
            key={cell.iso}
            type="button"
            disabled={cell.iso < from || cell.iso > to}
            className={[cell.outside ? "outside" : "", cell.iso === day ? "edge" : ""].filter(Boolean).join(" ")}
            onClick={() => onPick(cell.iso)}
          >
            <span className="num">{cell.day}</span>
          </button>
        ))}
      </div>
    </div>
  );
}

function defaultDate(from: string, to: string) {
  const today = new Date();
  const end = stamp(new Date(today.getFullYear(), today.getMonth(), 0));
  if (end > to) return to;
  if (end < from) return from;
  return end;
}

function stamp(date: Date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

function dateLabel(iso: string) {
  return new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  });
}

function monthCells(year: number, month: number) {
  const first = new Date(Date.UTC(year, month, 1));
  const lead = first.getUTCDay();
  const count = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  const cells: { iso: string; day: number; outside: boolean }[] = [];
  for (let index = 0; index < lead; index += 1) {
    const date = new Date(Date.UTC(year, month, 1 - (lead - index)));
    cells.push({ iso: utcDay(date), day: date.getUTCDate(), outside: true });
  }
  for (let day = 1; day <= count; day += 1) {
    cells.push({ iso: `${year}-${String(month + 1).padStart(2, "0")}-${String(day).padStart(2, "0")}`, day, outside: false });
  }
  while (cells.length % 7 !== 0) {
    const [y, m, d] = cells[cells.length - 1].iso.split("-").map(Number);
    const date = new Date(Date.UTC(y, m - 1, d + 1));
    cells.push({ iso: utcDay(date), day: date.getUTCDate(), outside: true });
  }
  return cells;
}

function utcDay(date: Date) {
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, "0")}-${String(date.getUTCDate()).padStart(2, "0")}`;
}

function CalendarIcon() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true">
      <rect x="3" y="5" width="18" height="16" rx="2" />
      <path d="M7 3v4M17 3v4M3 10h18" />
    </svg>
  );
}

function FileIcon() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true">
      <path d="M6 2h9l4 4v16H6z" />
      <path d="M14 2v5h5M9 13h6M9 17h6" />
    </svg>
  );
}

function DownloadIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" aria-hidden="true">
      <path d="M12 3v12m0 0 4-4m-4 4-4-4M5 21h14" />
    </svg>
  );
}

function InfoIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true">
      <circle cx="12" cy="12" r="9" />
      <path d="M9.8 9a2.5 2.5 0 0 1 4.8 1c0 2-2.6 2-2.6 4M12 18h.01" />
    </svg>
  );
}

function Chevron({ open }: { open: boolean }) {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true" className={open ? "open" : ""}>
      <path d="m6 9 6 6 6-6" />
    </svg>
  );
}

function Caret({ dir }: { dir: "left" | "right" }) {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true">
      <path d={dir === "left" ? "m15 18-6-6 6-6" : "m9 6 6 6-6 6"} />
    </svg>
  );
}

function Spinner() {
  return <span className="month-end-spin" aria-hidden="true" />;
}
