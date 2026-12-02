import type { CSSProperties } from "react";

const tools = [
  { label: "github", y: 34 },
  { label: "linear", y: 78 },
  { label: "sentry", y: 122 },
  { label: "web_fetch", y: 166 },
];

function curve(toY: number) {
  return `M118 100 C170 100 170 ${toY} 222 ${toY}`;
}

function travelStyle(path: string, delay: number): CSSProperties {
  return { offsetPath: `path("${path}")`, animationDelay: `${delay}s` };
}

export function CodeModeFigure() {
  return (
    <svg viewBox="0 0 320 200" className="h-auto w-full" aria-hidden="true">
      <rect
        x="26"
        y="40"
        width="92"
        height="120"
        rx="8"
        className="fill-foreground/[0.03] stroke-foreground/25"
      />
      <circle cx="38" cy="52" r="2" className="fill-foreground/25" />
      <circle cx="46" cy="52" r="2" className="fill-foreground/25" />
      <circle cx="54" cy="52" r="2" className="fill-foreground/25" />
      {[70, 82, 94, 106, 118, 130, 142].map((y, index) => (
        <rect
          key={y}
          x={index % 3 === 0 ? 38 : 46}
          y={y}
          width={[54, 40, 62, 30, 48, 58, 26][index]}
          height="4"
          rx="2"
          className={index === 3 ? "fill-[var(--buddy-lime)]/70" : "fill-foreground/20"}
        />
      ))}
      {tools.map((tool) => (
        <path key={tool.label} d={curve(tool.y)} className="fill-none stroke-foreground/20" />
      ))}
      {tools.map((tool, index) => (
        <circle
          key={`dot-${tool.label}`}
          r="2.5"
          className="animate-travel fill-[var(--buddy-lime)]"
          style={travelStyle(curve(tool.y), index * 0.45)}
        />
      ))}
      {tools.map((tool) => (
        <g key={`node-${tool.label}`}>
          <rect
            x="222"
            y={tool.y - 11}
            width="78"
            height="22"
            rx="11"
            className="fill-background stroke-foreground/25"
          />
          <text
            x="261"
            y={tool.y + 3.5}
            textAnchor="middle"
            className="fill-foreground/60 font-mono text-[9px]"
          >
            {tool.label}
          </text>
        </g>
      ))}
    </svg>
  );
}

const layers = [
  { y: 112, label: "oncall", color: "var(--buddy-amber)" },
  { y: 76, label: "home", color: "var(--buddy-sky)" },
  { y: 40, label: "work", color: "var(--buddy-coral)" },
];

function rhombus(y: number) {
  return `M160 ${y} L250 ${y + 30} L160 ${y + 60} L70 ${y + 30} Z`;
}

export function ProfilesFigure() {
  return (
    <svg viewBox="0 0 320 200" className="h-auto w-full" aria-hidden="true">
      {layers.map((layer, index) => (
        <g key={layer.label}>
          <path
            d={rhombus(layer.y)}
            className={
              index === layers.length - 1
                ? "fill-card stroke-foreground/40"
                : "fill-card stroke-foreground/20"
            }
          />
          <path
            d={`M160 ${layer.y + 14} L208 ${layer.y + 30} L160 ${layer.y + 46} L112 ${layer.y + 30} Z`}
            fill="none"
            stroke={layer.color}
            strokeOpacity={index === layers.length - 1 ? 0.8 : 0.35}
            strokeDasharray="3 3"
          />
          <line
            x1="250"
            y1={layer.y + 30}
            x2="276"
            y2={layer.y + 30}
            className="stroke-foreground/20"
          />
          <text x="280" y={layer.y + 33} className="fill-foreground/55 font-mono text-[9px]">
            {layer.label}
          </text>
        </g>
      ))}
    </svg>
  );
}

const marks = [
  { minute: 90, label: "13:30 webhook" },
  { minute: 180, label: "15:00 cron" },
  { minute: 285, label: "16:45 reminder" },
];

function onDial(minute: number, radius: number) {
  const angle = (minute / (12 * 60)) * Math.PI * 2 - Math.PI / 2;

  return { x: 140 + radius * Math.cos(angle), y: 100 + radius * Math.sin(angle) };
}

export function AlwaysOnFigure() {
  return (
    <svg viewBox="0 0 320 200" className="h-auto w-full" aria-hidden="true">
      <circle cx="140" cy="100" r="70" className="fill-foreground/[0.02] stroke-foreground/25" />
      <circle
        cx="140"
        cy="100"
        r="52"
        className="fill-none stroke-foreground/10"
        strokeDasharray="2 4"
      />
      {Array.from({ length: 60 }, (_, tick) => {
        const outer = onDial(tick * 12, 70);
        const inner = onDial(tick * 12, tick % 5 === 0 ? 62 : 66);

        return (
          <line
            key={tick}
            x1={outer.x}
            y1={outer.y}
            x2={inner.x}
            y2={inner.y}
            className={tick % 5 === 0 ? "stroke-foreground/35" : "stroke-foreground/15"}
          />
        );
      })}
      <line
        x1="140"
        y1="100"
        x2="140"
        y2="58"
        className="stroke-foreground/50"
        strokeLinecap="round"
      />
      <line
        x1="140"
        y1="100"
        x2="172"
        y2="112"
        className="stroke-foreground/35"
        strokeLinecap="round"
      />
      <circle cx="140" cy="100" r="3" className="fill-foreground/60" />
      {marks.map((mark) => {
        const point = onDial(mark.minute, 70);
        const label = { x: 228, y: point.y };

        return (
          <g key={mark.label}>
            <circle cx={point.x} cy={point.y} r="7" className="fill-[var(--buddy-lime)]/15" />
            <circle cx={point.x} cy={point.y} r="3" className="fill-[var(--buddy-lime)]" />
            <path
              d={`M${point.x + 6} ${point.y} L${label.x - 6} ${label.y}`}
              className="stroke-foreground/15"
              strokeDasharray="2 3"
            />
            <text x={label.x} y={label.y + 3} className="fill-foreground/55 font-mono text-[9px]">
              {mark.label}
            </text>
          </g>
        );
      })}
    </svg>
  );
}
