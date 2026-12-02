import type { CSSProperties, ReactNode } from "react";
import { cn } from "@tetherbox/ui/lib/utils";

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

function Svg({
  viewBox,
  className,
  children,
}: {
  viewBox: string;
  className?: string;
  children: ReactNode;
}) {
  return (
    <svg viewBox={viewBox} className={cn("h-auto w-full", className)} aria-hidden="true">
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

const proxyIn = "M196 110 L380 110";
const proxyOut = "M560 110 L744 70";
const proxyBlocked = "M560 110 L690 150";
const stackedProxyIn = "M160 72 L160 136";
const stackedProxyOut = "M160 232 L78 304";

export function SecretProxyFigure() {
  return (
    <>
      <Svg viewBox="24 36 912 152" className="hidden md:block">
        <rect x="36" y="70" width="160" height="80" rx="16" className={panel} />
        <text
          x="116"
          y="106"
          textAnchor="middle"
          className="fill-foreground/80 font-mono text-[12px]"
        >
          agent run
        </text>
        <text x="116" y="124" textAnchor="middle" className={label}>
          no keys inside
        </text>

        <path d={proxyIn} className={line} />
        <Dot path={proxyIn} />
        <Dot path={proxyIn} delay={1.6} />

        <rect
          x="380"
          y="56"
          width="180"
          height="108"
          rx="18"
          className="fill-card stroke-foreground/45"
        />
        <circle cx="452" cy="96" r="9" className={strong} />
        <path
          d="M461 96 L490 96 M482 96 L482 104 M474 96 L474 102"
          className={strong}
          strokeLinecap="round"
        />
        <text
          x="470"
          y="132"
          textAnchor="middle"
          className="fill-foreground/80 font-mono text-[12px]"
        >
          daemon
        </text>
        <text x="470" y="148" textAnchor="middle" className={label}>
          adds the credential
        </text>

        <path d={proxyOut} className={line} />
        <Dot path={proxyOut} delay={0.8} />
        <rect x="744" y="44" width="180" height="52" rx="14" className={panel} />
        <text
          x="834"
          y="74"
          textAnchor="middle"
          className="fill-foreground/80 font-mono text-[12px]"
        >
          api.github.com
        </text>

        <path d={proxyBlocked} className={line} strokeDasharray="3 4" />
        <path d="M684 144 L696 156 M696 144 L684 156" className={strong} strokeLinecap="round" />
        <rect
          x="744"
          y="124"
          width="180"
          height="52"
          rx="14"
          className="fill-none stroke-foreground/20"
          strokeDasharray="3 4"
        />
        <text
          x="834"
          y="148"
          textAnchor="middle"
          className="fill-foreground/40 font-mono text-[12px]"
        >
          paste.example.com
        </text>
        <text
          x="834"
          y="164"
          textAnchor="middle"
          className="fill-foreground/40 font-mono text-[9px]"
        >
          not pinned
        </text>
      </Svg>
      <Svg viewBox="0 0 320 364" className="mx-auto max-w-sm md:hidden">
        <rect x="80" y="8" width="160" height="64" rx="16" className={panel} />
        <text
          x="160"
          y="36"
          textAnchor="middle"
          className="fill-foreground/80 font-mono text-[12px]"
        >
          agent run
        </text>
        <text x="160" y="54" textAnchor="middle" className={label}>
          no keys inside
        </text>

        <path d={stackedProxyIn} className={line} />
        <Dot path={stackedProxyIn} />

        <rect
          x="70"
          y="136"
          width="180"
          height="96"
          rx="18"
          className="fill-card stroke-foreground/45"
        />
        <circle cx="142" cy="168" r="9" className={strong} />
        <path
          d="M151 168 L180 168 M172 168 L172 176 M164 168 L164 174"
          className={strong}
          strokeLinecap="round"
        />
        <text
          x="160"
          y="200"
          textAnchor="middle"
          className="fill-foreground/80 font-mono text-[12px]"
        >
          daemon
        </text>
        <text x="160" y="216" textAnchor="middle" className={label}>
          adds the credential
        </text>

        <path d={stackedProxyOut} className={line} />
        <Dot path={stackedProxyOut} delay={0.8} />
        <rect x="4" y="304" width="148" height="52" rx="14" className={panel} />
        <text
          x="78"
          y="334"
          textAnchor="middle"
          className="fill-foreground/80 font-mono text-[12px]"
        >
          api.github.com
        </text>

        <path d="M160 232 L230 280" className={line} strokeDasharray="3 4" />
        <path d="M230 280 L242 292 M242 280 L230 292" className={strong} strokeLinecap="round" />
        <rect
          x="168"
          y="304"
          width="148"
          height="52"
          rx="14"
          className="fill-none stroke-foreground/20"
          strokeDasharray="3 4"
        />
        <text
          x="242"
          y="328"
          textAnchor="middle"
          className="fill-foreground/40 font-mono text-[12px]"
        >
          paste.example.com
        </text>
        <text
          x="242"
          y="344"
          textAnchor="middle"
          className="fill-foreground/40 font-mono text-[9px]"
        >
          not pinned
        </text>
      </Svg>
    </>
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

const tailnet = "M220 120 L420 120";
const stackedTailnet = "M160 80 L160 150";
const vmServices = ["daemon", "agent runs", "chromium"];

export function VmFigure() {
  return (
    <>
      <Svg viewBox="28 20 704 200" className="hidden md:block">
        <rect x="40" y="76" width="180" height="88" rx="16" className={panel} />
        <text
          x="130"
          y="116"
          textAnchor="middle"
          className="fill-foreground/80 font-mono text-[12px]"
        >
          your laptop
        </text>
        <text x="130" y="134" textAnchor="middle" className={label}>
          browser · tetherbox cli
        </text>

        <path d={tailnet} className={line} strokeDasharray="3 4" />
        <Dot path={tailnet} />
        <Dot path="M420 120 L220 120" delay={1.6} />
        <text x="320" y="106" textAnchor="middle" className={label}>
          tailnet · https
        </text>

        <rect
          x="420"
          y="28"
          width="300"
          height="184"
          rx="20"
          className="fill-card stroke-foreground/45"
        />
        <text x="444" y="56" className="fill-foreground/80 font-mono text-[12px]">
          your vm
        </text>
        {vmServices.map((name, index) => (
          <g key={name}>
            <rect x="444" y={72 + index * 42} width="252" height="32" rx="10" className={panel} />
            <circle cx="462" cy={88 + index * 42} r="3" className="fill-foreground/60" />
            <text x="474" y={91 + index * 42} className={label}>
              {name}
            </text>
          </g>
        ))}
      </Svg>
      <Svg viewBox="0 0 320 358" className="mx-auto max-w-sm md:hidden">
        <rect x="50" y="8" width="220" height="72" rx="16" className={panel} />
        <text
          x="160"
          y="40"
          textAnchor="middle"
          className="fill-foreground/80 font-mono text-[12px]"
        >
          your laptop
        </text>
        <text x="160" y="58" textAnchor="middle" className={label}>
          browser · tetherbox cli
        </text>

        <path d={stackedTailnet} className={line} strokeDasharray="3 4" />
        <Dot path={stackedTailnet} />
        <text x="172" y="119" className={label}>
          tailnet · https
        </text>

        <rect
          x="10"
          y="150"
          width="300"
          height="200"
          rx="20"
          className="fill-card stroke-foreground/45"
        />
        <text x="32" y="178" className="fill-foreground/80 font-mono text-[12px]">
          your vm
        </text>
        {vmServices.map((name, index) => (
          <g key={name}>
            <rect x="32" y={194 + index * 44} width="256" height="34" rx="10" className={panel} />
            <circle cx="50" cy={211 + index * 44} r="3" className="fill-foreground/60" />
            <text x="62" y={215 + index * 44} className={label}>
              {name}
            </text>
          </g>
        ))}
      </Svg>
    </>
  );
}
