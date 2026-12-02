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

const tools = [
  { label: "calendar", y: 34 },
  { label: "gmail", y: 78 },
  { label: "github", y: 122 },
  { label: "web_fetch", y: 166 },
];

function toolCurve(toY: number) {
  return `M118 100 C170 100 170 ${toY} 222 ${toY}`;
}

export function CodeModeFigure() {
  return (
    <Svg viewBox="0 0 320 200">
      <rect x="26" y="40" width="92" height="120" rx="10" className={panel} />
      {[62, 76, 90, 104, 118, 132].map((y, index) => (
        <rect
          key={y}
          x={index % 3 === 0 ? 38 : 46}
          y={y}
          width={[54, 40, 62, 30, 48, 36][index]}
          height="4"
          rx="2"
          className={index === 3 ? "fill-foreground/60" : "fill-foreground/20"}
        />
      ))}
      {tools.map((tool) => (
        <path key={tool.label} d={toolCurve(tool.y)} className={line} />
      ))}
      {tools.map((tool, index) => (
        <Dot key={`dot-${tool.label}`} path={toolCurve(tool.y)} delay={index * 0.45} />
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
          <text x="261" y={tool.y + 3.5} textAnchor="middle" className={label}>
            {tool.label}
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

export function ProfilesFigure() {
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

export function CronFigure() {
  const days = ["M", "T", "W", "T", "F", "S", "S"];

  return (
    <Svg viewBox="0 0 220 120">
      <text x="110" y="30" textAnchor="middle" className={label}>
        0 9 * * 1-5
      </text>
      {days.map((day, index) => {
        const x = 20 + index * 26;
        const weekday = index < 5;

        return (
          <g key={index}>
            <rect
              x={x}
              y="46"
              width="20"
              height="34"
              rx="6"
              className={weekday ? "fill-foreground/10 stroke-foreground/40" : panel}
              strokeDasharray={weekday ? undefined : "2 3"}
            />
            {weekday && <circle cx={x + 10} cy="58" r="2.5" className="fill-foreground/70" />}
            <text x={x + 10} y="98" textAnchor="middle" className={label}>
              {day}
            </text>
          </g>
        );
      })}
    </Svg>
  );
}

const hookPath = "M76 60 L142 60";

export function WebhookFigure() {
  return (
    <Svg viewBox="0 0 220 120">
      <rect x="22" y="47" width="54" height="26" rx="13" className={panel} />
      <text x="49" y="63" textAnchor="middle" className={label}>
        POST
      </text>
      <path d={hookPath} className={line} />
      <Dot path={hookPath} />
      <rect
        x="142"
        y="36"
        width="52"
        height="48"
        rx="12"
        className="fill-card stroke-foreground/45"
      />
      <path
        d="M158 61 L165 68 L179 53"
        className="fill-none stroke-foreground/70"
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <text x="168" y="102" textAnchor="middle" className={label}>
        /hooks/work/github
      </text>
    </Svg>
  );
}

export function ReminderFigure() {
  return (
    <Svg viewBox="0 0 220 120">
      <line x1="20" y1="64" x2="200" y2="64" className={line} />
      <line
        x1="58"
        y1="64"
        x2="150"
        y2="64"
        className="stroke-foreground/50"
        strokeDasharray="2 4"
      />
      <circle cx="58" cy="64" r="4" className="fill-foreground/60" />
      <text x="58" y="88" textAnchor="middle" className={label}>
        now
      </text>
      <circle cx="150" cy="64" r="12" className="fill-card stroke-foreground/45" />
      <circle cx="150" cy="64" r="3.5" className="fill-foreground/70" />
      <text x="150" y="40" textAnchor="middle" className={label}>
        2:00
      </text>
      <text x="150" y="94" textAnchor="middle" className={label}>
        leave for SFO
      </text>
    </Svg>
  );
}

export function PollFigure() {
  return (
    <Svg viewBox="0 0 220 120">
      {[14, 28, 42].map((radius) => (
        <circle key={radius} cx="96" cy="60" r={radius} className={line} />
      ))}
      <path d="M96 60 L96 18" className="stroke-foreground/50" strokeLinecap="round" />
      <circle cx="96" cy="60" r="3" className="fill-foreground/60" />
      <circle cx="126" cy="31" r="7" className="fill-card stroke-foreground/60" />
      <path
        d="M123 31 L125.5 33.5 L129.5 28.5"
        className="fill-none stroke-foreground/80"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <text x="142" y="34" className={label}>
        PR #42 green
      </text>
    </Svg>
  );
}

const runSlots = ["env", "stdin", "files"];

export function UnprivilegedRunFigure() {
  return (
    <Svg viewBox="0 0 220 120">
      <rect x="40" y="16" width="140" height="88" rx="14" className={panel} />
      <text x="56" y="36" className={label}>
        tetherbox-agent
      </text>
      {runSlots.map((slot, index) => (
        <g key={slot}>
          <text x="56" y={58 + index * 16} className={label}>
            {slot}
          </text>
          <rect
            x="96"
            y={51 + index * 16}
            width="68"
            height="10"
            rx="5"
            className="fill-none stroke-foreground/25"
            strokeDasharray="2 3"
          />
        </g>
      ))}
    </Svg>
  );
}

const pinnedPath = "M56 60 C80 60 88 36 112 36";

export function PinnedHostFigure() {
  return (
    <Svg viewBox="0 0 220 120">
      <circle cx="40" cy="60" r="16" className="fill-card stroke-foreground/45" />
      <circle cx="35" cy="60" r="4.5" className={strong} />
      <path
        d="M39.5 60 L50 60 M47 60 L47 64 M44 60 L44 63"
        className={strong}
        strokeLinecap="round"
      />

      <path d={pinnedPath} className={line} />
      <Dot path={pinnedPath} />
      <rect x="112" y="24" width="92" height="24" rx="12" className={panel} />
      <text x="158" y="39" textAnchor="middle" className="fill-foreground/75 font-mono text-[9px]">
        api.github.com
      </text>

      <path d="M56 60 C80 60 88 84 112 84" className={line} strokeDasharray="2 3" />
      <circle cx="84" cy="72" r="6" className="fill-card" />
      <path
        d="M80.5 68.5 L87.5 75.5 M87.5 68.5 L80.5 75.5"
        className={strong}
        strokeLinecap="round"
      />
      <rect
        x="112"
        y="72"
        width="92"
        height="24"
        rx="12"
        className="fill-none stroke-foreground/20"
        strokeDasharray="2 3"
      />
      <text x="158" y="87" textAnchor="middle" className="fill-foreground/40 font-mono text-[9px]">
        any other host
      </text>
    </Svg>
  );
}

const tokenRows = [
  { name: "daemon", y: 38, real: true },
  { name: "agent", y: 82, real: false },
];

export function PlaceholderTokenFigure() {
  return (
    <Svg viewBox="0 0 220 120">
      {tokenRows.map((row) => (
        <g key={row.name}>
          <text x="20" y={row.y + 3} className={label}>
            {row.name}
          </text>
          <rect x="66" y={row.y - 12} width="136" height="24" rx="12" className={panel} />
          {Array.from({ length: 12 }, (_, index) => (
            <circle
              key={index}
              cx={81 + index * 9.6}
              cy={row.y}
              r="2.2"
              className={row.real ? "fill-foreground/70" : "fill-none stroke-foreground/45"}
            />
          ))}
        </g>
      ))}
      <path d="M134 54 L134 66" className={line} strokeDasharray="2 3" />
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

const sshPath = "M84 60 L136 60";

export function SshInstallFigure() {
  return (
    <Svg viewBox="0 0 220 120">
      <rect x="12" y="38" width="72" height="44" rx="14" className={panel} />
      <text x="48" y="63" textAnchor="middle" className={label}>
        laptop
      </text>
      <path d={sshPath} className={line} />
      <Dot path={sshPath} />
      <text x="110" y="52" textAnchor="middle" className={label}>
        ssh
      </text>
      <rect
        x="136"
        y="38"
        width="72"
        height="44"
        rx="14"
        className="fill-card stroke-foreground/45"
      />
      <text x="172" y="63" textAnchor="middle" className="fill-foreground/75 font-mono text-[9px]">
        vm
      </text>
    </Svg>
  );
}

const tailnetPath = "M62 68 L98 68";

function Node({ x, y }: { x: number; y: number }) {
  return (
    <>
      <circle cx={x} cy={y} r="10" className="fill-card stroke-foreground/45" />
      <circle cx={x} cy={y} r="3" className="fill-foreground/70" />
    </>
  );
}

export function TailnetFigure() {
  return (
    <Svg viewBox="0 0 220 120">
      <rect
        x="16"
        y="16"
        width="128"
        height="88"
        rx="16"
        className="fill-foreground/[0.03] stroke-foreground/30"
        strokeDasharray="3 4"
      />
      <text x="30" y="34" className={label}>
        tailnet
      </text>
      <path d={tailnetPath} className={line} />
      <Dot path={tailnetPath} />
      <Node x={52} y={68} />
      <Node x={108} y={68} />
      <text x="52" y="92" textAnchor="middle" className={label}>
        you
      </text>
      <text x="108" y="92" textAnchor="middle" className={label}>
        vm
      </text>

      <path d="M182 68 L144 68" className={line} strokeDasharray="2 3" />
      <circle cx="163" cy="68" r="6" className="fill-card" />
      <path
        d="M159.5 64.5 L166.5 71.5 M166.5 64.5 L159.5 71.5"
        className={strong}
        strokeLinecap="round"
      />
      <circle
        cx="192"
        cy="68"
        r="10"
        className="fill-none stroke-foreground/25"
        strokeDasharray="2 3"
      />
      <text x="192" y="92" textAnchor="middle" className="fill-foreground/40 font-mono text-[9px]">
        public
      </text>
    </Svg>
  );
}

const browserRuns = [30, 60, 90];

function browserPath(y: number) {
  return `M68 ${y} C94 ${y} 96 60 122 60`;
}

export function SharedBrowserFigure() {
  return (
    <Svg viewBox="0 0 220 120">
      {browserRuns.map((y, index) => (
        <g key={y}>
          <rect x="20" y={y - 9} width="48" height="18" rx="9" className={panel} />
          <text x="44" y={y + 3} textAnchor="middle" className={label}>
            run
          </text>
          <path d={browserPath(y)} className={line} />
          <Dot path={browserPath(y)} delay={index * 1.1} />
        </g>
      ))}
      <rect
        x="122"
        y="26"
        width="80"
        height="68"
        rx="12"
        className="fill-card stroke-foreground/45"
      />
      <path d="M122 42 L202 42" className={line} />
      {[133, 140, 147].map((x) => (
        <circle key={x} cx={x} cy="34" r="1.8" className="fill-foreground/35" />
      ))}
      <circle cx="162" cy="68" r="9" className={strong} />
      <path
        d="M158 68 L161 71 L166.5 65"
        className="fill-none stroke-foreground/70"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  );
}

const rollbackPath = "M156 60 C140 28 80 28 64 60";

export function RollbackFigure() {
  return (
    <Svg viewBox="0 0 220 120">
      <path d="M24 72 L196 72" className={line} />
      <circle cx="60" cy="72" r="9" className="fill-card stroke-foreground/60" />
      <circle cx="60" cy="72" r="3" className="fill-foreground/70" />
      <circle
        cx="160"
        cy="72"
        r="9"
        className="fill-card stroke-foreground/30"
        strokeDasharray="2 3"
      />
      <path d="M157 69 L163 75 M163 69 L157 75" className={strong} strokeLinecap="round" />
      <text x="60" y="98" textAnchor="middle" className={label}>
        v1.4
      </text>
      <text x="160" y="98" textAnchor="middle" className={label}>
        v1.5
      </text>
      <path d={rollbackPath} className={strong} />
      <path
        d="M69.8 54.2 L64 60 L63.6 51.1"
        className={strong}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <Dot path={rollbackPath} />
      <text x="110" y="26" textAnchor="middle" className={label}>
        restore
      </text>
    </Svg>
  );
}
