import { useEffect, useId, useLayoutEffect, useRef, useState, type CSSProperties, type MouseEvent, type PointerEvent, type ReactNode } from "react";
import { Link } from "react-router";
import { CartesianGrid, Cell, Legend, Line, LineChart as ReLine, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { inr, longDate, pct, rupee, signedPct, signedRupee, units } from "./format";
import { bookById, memberName, round2, sideLabel, type Position, type Transaction } from "./data/book";
import { loadLogo, loadSpark, peekSpark } from "./client/spark";
import { usePortal } from "./state";

export function Money({ value, signed = false, tone = false }: { value: number; signed?: boolean; tone?: boolean }) {
  const { hidden } = usePortal();
  const text = signed ? signedRupee(value) : rupee(value);
  const toneClass = signed || tone ? toneOf(value) : "";
  return <span className={`num ${toneClass}${hidden ? " privacy-blur" : ""}`}>{text}</span>;
}

export function Percent({ value, digits = 2, tone = true }: { value: number; digits?: number; tone?: boolean }) {
  return <span className={`num${tone ? ` ${toneOf(value)}` : ""}`}>{signedPct(value, digits)}</span>;
}

function toneOf(value: number) {
  if (value > 0) return "up";
  if (value < 0) return "down";
  return "";
}

export function Sheet({ title, onClose, closing = false, motionMs = 520, children }: { title: string; onClose: () => void; closing?: boolean; motionMs?: number; children: ReactNode }) {
  const motion = {
    ["--sheet-up" as string]: `${motionMs}ms`,
    ["--sheet-down" as string]: `${Math.round(motionMs * 0.77)}ms`,
    ["--sheet-fade" as string]: `${Math.round(motionMs * 0.77)}ms`,
  };
  return (
    <div className={closing ? "sheet-overlay closing" : "sheet-overlay"} style={motion} onClick={onClose}>
      <div
        className={closing ? "context-sheet closing" : "context-sheet"}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        style={motion}
        onClick={(event) => event.stopPropagation()}
      >
        <div className="sheet-handle" />
        <div className="sheet-head">
          <h2>{title}</h2>
          <button type="button" onClick={onClose}>Close</button>
        </div>
        {children}
      </div>
    </div>
  );
}

export function Notice({ title, body, onClose }: { title: string; body: string; onClose: () => void }) {
  return (
    <Sheet title={title} onClose={onClose}>
      <p className="note">{body}</p>
      <button type="button" className="primary" onClick={onClose}>Done</button>
    </Sheet>
  );
}

export function PeriodChips({
  ids,
  value,
  onChange,
}: {
  ids: { id: string; label: string }[];
  value: string;
  onChange: (id: string) => void;
}) {
  const barRef = useRef<HTMLDivElement>(null);
  const [pill, setPill] = useState({ x: 0, y: 0, w: 0, h: 0, on: false });
  const idsKey = ids.map((item) => item.id).join("|");
  useLayoutEffect(() => {
    const bar = barRef.current;
    if (!bar) return;
    const place = () => {
      const active = bar.querySelector<HTMLElement>("button.active");
      if (!active) {
        setPill((current) => (current.on ? { ...current, on: false } : current));
        return;
      }
      const barBox = bar.getBoundingClientRect();
      const box = active.getBoundingClientRect();
      setPill({
        x: box.left - barBox.left,
        y: box.top - barBox.top,
        w: box.width,
        h: box.height,
        on: true,
      });
    };
    place();
    const observer = new ResizeObserver(place);
    observer.observe(bar);
    bar.querySelectorAll("button").forEach((button) => observer.observe(button));
    window.addEventListener("resize", place);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", place);
    };
  }, [value, idsKey]);
  return (
    <div className="period-tabs" role="tablist" ref={barRef}>
      <i
        className={pill.on ? "period-pill on" : "period-pill"}
        aria-hidden="true"
        style={{ width: pill.w, height: pill.h, transform: `translate3d(${pill.x}px, ${pill.y}px, 0)` }}
      />
      {ids.map((item) => (
        <button
          key={item.id}
          type="button"
          className={item.id === value ? "active" : ""}
          aria-pressed={item.id === value}
          onClick={() => onChange(item.id)}
        >
          {item.label}
        </button>
      ))}
    </div>
  );
}

type Point = { date: string; value: number };

export const CHART_INK = ["#132f43", "#d97706", "#2563eb", "#287b78", "#b95f57"];

export function LineChart({
  series,
  format,
  toggleRest = false,
}: {
  series: { id: string; label: string; color: string; points: Point[] }[];
  format: (value: number) => string;
  toggleRest?: boolean;
}) {
  const { hidden } = usePortal();
  const [off, setOff] = useState<string[]>(() => {
    if (!toggleRest) return [];
    const keep = series.find((item) => item.label.toLowerCase() === "ardeko")?.id ?? series[0]?.id;
    return series.filter((item) => item.id !== keep).map((item) => item.id);
  });
  const locked = series.find((item) => item.label.toLowerCase() === "ardeko")?.id ?? series[0]?.id;
  const shown = toggleRest ? series.filter((item) => item.id === locked || !off.includes(item.id)) : series;
  const dates = [...new Set(shown.flatMap((item) => item.points.map((point) => point.date)))].sort();
  if (dates.length < 2) return null;
  const lookup = shown.map((item) => new Map(item.points.map((point) => [point.date, point.value])));
  const rows = dates.map((date) => {
    const row: Record<string, string | number | null> = { date };
    shown.forEach((item, index) => {
      row[item.id] = lookup[index].get(date) ?? null;
    });
    return row;
  });
  const tick = (value: number) => axisTick(value);

  return (
    <div className="chart-block">
      {toggleRest && series.length > 1 ? (
        <div className="chips chart-switches" role="group" aria-label="Indexes on the chart">
          {series.map((item) => {
            const pinned = item.id === locked;
            const on = pinned || !off.includes(item.id);
            return (
              <button
                key={item.id}
                type="button"
                className={on ? "chip on" : "chip"}
                aria-pressed={on}
                onClick={() => {
                  if (pinned) return;
                  setOff((current) => (current.includes(item.id) ? current.filter((id) => id !== item.id) : [...current, item.id]));
                }}
              >
                <i style={{ background: item.color }} />
                {item.label}
              </button>
            );
          })}
        </div>
      ) : null}
    <div className={hidden ? "chart is-private" : "chart"} role="img" aria-label="Performance chart">
      <ResponsiveContainer width="100%" height="100%">
        <ReLine data={rows} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
          <CartesianGrid stroke="#e4e6ea" vertical={false} />
          <XAxis
            dataKey="date"
            tickFormatter={shortAxisDate}
            minTickGap={32}
            tickLine={false}
            axisLine={{ stroke: "#e4e6ea" }}
            tick={{ fill: "#6f685f", fontSize: 11, fontFamily: "IBM Plex Mono, ui-monospace, monospace", fontWeight: 600 }}
          />
          <YAxis
            tickFormatter={tick}
            width={52}
            tickLine={false}
            axisLine={false}
            tick={{ fill: "#6f685f", fontSize: 11, fontFamily: "IBM Plex Mono, ui-monospace, monospace", fontWeight: 600 }}
            domain={["auto", "auto"]}
          />
          <Tooltip
            content={(props) => (
              <ChartTip
                active={props.active}
                label={typeof props.label === "number" ? String(props.label) : props.label}
                payload={props.payload?.map((item) => ({
                  dataKey: item.dataKey == null ? undefined : String(item.dataKey),
                  name: item.name == null ? undefined : String(item.name),
                  color: item.color,
                  value: typeof item.value === "number" ? item.value : null,
                }))}
                format={format}
                hidden={hidden}
              />
            )}
            cursor={{ stroke: "#132f43", strokeDasharray: "3 3" }}
          />
          {!toggleRest && shown.length > 1 ? (
            <Legend
              iconType="plainline"
              wrapperStyle={{ fontSize: 12, color: "#6f685f", paddingTop: 8 }}
            />
          ) : null}
          {shown.map((item) => (
            <Line
              key={item.id}
              type="monotone"
              dataKey={item.id}
              name={item.label}
              stroke={item.color}
              strokeWidth={item.id === locked && shown.length > 1 ? 2.5 : 2}
              dot={false}
              connectNulls={false}
              activeDot={{ r: 4, strokeWidth: 0 }}
            />
          ))}
        </ReLine>
      </ResponsiveContainer>
    </div>
    </div>
  );
}

function ChartPop({
  title,
  rows,
  style,
}: {
  title: string;
  rows: { key: string; color?: string; label: string; value: string; hidden?: boolean }[];
  style?: CSSProperties;
}) {
  return (
    <div className="chart-pop" style={style} role="tooltip">
      <span>{title}</span>
      {rows.map((row) => (
        <span key={row.key}>
          {row.color ? <i style={{ background: row.color }} /> : null}
          {row.label}
          <strong className={`num${row.hidden ? " privacy-blur" : ""}`}>{row.value}</strong>
        </span>
      ))}
    </div>
  );
}

function tipPlace(x: number, y: number, width: number): CSSProperties {
  const left = Math.max(8, Math.min(Math.max(width - 8, 8), x));
  return {
    position: "absolute",
    left,
    top: Math.max(8, y),
    transform: x > width * 0.58 ? "translate(-100%, calc(-100% - 10px))" : "translate(0, calc(-100% - 10px))",
  };
}

function ChartTip({
  active,
  payload,
  label,
  format,
  hidden,
}: {
  active?: boolean;
  payload?: { dataKey?: string | number; name?: string; color?: string; value?: number | string | null }[];
  label?: string | number;
  format: (value: number) => string;
  hidden: boolean;
}) {
  if (!active || !payload?.length || label == null) return null;
  return (
    <div className="chart-pop">
      <span>{longDate(String(label))}</span>
      {payload.map((item) => {
        const value = typeof item.value === "number" ? item.value : null;
        return (
          <span key={String(item.dataKey)}>
            <i style={{ background: item.color }} />
            {item.name}
            <strong className={`num${hidden ? " privacy-blur" : ""}`}>{value == null ? "—" : format(value)}</strong>
          </span>
        );
      })}
    </div>
  );
}

function axisTick(value: number) {
  const abs = Math.abs(value);
  if (abs >= 1e7) return `${(value / 1e7).toFixed(1)} Cr`;
  if (abs >= 1e5) return `${(value / 1e5).toFixed(1)} L`;
  if (abs >= 1000) return `${Math.round(value / 1000)}k`;
  return Number.isInteger(value) ? String(value) : value.toFixed(1);
}

function shortAxisDate(iso: string) {
  const [year, month] = iso.split("-").map(Number);
  const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  return `${months[(month ?? 1) - 1]} ${String(year ?? "").slice(2)}`;
}

const RING = ["#132f43", "#287b78", "#7aa9a0", "#c6a969", "#cbd3d7", "#1c435d"];

type AmountCallout = {
  width: number;
  height: number;
  points: string;
  head: string;
  top: number;
  anchor: number;
  sideWidth: number | null;
};

function sliceSide(start: number, end: number) {
  return (start + end) / 2 < 0.5 ? "right" : "left";
}

export function ConicDonut({
  slices,
  large = false,
  roomy = false,
  legend = true,
  picked = null,
  center,
  onPick,
}: {
  slices: { id: string; label: string; weight: number; amount?: number }[];
  large?: boolean;
  roomy?: boolean;
  legend?: boolean;
  picked?: string | null;
  center?: ReactNode;
  onPick?: (id: string) => void;
}) {
  const shown = slices.filter((slice) => slice.weight > 0);
  const stageRef = useRef<HTMLDivElement>(null);
  const [callout, setCallout] = useState<AmountCallout | null>(null);
  const [hover, setHover] = useState<{ id: string; x: number; y: number; width: number } | null>(null);
  const { hidden } = usePortal();
  let cursor = 0;
  const stops = shown.map((slice, index) => {
    const start = cursor;
    cursor += slice.weight;
    return { ...slice, color: RING[index % RING.length], start, end: cursor };
  });
  const top = [...stops].sort((a, b) => b.weight - a.weight)[0];
  const background = `conic-gradient(${stops.map((slice) => `${slice.color} ${slice.start * 100}% ${slice.end * 100}%`).join(", ")})`;
  const chosenSlice = stops.find((slice) => slice.id === picked && slice.amount != null);
  const calloutSide = chosenSlice ? sliceSide(chosenSlice.start, chosenSlice.end) : null;
  useLayoutEffect(() => {
    const stage = stageRef.current;
    if (!stage || !chosenSlice || !calloutSide) {
      setCallout(null);
      return;
    }
    const place = () => {
      const ring = stage.querySelector("svg.ring");
      const slot = stage.querySelector(".callout-slot.on");
      const amount = slot?.querySelector(".num");
      if (!ring || !slot || !amount) return;
      const stageBox = stage.getBoundingClientRect();
      const ringBox = ring.getBoundingClientRect();
      const amountBox = amount.getBoundingClientRect();
      const styles = getComputedStyle(slot);
      const shaft = (parseFloat(styles.paddingLeft) || 0) + (parseFloat(styles.paddingRight) || 0);
      const sideWidth = Math.round(amountBox.width + shaft);
      const compact = stageBox.width < 520;
      const nextWidth = !compact && stageBox.width >= sideWidth * 2 + 300 ? sideWidth : null;
      if ((callout?.sideWidth ?? null) !== nextWidth) {
        setCallout({ width: 0, height: 0, points: "", head: "", top: 0, anchor: 0, sideWidth: nextWidth });
        return;
      }
      const scale = ringBox.width / 200;
      const mid = ((chosenSlice.start + chosenSlice.end) / 2) * Math.PI * 2;
      const x1 = ringBox.left - stageBox.left + (100 + Math.sin(mid) * 94) * scale;
      const y1 = ringBox.top - stageBox.top + (100 - Math.cos(mid) * 94) * scale;
      const contentTop = ringBox.top - stageBox.top;
      const cy = contentTop + ringBox.height / 2;
      const outward = calloutSide === "right" ? 1 : -1;
      const halfH = amountBox.height / 2;
      let yLabel = y1 + (y1 < cy ? -1 : 1) * (compact ? 14 : 28);
      yLabel = Math.max(halfH, Math.min(stageBox.height - halfH, yLabel));
      const anchor = yLabel - halfH;
      const top = anchor - contentTop;
      const x2 = calloutSide === "right" ? amountBox.left - stageBox.left - 2 : amountBox.right - stageBox.left + 2;
      const gap = Math.abs(x2 - x1);
      const bend = compact ? Math.max(8, Math.min(14, gap * 0.34)) : Math.max(16, Math.min(30, gap * 0.42));
      const elbowX = x1 + outward * bend;
      const aim = Math.atan2(y1 - yLabel, x1 - elbowX);
      const length = compact ? 8 : 12;
      const wing = compact ? 2.4 : 3.6;
      const baseX = x1 - Math.cos(aim) * length;
      const baseY = y1 - Math.sin(aim) * length;
      const px = -Math.sin(aim);
      const py = Math.cos(aim);
      setCallout({
        width: stageBox.width,
        height: stageBox.height,
        points: `${baseX},${baseY} ${elbowX},${yLabel} ${x2},${yLabel}`,
        head: `${x1},${y1} ${baseX + px * wing},${baseY + py * wing} ${baseX - px * wing},${baseY - py * wing}`,
        top,
        anchor,
        sideWidth: nextWidth,
      });
    };
    place();
    window.addEventListener("resize", place);
    return () => window.removeEventListener("resize", place);
  }, [picked, calloutSide, callout?.sideWidth, chosenSlice?.start, chosenSlice?.end, chosenSlice?.amount]);
  if (!shown.length || !top) return null;
  function sliceAt(clientX: number, clientY: number, rect: DOMRect) {
    const x = clientX - (rect.left + rect.width / 2);
    const y = clientY - (rect.top + rect.height / 2);
    const dist = Math.hypot(x, y);
    if (dist < rect.width * 0.28 || dist > rect.width * 0.52) return null;
    let angle = Math.atan2(x, -y);
    if (angle < 0) angle += Math.PI * 2;
    const at = angle / (Math.PI * 2);
    return stops.find((item) => at >= item.start && at < item.end) ?? (at >= stops[stops.length - 1].end ? stops[stops.length - 1] : null);
  }
  function pick(event: MouseEvent<HTMLDivElement>) {
    if (!onPick) return;
    const slice = sliceAt(event.clientX, event.clientY, event.currentTarget.getBoundingClientRect());
    if (slice) onPick(slice.id);
  }
  function trackSlice(event: PointerEvent<Element>, host: Element) {
    const ring = host.matches("svg, .donut") ? host : host.querySelector("svg.ring, .donut");
    if (!(ring instanceof Element)) return;
    const slice = sliceAt(event.clientX, event.clientY, ring.getBoundingClientRect());
    if (!slice) {
      setHover(null);
      return;
    }
    const box = host.getBoundingClientRect();
    setHover({ id: slice.id, x: event.clientX - box.left, y: event.clientY - box.top, width: box.width });
  }
  const hoverSlice = hover ? stops.find((slice) => slice.id === hover.id) : null;
  const hoverTip = hover && hoverSlice ? (
    <ChartPop
      title={hoverSlice.label}
      rows={[
        { key: "weight", color: hoverSlice.color, label: "Weight", value: pct(hoverSlice.weight, 1) },
        ...(hoverSlice.amount != null ? [{ key: "amount", label: "Amount", value: rupee(hoverSlice.amount), hidden }] : []),
      ]}
      style={tipPlace(hover.x, hover.y, hover.width)}
    />
  ) : null;
  const hole = center ?? (
    <>
      <b className="num">{pct(top.weight, 1)}</b>
      <span>{top.label}</span>
    </>
  );
  return (
    <div className={`${large ? "allocation-main" : "allocation-preview"}${legend && large ? " with-legend" : ""}`}>
      {large && legend ? (
        <div className="family-stage" ref={stageRef} onPointerLeave={() => setHover(null)}>
          {calloutSide ? (
            <div className={`callout-slot left${calloutSide === "left" ? " on" : ""}`} style={{ width: calloutSide === "left" ? undefined : callout?.sideWidth ?? undefined, marginTop: calloutSide === "left" && callout?.sideWidth != null ? callout.top : undefined, top: calloutSide === "left" && callout?.sideWidth == null ? callout?.anchor : undefined }}>
              {calloutSide === "left" && chosenSlice ? <Money value={chosenSlice.amount ?? 0} /> : null}
            </div>
          ) : null}
          <SliceRing stops={stops} picked={picked} onPick={onPick} roomy={roomy} hole={hole} onHover={(event) => { if (stageRef.current) trackSlice(event, stageRef.current); }} onLeave={() => setHover(null)} />
          {hoverTip}
          {calloutSide ? (
            <div className={`callout-slot right${calloutSide === "right" ? " on" : ""}`} style={{ width: calloutSide === "right" ? undefined : callout?.sideWidth ?? undefined, marginTop: calloutSide === "right" && callout?.sideWidth != null ? callout.top : undefined, top: calloutSide === "right" && callout?.sideWidth == null ? callout?.anchor : undefined }}>
              {calloutSide === "right" && chosenSlice ? <Money value={chosenSlice.amount ?? 0} /> : null}
            </div>
          ) : null}
          {callout?.points ? (
            <svg className="callout-layer" viewBox={`0 0 ${callout.width} ${callout.height}`} preserveAspectRatio="none">
              <polyline points={callout.points} />
              <polygon points={callout.head} />
            </svg>
          ) : null}
        </div>
      ) : null}
      {large && !legend ? (
        <div className="donut-tip-host" onPointerLeave={() => setHover(null)}>
          <SliceRing stops={stops} picked={picked} onPick={onPick} roomy={roomy} hole={hole} onHover={(event) => trackSlice(event, event.currentTarget.parentElement ?? event.currentTarget)} onLeave={() => setHover(null)} />
          {hoverTip}
        </div>
      ) : null}
      {!large ? (
        <div
          className="donut"
          style={{ background }}
          onClick={pick}
          onPointerMove={(event) => trackSlice(event, event.currentTarget)}
          onPointerDown={(event) => trackSlice(event, event.currentTarget)}
          onPointerLeave={() => setHover(null)}
        >
          <div onClick={(event) => event.stopPropagation()}>{hole}</div>
          {hoverTip}
        </div>
      ) : null}
      {legend && large ? (
        <>
          <div className="side-legend">
            {stops.map((slice) => (
              <button key={slice.id} type="button" className={picked === slice.id ? "on" : ""} aria-pressed={picked === slice.id} onClick={() => onPick?.(slice.id)}>
                <i style={{ background: slice.color }} />
                <span>{slice.label}</span>
              </button>
            ))}
          </div>
          <p className="legend-hint">Click a slice or a name to see its amount. Click again to clear it.</p>
        </>
      ) : null}
      {legend && !large ? <div className="allocation-legend">
        {stops.map((slice) => (
          <div key={slice.id}>
            <i style={{ background: slice.color }} />
            <span>{slice.label}</span>
            <b className="num">{pct(slice.weight, 1)}</b>
          </div>
        ))}
      </div> : null}
    </div>
  );
}

function SliceRing({
  stops,
  picked,
  onPick,
  roomy,
  hole,
  onHover,
  onLeave,
}: {
  stops: { id: string; color: string; start: number; end: number; weight: number }[];
  picked?: string | null;
  onPick?: (id: string) => void;
  roomy: boolean;
  hole: ReactNode;
  onHover?: (event: PointerEvent<SVGSVGElement>) => void;
  onLeave?: () => void;
}) {
  return (
    <div className={roomy ? "donut-chart roomy" : "donut-chart"}>
      <svg
        className="ring"
        viewBox="0 0 200 200"
        role="img"
        aria-label="Allocation"
        onPointerMove={onHover}
        onPointerDown={onHover}
        onPointerLeave={onLeave}
      >
        {stops.map((slice) => {
          const chosen = picked === slice.id;
          const mid = ((slice.start + slice.end) / 2) * Math.PI * 2;
          const shift = chosen ? 8 : 0;
          const radius = chosen ? 68 : 64;
          const tight = slice.end - slice.start < 0.16;
          return (
            <g
              key={slice.id}
              transform={`translate(${Math.sin(mid) * shift} ${-Math.cos(mid) * shift})`}
              opacity={picked && !chosen ? 0.38 : 1}
            >
              <path
                d={ringPath(slice.start, slice.end, chosen ? 86 : 78, 50)}
                fill={slice.color}
                fillRule="evenodd"
                onClick={() => onPick?.(slice.id)}
              />
              {chosen ? (
                <text
                  x={100 + Math.sin(mid) * radius}
                  y={100 - Math.cos(mid) * radius}
                  textAnchor="middle"
                  dominantBaseline="middle"
                  fontSize={tight ? 8 : 11}
                  fill={slice.color === "#c6a969" || slice.color === "#cbd3d7" ? "#132f43" : "#fff"}
                >
                  {pct(slice.weight, tight ? 0 : 1)}
                </text>
              ) : null}
            </g>
          );
        })}
      </svg>
      <div className="donut-center">{hole}</div>
    </div>
  );
}

function ringPath(start: number, end: number, outer: number, inner: number) {
  const sweep = Math.min(1, end - start);
  if (sweep >= 0.999) {
    return `M 100 ${100 - outer} A ${outer} ${outer} 0 1 1 100 ${100 + outer} A ${outer} ${outer} 0 1 1 100 ${100 - outer} M 100 ${100 - inner} A ${inner} ${inner} 0 1 0 100 ${100 + inner} A ${inner} ${inner} 0 1 0 100 ${100 - inner}`;
  }
  const a0 = start * Math.PI * 2;
  const a1 = end * Math.PI * 2;
  const large = sweep > 0.5 ? 1 : 0;
  const point = (radius: number, angle: number) => `${100 + Math.sin(angle) * radius} ${100 - Math.cos(angle) * radius}`;
  return `M ${point(outer, a0)} A ${outer} ${outer} 0 ${large} 1 ${point(outer, a1)} L ${point(inner, a1)} A ${inner} ${inner} 0 ${large} 0 ${point(inner, a0)} Z`;
}

export function Spark({
  series,
}: {
  series: { id: string; label: string; color: string; dashed?: boolean; points: { date: string; value: number }[] }[];
}) {
  const { hidden } = usePortal();
  const gradient = useId().replace(/:/g, "");
  const wrapRef = useRef<HTMLDivElement>(null);
  const [tip, setTip] = useState<{ date: string; x: number; y: number; width: number } | null>(null);
  const drawn = series.filter((line) => line.points.length > 1);
  if (!drawn.length) return null;
  const dates = [...new Set(drawn.flatMap((line) => line.points.map((point) => point.date)))].sort();
  const values = drawn.flatMap((line) => line.points.map((point) => point.value));
  const min = Math.min(...values);
  const max = Math.max(...values);
  const span = max - min || 1;
  const width = 320;
  const height = 116;
  function yOf(value: number) {
    return 10 + (1 - (value - min) / span) * (height - 28);
  }
  function xOf(date: string) {
    if (dates.length < 2) return 0;
    return (dates.indexOf(date) / (dates.length - 1)) * width;
  }
  function locate(event: PointerEvent<HTMLDivElement>) {
    const box = wrapRef.current?.getBoundingClientRect();
    if (!box || dates.length < 2) return;
    const t = Math.min(1, Math.max(0, (event.clientX - box.left) / box.width));
    const index = Math.round(t * (dates.length - 1));
    setTip({
      date: dates[index],
      x: event.clientX - box.left,
      y: event.clientY - box.top,
      width: box.width,
    });
  }
  const marks = [0, Math.floor(dates.length / 3), Math.floor((dates.length * 2) / 3), dates.length - 1];
  const area = drawn[0];
  const areaCoords = area.points.map((point) => `${xOf(point.date)},${yOf(point.value)}`);
  const areaEnd = xOf(area.points[area.points.length - 1].date);
  const lookups = drawn.map((line) => new Map(line.points.map((point) => [point.date, point.value])));
  const tipX = tip ? xOf(tip.date) : 0;
  const markAt = (x: number, y: number) => ({
    left: `${(x / width) * 100}%`,
    top: `${(y / height) * 100}%`,
  });
  return (
    <div
      className="chart-wrap"
      ref={wrapRef}
      onPointerMove={locate}
      onPointerDown={locate}
      onPointerLeave={() => setTip(null)}
    >
      <div className="chart-plot">
        <svg className="line-chart" viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="none" role="img" aria-label="Portfolio performance chart">
          <defs>
            <linearGradient id={gradient} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" stopColor={area.color} stopOpacity="0.2" />
              <stop offset="1" stopColor={area.color} stopOpacity="0" />
            </linearGradient>
          </defs>
          <path d={`M0 28H${width}M0 62H${width}M0 96H${width}`} className="grid-line" />
          <polygon points={`0,${height} ${areaCoords.join(" ")} ${areaEnd},${height}`} fill={`url(#${gradient})`} />
          {[...drawn.filter((line) => line.dashed), ...drawn.filter((line) => !line.dashed)].map((line) => {
            const coords = line.points.map((point) => `${xOf(point.date)},${yOf(point.value)}`).join(" ");
            return <polyline key={line.id} points={coords} className={line.dashed ? "benchmark-line" : "portfolio-line"} style={{ stroke: line.color }} />;
          })}
          {tip ? <line className="chart-cursor" x1={tipX} x2={tipX} y1="8" y2={height - 8} /> : null}
        </svg>
        {tip ? drawn.map((line, index) => {
          const value = lookups[index].get(tip.date);
          if (value == null) return null;
          return <i key={line.id} className="chart-tip-dot" style={{ ...markAt(tipX, yOf(value)), borderColor: line.color }} />;
        }) : null}
        <i className="chart-end" style={{ ...markAt(areaEnd, yOf(area.points[area.points.length - 1].value)), borderColor: area.color }} />
      </div>
      <div className="chart-labels">
        {marks.map((index) => <span key={dates[index]}>{axisLabel(dates[index])}</span>)}
      </div>
      {tip ? (
        <ChartPop
          title={longDate(tip.date)}
          rows={drawn.map((line, index) => {
            const value = lookups[index].get(tip.date);
            return {
              key: line.id,
              color: line.color,
              label: line.label,
              value: value == null ? "—" : value.toFixed(1),
              hidden,
            };
          })}
          style={tipPlace(tip.x, tip.y, tip.width)}
        />
      ) : null}
    </div>
  );
}

export function windowPoints(points: { date: string; value: number }[], months: number | null, end?: string) {
  if (!points.length) return [];
  const last = end ?? points[points.length - 1].date;
  const capped = points.filter((point) => point.date <= last);
  if (!months) return capped;
  const cursor = new Date(`${last}T00:00:00Z`);
  cursor.setUTCMonth(cursor.getUTCMonth() - months);
  const start = cursor.toISOString().slice(0, 10);
  const sliced = capped.filter((point) => point.date >= start);
  return sliced.length > 1 ? sliced : [];
}

export function sliceSeries(points: { date: string; value: number }[], months: number | null) {
  if (!months || points.length < 2) return points;
  const end = new Date(points[points.length - 1].date);
  end.setMonth(end.getMonth() - months);
  const cut = end.toISOString().slice(0, 10);
  const sliced = points.filter((point) => point.date >= cut);
  return sliced.length > 1 ? sliced : points;
}

export function seriesReturn(points: { date: string; value: number }[]) {
  const first = points[0]?.value;
  const last = points[points.length - 1]?.value;
  if (!first || last == null) return null;
  return last / first - 1;
}

function axisLabel(iso: string) {
  const [year, month] = iso.split("-").map(Number);
  const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  return `${months[(month ?? 1) - 1]} ’${String(year ?? "").slice(2)}`;
}

export function Donut({
  slices,
  active,
  onPick,
}: {
  slices: { id: string; label: string; value: number; color: string; weight: number }[];
  active?: string;
  onPick?: (id: string) => void;
}) {
  const shown = slices.filter((slice) => slice.weight > 0);
  const chosen = shown.find((slice) => slice.id === active) ?? shown[0];
  if (!shown.length) return null;
  return (
    <div className="donut-wrap">
      <div className="donut" role="img" aria-label="Asset allocation">
        <ResponsiveContainer width="100%" height="100%">
          <PieChart>
            <Pie
              data={shown}
              dataKey="weight"
              nameKey="label"
              innerRadius="64%"
              outerRadius="92%"
              paddingAngle={shown.length > 1 ? 1.5 : 0}
              startAngle={90}
              endAngle={-270}
              stroke="none"
              onClick={(_, index) => {
                const slice = shown[index];
                if (slice) onPick?.(slice.id);
              }}
            >
              {shown.map((slice) => (
                <Cell key={slice.id} fill={slice.color} fillOpacity={!active || active === slice.id ? 1 : 0.35} />
              ))}
            </Pie>
            <Tooltip
              content={(props) => {
                const item = props.payload?.[0];
                if (!props.active || !item) return null;
                const weight = typeof item.value === "number" ? item.value : null;
                const payload = item.payload;
                const color = payload && typeof payload === "object" && "color" in payload ? String(payload.color) : undefined;
                return (
                  <div className="chart-pop">
                    <span>
                      <i style={{ background: color }} />
                      {typeof item.name === "string" ? item.name : ""}
                      <strong className="num">{weight == null ? "—" : pct(weight, 1)}</strong>
                    </span>
                  </div>
                );
              }}
            />
          </PieChart>
        </ResponsiveContainer>
        {chosen ? <span className="donut-label num">{pct(chosen.weight, 1)}</span> : null}
      </div>
      <ul className="legend">
        {shown.map((slice) => (
          <li key={slice.id}>
            <button type="button" onClick={() => onPick?.(slice.id)} className={active === slice.id ? "on" : ""}>
              <i style={{ background: slice.color }} />
              <span>{slice.label}</span>
              <strong className="num">{pct(slice.weight, 1)}</strong>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function Bars({ rows }: { rows: { id: string; label: string; weight: number; value: number }[] }) {
  const max = Math.max(...rows.map((row) => row.weight), 0.01);
  return (
    <div className="bars">
      {rows.map((row) => (
        <div key={row.id} className="bar">
          <div className="bar-top">
            <span>{row.label}</span>
            <strong className="num">{pct(row.weight, 1)}</strong>
          </div>
          <div className="bar-track">
            <i style={{ width: `${(row.weight / max) * 100}%` }} />
          </div>
          <Money value={row.value} />
        </div>
      ))}
    </div>
  );
}

function AlignedPct({ value }: { value: number | null }) {
  if (value == null) return <span className="num aligned">—</span>;
  const sign = value > 0 ? "+" : value < 0 ? "−" : "\u00a0";
  return (
    <span className={`num aligned ${toneOf(value)}`}>
      <span>{sign}</span>
      <span>{pct(Math.abs(value))}</span>
    </span>
  );
}

function AlignedMoney({ value }: { value: number }) {
  const { hidden } = usePortal();
  const sign = value > 0 ? "+" : value < 0 ? "−" : "\u00a0";
  return (
    <span className={`num aligned ${toneOf(value)}${hidden ? " privacy-blur" : ""}`}>
      <span>{sign}</span>
      <span>₹ {inr(Math.abs(value))}</span>
    </span>
  );
}

function initials(name: string) {
  const parts = name.replace(/[^A-Za-z0-9 ]/g, " ").split(/\s+/).filter(Boolean);
  return ((parts[0]?.[0] ?? "") + (parts[1]?.[0] ?? "")).toUpperCase() || "•";
}

export function SecurityMark({ row, large = false }: { row: Pick<Position, "name" | "symbol" | "isin">; large?: boolean }) {
  const [src, setSrc] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let live = true;
    setSrc(null);
    setFailed(false);
    void loadLogo(row).then((next) => {
      if (!live) return;
      if (next) setSrc(next);
      else setFailed(true);
    });
    return () => {
      live = false;
    };
  }, [row.isin, row.symbol]);
  const klass = ["security-avatar", large ? "large" : "", src && !failed ? "logo" : ""].filter(Boolean).join(" ");
  if (failed || !src) return <div className={klass} aria-hidden="true">{initials(row.name)}</div>;
  return <img className={klass} src={src} alt="" onError={() => setFailed(true)} />;
}

function useSpark(row: Position) {
  const [points, setPoints] = useState<number[] | null>(() => peekSpark(row));
  useEffect(() => {
    let live = true;
    setPoints(peekSpark(row));
    void loadSpark(row).then((next) => {
      if (live) setPoints(next);
    });
    return () => {
      live = false;
    };
  }, [row.asset, row.isin, row.name, row.sleeve, row.symbol]);
  return points;
}

function Sparkline({ points }: { points: number[] | null }) {
  const gradientId = `spark-${useId().replace(/:/g, "")}`;
  if (!points || points.length < 2) return <span className="holding-spark-wrap" aria-hidden="true" />;
  const min = Math.min(...points);
  const max = Math.max(...points);
  const span = max - min || 1;
  const line = points.map((value, index) => {
    const x = (index / (points.length - 1)) * 64;
    const y = 22 - ((value - min) / span) * 18;
    return `${index ? "L" : "M"}${x.toFixed(1)} ${y.toFixed(1)}`;
  }).join(" ");
  const tone = points[points.length - 1] > points[0] ? "up" : points[points.length - 1] < points[0] ? "down" : "";
  const color = tone === "down" ? "#b95f57" : "#287b78";
  return (
    <span className={tone ? `holding-spark-wrap ${tone}` : "holding-spark-wrap"} aria-hidden="true">
      <svg className={tone ? `holding-spark ${tone}` : "holding-spark"} viewBox="0 0 64 24">
        <defs>
          <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={color} stopOpacity="0.34" />
            <stop offset="100%" stopColor={color} stopOpacity="0" />
          </linearGradient>
        </defs>
        <path className="holding-spark-fill" d={`${line} L64 24 L0 24 Z`} fill={`url(#${gradientId})`} />
        <path className="holding-spark-line" d={line} />
      </svg>
    </span>
  );
}

function HoldFace({
  row,
  cash,
  value,
  realised,
  move,
  xirr,
  members,
}: {
  row: Position;
  cash: boolean;
  value?: number;
  realised?: number;
  move?: number | null;
  xirr?: number | null;
  members?: number;
}) {
  const { bookId, context } = usePortal();
  const family = bookById(bookId).kind === "family";
  const memberView = context !== "family" && !context.startsWith("g:");
  const owner = family && !members && !memberView ? memberName(bookId, row.member) : "";
  const shownMove = move !== undefined ? move : (row.unrealisedPct != null ? row.unrealisedPct : row.gainPct ? row.gainPct : null);
  const shownXirr = xirr !== undefined ? xirr : row.xirr;
  const spark = useSpark(row);
  return (
    <>
      <SecurityMark row={row} />
      <div className="security-name">
        <strong>{row.name}</strong>
        {cash ? (owner ? <span>{owner}</span> : null) : (
          <span className="security-meta">
            <span className="security-kind">{`${row.symbol} · ${row.sector}`}</span>
            {members ? <span className="meta-pipe" aria-hidden="true">|</span> : null}
            {members ? <span className="member-count"><span className="num">{members}</span> members</span> : null}
          </span>
        )}
      </div>
      <Sparkline points={spark} />
      <div className="holding-value">
        <strong className="holding-figure"><Money value={value ?? row.value} /></strong>
        {owner ? <span className="holding-account">{owner}</span> : null}
      </div>
      <span className="holding-figure returns">
        <span className="return-fact">
          <span className="figure-label">Unrealised gain/loss</span>
          <AlignedPct value={shownMove} />
        </span>
        <span className="return-fact">
          <span className="figure-label">XIRR</span>
          <AlignedPct value={shownXirr} />
        </span>
        <span className="return-fact">
          <span className="figure-label">Realised gain/loss</span>
          <AlignedMoney value={realised ?? row.realised} />
        </span>
      </span>
    </>
  );
}

function HoldLink({ row, cash }: { row: Position; cash: boolean }) {
  return (
    <Link className="holding-row" to={`/holdings/${row.id}`}>
      <HoldFace row={row} cash={cash} />
      <Caret />
    </Link>
  );
}

export function HoldingRow({ row }: { row: Position }) {
  return <HoldLink row={row} cash={row.asset === "cash"} />;
}

export function HoldingBundle({ rows }: { rows: Position[] }) {
  const { bookId } = usePortal();
  const [open, setOpen] = useState(false);
  const members = new Set(rows.map((row) => row.member));
  if (rows.length < 2 || members.size < 2) {
    return rows.map((row) => <HoldingRow key={row.id} row={row} />);
  }
  const head = rows[0];
  const value = round2(rows.reduce((sum, row) => sum + row.value, 0));
  const realised = round2(rows.reduce((sum, row) => sum + row.realised, 0));
  const cost = rows.reduce((sum, row) => sum + row.cost, 0);
  const gain = rows.reduce((sum, row) => sum + (row.unrealised ?? row.gain), 0);
  const ordered = [...rows].sort((a, b) => memberName(bookId, a.member).localeCompare(memberName(bookId, b.member)) || b.value - a.value);
  return (
    <div className={open ? "holding-bundle open" : "holding-bundle"}>
      <button type="button" className="holding-row" aria-expanded={open} onClick={() => setOpen((current) => !current)}>
        <HoldFace row={head} cash={head.asset === "cash"} value={value} realised={realised} move={cost ? gain / cost : null} xirr={null} members={members.size} />
        <Caret />
      </button>
      <div className="holding-split-wrap" aria-hidden={open ? undefined : true}>
        <div className="holding-split">
          <div className="holding-split-inner">
            {ordered.map((row) => (
              <Link key={row.id} className="holding-split-row" to={`/holdings/${row.id}`} tabIndex={open ? undefined : -1}>
                <span>
                  <strong>{memberName(bookId, row.member)}</strong>
                  {row.asset === "cash" ? null : <span><span className="num">{units(row.qty)}</span> qty</span>}
                </span>
                <b><Money value={row.value} /></b>
                <Caret />
              </Link>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

export function TxnRow({ txn, split = false }: { txn: Transaction; split?: boolean }) {
  return (
    <Link className="transaction-row" to={`/transactions/${txn.id}`}>
      <TxnSummary txn={txn} qty={txn.qty} amount={txn.amount} price={txn.price} split={split} />
      <Caret />
    </Link>
  );
}

export function TxnBundle({ txns }: { txns: Transaction[] }) {
  const { bookId } = usePortal();
  const [open, setOpen] = useState(false);
  const members = new Set(txns.map((txn) => txn.member));
  if (txns.length < 2 || members.size < 2) {
    return txns.map((txn) => <TxnRow key={txn.id} txn={txn} />);
  }
  const head = txns[0];
  const qty = round2(txns.reduce((sum, txn) => sum + txn.qty, 0));
  const amount = round2(txns.reduce((sum, txn) => sum + txn.amount, 0));
  const price = txns.every((txn) => txn.price === head.price) ? head.price : null;
  const ordered = [...txns].sort((a, b) => memberName(bookId, a.member).localeCompare(memberName(bookId, b.member)) || b.amount - a.amount);
  return (
    <div className={open ? "txn-bundle open" : "txn-bundle"}>
      <button type="button" className="transaction-row" aria-expanded={open} onClick={() => setOpen((value) => !value)}>
        <TxnSummary txn={head} qty={qty} amount={amount} price={price} members={members.size} />
        <Caret />
      </button>
      {open ? (
        <div className="txn-split">
          {ordered.map((txn) => (
            <Link key={txn.id} className="txn-split-row" to={`/transactions/${txn.id}`}>
              <span>
                <strong>{memberName(bookId, txn.member)}</strong>
                <span>
                  {txn.side === "buy" || txn.side === "sell" ? <><span className="num">{units(txn.qty)}</span> qty @ <Money value={txn.price} /></> : null}
                  {txn.side === "dividend" ? <><span className="num">{units(txn.qty)}</span> shares</> : null}
                </span>
              </span>
              <b><Money value={txn.amount} /></b>
            </Link>
          ))}
        </div>
      ) : null}
    </div>
  );
}

function TxnSummary({
  txn,
  qty,
  amount,
  price,
  members,
  split = false,
}: {
  txn: Transaction;
  qty: number;
  amount: number;
  price: number | null;
  members?: number;
  split?: boolean;
}) {
  return (
    <>
      <span className={txn.side === "sell" ? "trade-badge sell" : "trade-badge"}>{sideLabel(txn.side).toUpperCase()}</span>
      <div>
        <strong>{txn.name}</strong>
        <span>
          {longDate(txn.date)}
          {txn.side === "buy" || txn.side === "sell" ? <>
            {" · "}
            <span className="num">{units(qty)}</span>
            {" qty"}
            {price != null ? split
              ? <> <span className="txn-pipe" aria-hidden="true">|</span> <Money value={price} /></>
              : <> @ <Money value={price} /></> : null}
          </> : null}
          {txn.side === "dividend" ? <> · <span className="num">{units(qty)}</span> shares</> : null}
          {txn.side === "inflow" ? " · Capital added" : null}
          {members ? <> · <span className="num">{members}</span> members</> : null}
        </span>
      </div>
      <b><Money value={amount} /></b>
    </>
  );
}

function Caret() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true">
      <path d="m9 18 6-6-6-6" />
    </svg>
  );
}

export function Empty({ children }: { children: ReactNode }) {
  return <p className="empty">{children}</p>;
}

export function usePaged<T>(items: T[], size: number, resetKey: string, initialPage = 0, onPage?: (page: number) => void) {
  const [page, setPageState] = useState(initialPage);
  const seen = useRef(resetKey);
  const notify = useRef(onPage);
  notify.current = onPage;
  function setPage(next: number) {
    setPageState(next);
    notify.current?.(next);
  }
  useEffect(() => {
    if (seen.current === resetKey) return;
    seen.current = resetKey;
    setPageState(0);
    notify.current?.(0);
  }, [resetKey]);
  const pages = Math.max(1, Math.ceil(items.length / size));
  const current = Math.min(page, pages - 1);
  const start = current * size;
  return {
    page: current,
    pages,
    start,
    slice: items.slice(start, start + size),
    setPage,
  };
}

export function Pager({
  page,
  pages,
  total,
  start,
  size,
  onPage,
}: {
  page: number;
  pages: number;
  total: number;
  start: number;
  size: number;
  onPage: (page: number) => void;
}) {
  if (pages <= 1) return null;
  const from = start + 1;
  const to = Math.min(total, start + size);
  return (
    <nav className="pager" aria-label="Pages">
      <button type="button" onClick={() => onPage(page - 1)} disabled={page === 0}>Previous</button>
      <span>
        <span className="num">{from}</span>–<span className="num">{to}</span>
        {" of "}
        <span className="num">{total}</span>
      </span>
      <button type="button" onClick={() => onPage(page + 1)} disabled={page >= pages - 1}>Next</button>
    </nav>
  );
}
