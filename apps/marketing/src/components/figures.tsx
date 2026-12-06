import type { CSSProperties, ReactNode } from "react";

const line = "fill-none stroke-foreground/25";
const strong = "fill-none stroke-foreground/50";
const panel = "fill-foreground/[0.03] stroke-foreground/25";
const label = "fill-foreground/55 font-mono text-[9px]";

function travel(path: string, delay = 0): CSSProperties {
  return { offsetPath: `path("${path}")`, animationDelay: `${delay}s` };
}

function Dot({ path, delay }: { path: string; delay?: number }) {
  return (
    <circle r="2.5" className="animate-travel fill-foreground/70" style={travel(path, delay)} />
  );
}

function Svg({ viewBox, children }: { viewBox: string; children: ReactNode }) {
  return (
    <svg viewBox={viewBox} className="h-auto w-full" aria-hidden="true">
      {children}
    </svg>
  );
}

const hosts = [
  { label: "calendar", y: 34 },
  { label: "gmail", y: 78 },
  { label: "github", y: 122 },
  { label: "linear", y: 166 },
];

function hostCurve(toY: number) {
  return `M176 100 C206 100 206 ${toY} 230 ${toY}`;
}

export function SecretProxyFigure() {
  const ingressPath = "M76 100 L114 100";

  return (
    <Svg viewBox="0 0 320 200">
      <rect x="16" y="76" width="60" height="48" rx="10" className={panel} />
      <text x="46" y="103" textAnchor="middle" className={label}>
        agent
      </text>
      <path d={ingressPath} className={line} />
      <Dot path={ingressPath} delay={0} />
      <rect
        x="114"
        y="60"
        width="62"
        height="80"
        rx="10"
        className="fill-card stroke-foreground/45"
      />
      <text x="145" y="92" textAnchor="middle" className={label}>
        proxy
      </text>
      <circle cx="137" cy="114" r="4" className={strong} />
      <path d="M141 114 L155 114 M150 114 L150 118 M154 114 L154 117" className={strong} />
      {hosts.map((host) => (
        <path key={host.label} d={hostCurve(host.y)} className={line} />
      ))}
      {hosts.map((host, index) => (
        <Dot key={`dot-${host.label}`} path={hostCurve(host.y)} delay={index * 0.45} />
      ))}
      {hosts.map((host) => (
        <g key={`node-${host.label}`}>
          <rect
            x="230"
            y={host.y - 11}
            width="74"
            height="22"
            rx="11"
            className="fill-background stroke-foreground/25"
          />
          <text x="267" y={host.y + 3.5} textAnchor="middle" className={label}>
            {host.label}
          </text>
        </g>
      ))}
    </Svg>
  );
}

const stack = [
  { offset: 0, label: "homelab" },
  { offset: 1, label: "work" },
  { offset: 2, label: "personal" },
];

export function BotsFigure() {
  return (
    <Svg viewBox="0 0 320 200">
      {stack.map((card) => {
        const x = 64 + card.offset * 22;
        const y = 34 + card.offset * 22;
        const front = card.offset === stack.length - 1;

        return (
          <g key={card.label}>
            <rect
              x={x}
              y={y}
              width="150"
              height="96"
              rx="12"
              className={
                front ? "fill-card stroke-foreground/45" : "fill-card stroke-foreground/20"
              }
            />
            <circle cx={x + 20} cy={y + 20} r="7" className={front ? strong : line} />
            <text x={x + 34} y={y + 23} className={label}>
              {card.label}
            </text>
            {front && (
              <>
                <rect
                  x={x + 14}
                  y={y + 44}
                  width="96"
                  height="4"
                  rx="2"
                  className="fill-foreground/20"
                />
                <rect
                  x={x + 14}
                  y={y + 56}
                  width="70"
                  height="4"
                  rx="2"
                  className="fill-foreground/20"
                />
                <rect
                  x={x + 14}
                  y={y + 68}
                  width="84"
                  height="4"
                  rx="2"
                  className="fill-foreground/20"
                />
              </>
            )}
          </g>
        );
      })}
    </Svg>
  );
}

function onDial({ minute, radius }: { minute: number; radius: number }) {
  const angle = (minute / (12 * 60)) * Math.PI * 2 - Math.PI / 2;

  return { x: 140 + radius * Math.cos(angle), y: 100 + radius * Math.sin(angle) };
}

const dialMarks = [
  { minute: 90, label: "webhook" },
  { minute: 180, label: "cron" },
  { minute: 285, label: "reminder" },
];

export function AlwaysOnFigure() {
  return (
    <Svg viewBox="0 0 320 200">
      <circle cx="140" cy="100" r="70" className={panel} />
      {Array.from({ length: 60 }, (_, tick) => {
        const outer = onDial({ minute: tick * 12, radius: 70 });
        const inner = onDial({ minute: tick * 12, radius: tick % 5 === 0 ? 62 : 66 });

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
      {dialMarks.map((mark) => {
        const point = onDial({ minute: mark.minute, radius: 70 });

        return (
          <g key={mark.label}>
            <circle
              cx={point.x}
              cy={point.y}
              r="4"
              className="fill-background stroke-foreground/70"
            />
            <path
              d={`M${point.x + 6} ${point.y} L222 ${point.y}`}
              className={line}
              strokeDasharray="2 3"
            />
            <text x="228" y={point.y + 3} className={label}>
              {mark.label}
            </text>
          </g>
        );
      })}
    </Svg>
  );
}

export function SkillFigure() {
  return (
    <Svg viewBox="0 0 220 120">
      <rect x="62" y="16" width="96" height="88" rx="12" className={panel} />
      <text x="76" y="36" className={label}>
        SKILL.md
      </text>
      {[50, 62, 74, 86].map((y, index) => (
        <rect
          key={y}
          x="76"
          y={y}
          width={[64, 48, 58, 36][index]}
          height="4"
          rx="2"
          className="fill-foreground/20"
        />
      ))}
    </Svg>
  );
}

export function ModuleFigure() {
  return (
    <Svg viewBox="0 0 220 120">
      <rect x="62" y="16" width="96" height="88" rx="12" className={panel} />
      <text x="76" y="36" className={label}>
        index.ts
      </text>
      <text x="76" y="64" className="fill-foreground/60 font-mono text-[20px]">
        {"{ }"}
      </text>
      <rect x="76" y="78" width="54" height="4" rx="2" className="fill-foreground/20" />
      <rect x="76" y="88" width="38" height="4" rx="2" className="fill-foreground/20" />
    </Svg>
  );
}

const mcpNodes = [
  { x: 52, y: 32 },
  { x: 168, y: 32 },
  { x: 52, y: 88 },
  { x: 168, y: 88 },
];

export function McpFigure() {
  return (
    <Svg viewBox="0 0 220 120">
      {mcpNodes.map((node) => (
        <path key={`${node.x}-${node.y}`} d={`M110 60 L${node.x} ${node.y}`} className={line} />
      ))}
      {mcpNodes.map((node, index) => (
        <Dot
          key={`dot-${node.x}-${node.y}`}
          path={`M${node.x} ${node.y} L110 60`}
          delay={index * 0.7}
        />
      ))}
      {mcpNodes.map((node) => (
        <circle
          key={`node-${node.x}-${node.y}`}
          cx={node.x}
          cy={node.y}
          r="10"
          className="fill-card stroke-foreground/35"
        />
      ))}
      <rect
        x="90"
        y="42"
        width="40"
        height="36"
        rx="10"
        className="fill-card stroke-foreground/50"
      />
      <text x="110" y="63" textAnchor="middle" className={label}>
        mcp
      </text>
    </Svg>
  );
}

export function MemoryFigure() {
  return (
    <Svg viewBox="0 0 220 120">
      <rect x="62" y="16" width="96" height="88" rx="12" className={panel} />
      <text x="76" y="36" className={label}>
        MEMORY.md
      </text>
      {[50, 62, 74].map((y, index) => (
        <rect
          key={y}
          x="76"
          y={y}
          width={[58, 66, 40][index]}
          height="4"
          rx="2"
          className="fill-foreground/20"
        />
      ))}
      <rect x="76" y="86" width="30" height="4" rx="2" className="fill-foreground/20" />
      <rect x="109" y="83" width="2" height="10" rx="1" className="fill-foreground/70" />
    </Svg>
  );
}
