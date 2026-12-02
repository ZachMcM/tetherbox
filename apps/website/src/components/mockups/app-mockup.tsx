import type { ComponentProps, ReactNode } from "react";
import {
  ArrowUpIcon,
  BlocksIcon,
  BrainIcon,
  CheckCircle2Icon,
  ChevronDownIcon,
  ChevronRightIcon,
  Code2Icon,
  ListFilterIcon,
  MicIcon,
  PanelLeftIcon,
  PlusIcon,
  SearchIcon,
  SettingsIcon,
} from "lucide-react";
import { cn } from "@tetherbox/ui/lib/utils";
import { AnthropicIcon } from "../brand-icon";
import { Buddy } from "../buddy";
import { Code } from "../code";
import { Wordmark } from "../wordmark";

type Look = Pick<ComponentProps<typeof Buddy>, "shape" | "color" | "gaze">;

const work: Look = { shape: "triangle", color: "coral", gaze: "up-right" };
const home: Look = { shape: "circle", color: "sky", gaze: "ahead" };
const oncall: Look = { shape: "squircle", color: "amber", gaze: "left" };

const sessions: { title: string; time: string; look: Look; active?: boolean; source?: string }[] = [
  { title: "Triage new Sentry issues", time: "2m", look: work, active: true },
  { title: "Daily digest", time: "9:00", look: work, source: "cron" },
  { title: "PR #412 opened by Dana", time: "8:41", look: oncall, source: "webhook" },
  { title: "Plan the Lisbon trip", time: "1h", look: home },
  { title: "Why is staging slow?", time: "Tue", look: oncall },
  { title: "Renew the domain before Friday", time: "Mon", look: home, source: "reminder" },
];

const script = `const issues = await sentry.listIssues({ project: "web", since: "09:00" });
const real = issues.filter((issue) => issue.events > 20);

for (const issue of real) {
  await linear.createIssue({ team: "PAY", title: issue.title, link: issue.permalink });
}

return real.map((issue) => issue.title);`;

function Sidebar() {
  return (
    <aside className="hidden w-[232px] shrink-0 flex-col border-r border-border bg-[oklch(0.16_0_0)] p-3 md:flex">
      <div className="flex items-center justify-between px-1.5 pt-0.5 pb-3 text-[13px]">
        <Wordmark />
        <span className="flex gap-2 text-muted-foreground">
          <SearchIcon className="size-3.5" />
          <ListFilterIcon className="size-3.5" />
        </span>
      </div>
      <div className="flex h-8 items-center gap-2 rounded-md bg-foreground/90 px-2.5 text-[12px] font-medium text-background">
        <PlusIcon className="size-3.5" />
        New conversation
      </div>
      <p className="mt-5 mb-1.5 px-1.5 text-[11px] text-muted-foreground">Today</p>
      <ul className="space-y-0.5">
        {sessions.map((session) => (
          <li
            key={session.title}
            className={cn(
              "flex items-center gap-2 rounded-md px-1.5 py-1 text-[12px]",
              session.active === true
                ? "bg-foreground/[0.07] text-foreground"
                : "text-foreground/70",
            )}
          >
            <Buddy {...session.look} size={24} />
            <span className="min-w-0 flex-1 truncate">{session.title}</span>
            {session.source !== undefined && (
              <span className="rounded border border-border px-1 font-mono text-[9px] text-muted-foreground">
                {session.source}
              </span>
            )}
            <span className="text-[10px] text-muted-foreground">{session.time}</span>
          </li>
        ))}
      </ul>
      <div className="mt-auto space-y-1 px-1.5 text-[12px] text-foreground/70">
        <p className="flex items-center gap-2 py-1">
          <BlocksIcon className="size-3.5" /> Integrations
        </p>
        <p className="flex items-center gap-2 py-1">
          <SettingsIcon className="size-3.5" /> Settings
        </p>
      </div>
    </aside>
  );
}

function TraceLine({
  icon,
  title,
  detail,
  open = false,
}: {
  icon: ReactNode;
  title: string;
  detail?: string;
  open?: boolean;
}) {
  return (
    <div className="flex min-w-0 items-center gap-2 text-[12px] whitespace-nowrap text-muted-foreground">
      {icon}
      <span className="text-foreground/80">{title}</span>
      {detail !== undefined && <span className="min-w-0 truncate">{detail}</span>}
      <CheckCircle2Icon className="size-3 text-muted-foreground/60" />
      {open ? <ChevronDownIcon className="size-3" /> : <ChevronRightIcon className="size-3" />}
    </div>
  );
}

function Transcript() {
  return (
    <div className="flex min-w-0 flex-1 flex-col bg-[oklch(0.135_0_0)]">
      <div className="flex h-11 items-center gap-3 border-b border-border px-4 text-[12px] text-muted-foreground">
        <PanelLeftIcon className="size-3.5" />
        <span className="h-3.5 w-px bg-border" />
        <span className="text-foreground/80">Triage new Sentry issues</span>
      </div>
      <div className="mx-auto flex w-full max-w-[640px] flex-1 flex-col gap-4 px-4 pt-6 pb-4 sm:px-6">
        <div className="ml-auto max-w-[85%] rounded-2xl bg-foreground/[0.07] px-3.5 py-2.5 text-[13px] leading-relaxed">
          Anything new in Sentry since this morning? File Linear issues for the real ones.
        </div>
        <TraceLine icon={<BrainIcon className="size-3.5" />} title="Thought process" />
        <div className="space-y-2">
          <TraceLine
            icon={<Code2Icon className="size-3.5" />}
            title="Ran code"
            detail="sentry.listIssues, linear.createIssue ×2"
            open
          />
          <div className="overflow-hidden rounded-lg border border-border bg-background/60">
            <Code code={script} className="px-3 py-2.5 text-[11px]" />
          </div>
        </div>
        <div className="space-y-2 text-[13px] leading-relaxed text-foreground/85">
          <p>Three new issues since 9:00. Two are real, so I filed them:</p>
          <ul className="space-y-1 pl-4 [&>li]:list-disc [&>li]:marker:text-muted-foreground">
            <li>
              <span className="font-mono text-[12px] text-foreground">PAY-218</span> TypeError in
              CheckoutSummary, 184 events
            </li>
            <li>
              <span className="font-mono text-[12px] text-foreground">PAY-219</span> Stripe webhook
              timeout, 41 events
            </li>
          </ul>
          <p className="text-muted-foreground">
            The third is the known Safari font warning. I left it alone.
          </p>
        </div>
        <div className="mt-auto rounded-2xl border border-border bg-[oklch(0.18_0_0)] p-3">
          <p className="px-1 text-[13px] text-muted-foreground">Reply to Work…</p>
          <div className="mt-4 flex items-center gap-2 text-[12px]">
            <PlusIcon className="size-4 text-muted-foreground" />
            <span className="flex items-center gap-1.5 rounded-md px-1.5 py-0.5 text-foreground/85">
              <Buddy {...work} size={24} animated={false} />
              Work
              <ChevronDownIcon className="size-3 text-muted-foreground" />
            </span>
            <span className="ml-auto hidden items-center gap-1.5 text-foreground/85 sm:flex">
              <AnthropicIcon className="size-3.5" />
              Claude Opus 5.5
              <span className="text-muted-foreground">High</span>
              <ChevronDownIcon className="size-3 text-muted-foreground" />
            </span>
            <MicIcon className="ml-auto size-4 text-muted-foreground sm:ml-1" />
            <span className="grid size-7 place-items-center rounded-full bg-foreground/80 text-background">
              <ArrowUpIcon className="size-3.5" />
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}

export function AppMockup() {
  return (
    <div className="overflow-hidden rounded-xl border border-border bg-card shadow-[0_40px_120px_-40px_rgb(0_0_0/0.9)] ring-1 ring-black/40">
      <div className="flex h-[600px]">
        <Sidebar />
        <Transcript />
      </div>
    </div>
  );
}
