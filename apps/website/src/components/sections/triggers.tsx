import {
  AlarmClockIcon,
  CalendarClockIcon,
  RadarIcon,
  WebhookIcon,
  type LucideIcon,
} from "lucide-react";
import { Code } from "../code";
import { Container, SectionHeading, Window } from "../section";

type TriggerKind = "cron" | "webhook" | "reminder" | "poll";

const kinds: Record<TriggerKind, { icon: LucideIcon; color: string; label: string; body: string }> =
  {
    cron: {
      icon: CalendarClockIcon,
      color: "var(--buddy-lime)",
      label: "Cron",
      body: "A JSON file in cron/ with a schedule and a prompt. Each run starts a fresh session or appends to one.",
    },
    webhook: {
      icon: WebhookIcon,
      color: "var(--buddy-sky)",
      label: "Webhooks",
      body: "Endpoints at /hooks/<profile>/<name> that check an HMAC signature. The internet reaches them only if you install with --funnel.",
    },
    reminder: {
      icon: AlarmClockIcon,
      color: "var(--buddy-rose)",
      label: "Reminders",
      body: "Ask for a nudge in plain words. The agent schedules a one-off turn for that time.",
    },
    poll: {
      icon: RadarIcon,
      color: "var(--buddy-amber)",
      label: "Poll jobs",
      body: "Watch a CI run or a coding agent session, and pick the conversation back up when it finishes.",
    },
  };

const dayStart = 6 * 60;
const dayLength = 12 * 60;

const runs: { name: string; kind: TriggerKind; start: number; end: number; note: string }[] = [
  {
    name: "github / pull_request",
    kind: "webhook",
    start: 8 * 60 + 41,
    end: 8 * 60 + 52,
    note: "PR #412 summarized",
  },
  { name: "daily-digest", kind: "cron", start: 9 * 60, end: 9 * 60 + 14, note: "4 tool calls" },
  {
    name: "ci run 4821",
    kind: "poll",
    start: 10 * 60 + 5,
    end: 11 * 60 + 40,
    note: "green, told you in PR #412",
  },
  {
    name: "sentry / issue",
    kind: "webhook",
    start: 12 * 60 + 20,
    end: 12 * 60 + 31,
    note: "filed PAY-219",
  },
  { name: "renew the domain", kind: "reminder", start: 14 * 60, end: 14 * 60 + 6, note: "sent" },
  {
    name: "codex task 7f2a",
    kind: "poll",
    start: 14 * 60 + 30,
    end: 16 * 60 + 50,
    note: "waiting",
  },
  {
    name: "standup-notes",
    kind: "cron",
    start: 16 * 60 + 30,
    end: 16 * 60 + 44,
    note: "draft saved",
  },
];

const hours = [6, 8, 10, 12, 14, 16, 18];

const cronFile = `{
  "schedule": "0 9 * * 1-5",
  "timezone": "America/New_York",
  "prompt": "Summarize yesterday's merged PRs and flag anything that needs my attention."
}`;

function percent(minute: number) {
  return `${((minute - dayStart) / dayLength) * 100}%`;
}

function Timeline() {
  return (
    <Window title="work · today" bodyClassName="px-4 pt-3 pb-5 sm:px-5">
      <div className="ml-[150px] flex justify-between pb-2 font-mono text-[10px] text-muted-foreground/70 max-sm:[&>span:nth-child(even)]:hidden sm:ml-[190px]">
        {hours.map((hour) => (
          <span key={hour}>{String(hour).padStart(2, "0")}:00</span>
        ))}
      </div>
      <ul className="space-y-1.5">
        {runs.map((run) => {
          const kind = kinds[run.kind];

          return (
            <li key={run.name} className="flex items-center gap-3 text-[12px]">
              <span className="flex w-[138px] shrink-0 items-center gap-2 truncate font-mono text-foreground/75 sm:w-[178px]">
                <kind.icon className="size-3.5 shrink-0" style={{ color: kind.color }} />
                <span className="truncate">{run.name}</span>
              </span>
              <span className="relative h-7 flex-1 rounded-md bg-foreground/[0.03]">
                {hours.slice(1, -1).map((hour) => (
                  <span
                    key={hour}
                    className="absolute inset-y-0 w-px bg-foreground/[0.05]"
                    style={{ left: percent(hour * 60) }}
                  />
                ))}
                <span
                  className="absolute inset-y-1 min-w-2 rounded"
                  style={{
                    left: percent(run.start),
                    width: `${((run.end - run.start) / dayLength) * 100}%`,
                    background: `color-mix(in oklch, ${kind.color} 35%, transparent)`,
                    boxShadow: `inset 0 0 0 1px color-mix(in oklch, ${kind.color} 60%, transparent)`,
                  }}
                />
                <span
                  className="absolute top-1/2 hidden -translate-y-1/2 pl-2 text-[11px] whitespace-nowrap text-muted-foreground lg:block"
                  style={{ left: percent(run.end) }}
                >
                  {run.note}
                </span>
              </span>
            </li>
          );
        })}
      </ul>
    </Window>
  );
}

export function Triggers() {
  return (
    <section className="border-b border-border py-24 sm:py-32">
      <Container>
        <SectionHeading eyebrow="Triggers" title="It keeps working after you close the tab.">
          Jobs are plain JSON files in the profile, and the agent can write them for you. The daemon
          validates them when the turn ends, then schedules the job or starts accepting the webhook.
        </SectionHeading>
        <div className="mt-16 grid gap-4 lg:grid-cols-[1fr_340px]">
          <Timeline />
          <Window title="cron/daily-digest.json" bodyClassName="p-4">
            <Code code={cronFile} className="text-[11.5px] whitespace-pre-wrap" />
            <p className="mt-4 border-t border-border pt-4 text-[13px] leading-relaxed text-muted-foreground">
              Weekdays at 9:00 a new turn starts in the Work profile with this prompt.
            </p>
          </Window>
        </div>
        <div className="mt-12 grid gap-10 sm:grid-cols-2 lg:grid-cols-4">
          {Object.entries(kinds).map(([key, kind]) => (
            <div key={key}>
              <kind.icon className="size-4" style={{ color: kind.color }} />
              <h3 className="mt-4 text-[15px] font-medium">{kind.label}</h3>
              <p className="mt-2 text-[14px] leading-relaxed text-muted-foreground">{kind.body}</p>
            </div>
          ))}
        </div>
      </Container>
    </section>
  );
}
