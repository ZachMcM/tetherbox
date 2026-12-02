import type { ComponentProps } from "react";
import { FileTextIcon, FolderIcon } from "lucide-react";
import { cn } from "@tetherbox/ui/lib/utils";
import { BrandIcon } from "../brand-icon";
import { Buddy } from "../buddy";
import { Container, SectionHeading, Window } from "../section";
import { integrationIcons } from "@/lib/brand-icons";

type Look = Pick<ComponentProps<typeof Buddy>, "shape" | "color" | "gaze">;

interface Profile {
  name: string;
  look: Look;
  description: string;
  integrations: string[];
  jobs: string;
}

const profiles: Profile[] = [
  {
    name: "Work",
    look: { shape: "triangle", color: "coral", gaze: "up-right" },
    description: "Payments team at Acme. Issues live in Linear. Keep answers short.",
    integrations: ["GitHub", "Linear", "Sentry", "Slack"],
    jobs: "2 cron jobs · 1 webhook",
  },
  {
    name: "Home",
    look: { shape: "circle", color: "sky", gaze: "ahead" },
    description: "Trips, bills, and the house. Calendar is the source of truth.",
    integrations: ["Gmail", "Google Calendar", "Notion"],
    jobs: "1 cron job · 3 reminders",
  },
  {
    name: "On-call",
    look: { shape: "squircle", color: "amber", gaze: "left" },
    description: "Page triage for the web stack. Link the runbook in every reply.",
    integrations: ["Sentry", "GitHub", "Jira"],
    jobs: "1 webhook · 2 poll jobs",
  },
];

const tree: { depth: number; name: string; folder?: boolean; active?: boolean }[] = [
  { depth: 0, name: "work", folder: true },
  { depth: 1, name: "MEMORY.md", active: true },
  { depth: 1, name: "memory", folder: true },
  { depth: 2, name: "team.md" },
  { depth: 2, name: "release-process.md" },
  { depth: 1, name: "cron", folder: true },
  { depth: 2, name: "daily-digest.json" },
  { depth: 1, name: "webhooks", folder: true },
  { depth: 2, name: "github.json" },
  { depth: 1, name: "artifacts", folder: true },
  { depth: 2, name: "latency-report.html" },
];

const memory = `# Work

- I'm Dana, on the payments team at Acme. Prefer short answers.
- File bugs in Linear under team PAY. Link the Sentry issue.
- Release train leaves Thursdays at 14:00 ET.

## Files
- memory/team.md: who owns what on payments
- memory/release-process.md: steps for cutting a release`;

function iconFor(name: string) {
  return integrationIcons.find((icon) => icon.name === name);
}

function ProfileCard({ profile }: { profile: Profile }) {
  return (
    <article className="group flex flex-col rounded-xl border border-border bg-card/40 p-6 transition-colors hover:border-foreground/15 hover:bg-card/70">
      <div className="flex items-center gap-4">
        <span className="grid size-[72px] place-items-center rounded-xl bg-foreground/[0.04]">
          <Buddy {...profile.look} size={60} />
        </span>
        <div>
          <h3 className="text-[16px] font-medium">{profile.name}</h3>
          <p className="font-mono text-[11px] text-muted-foreground">{profile.jobs}</p>
        </div>
      </div>
      <p className="mt-5 text-[14px] leading-relaxed text-muted-foreground">
        {profile.description}
      </p>
      <div className="mt-auto flex items-center gap-2 pt-6">
        {profile.integrations.map((name) => {
          const icon = iconFor(name);

          return icon === undefined ? null : (
            <span
              key={name}
              title={name}
              className="grid size-7 place-items-center rounded-md border border-border bg-background/60"
            >
              <BrandIcon icon={icon} className="size-3.5" />
            </span>
          );
        })}
      </div>
    </article>
  );
}

export function Profiles() {
  return (
    <section className="border-b border-border py-24 sm:py-32">
      <Container>
        <SectionHeading eyebrow="Profiles" title="Work, home, and on-call stay apart.">
          A profile is a folder of plain files: a standing description, memory, jobs, and the
          integrations it may load. Pick one per session. Its buddy shows up next to every
          conversation, so you always know who you're talking to.
        </SectionHeading>
        <div className="mt-16 grid gap-4 md:grid-cols-3">
          {profiles.map((profile) => (
            <ProfileCard key={profile.name} profile={profile} />
          ))}
        </div>
        <Window
          title="/srv/tetherbox/profiles/work"
          className="mt-4"
          bodyClassName="grid md:grid-cols-[240px_1fr]"
        >
          <ul className="border-b border-border p-3 font-mono text-[12px] md:border-r md:border-b-0">
            {tree.map((entry) => (
              <li
                key={`${entry.depth}-${entry.name}`}
                style={{ paddingLeft: `${entry.depth * 14 + 6}px` }}
                className={cn(
                  "flex items-center gap-2 rounded py-1 pr-2",
                  entry.active === true
                    ? "bg-foreground/[0.06] text-foreground"
                    : "text-muted-foreground",
                )}
              >
                {entry.folder === true ? (
                  <FolderIcon className="size-3.5 shrink-0" />
                ) : (
                  <FileTextIcon className="size-3.5 shrink-0" />
                )}
                {entry.name}
              </li>
            ))}
          </ul>
          <div className="min-w-0 p-5">
            <p className="mb-3 font-mono text-[11px] text-muted-foreground">
              MEMORY.md · loaded into every turn in this profile
            </p>
            <pre className="overflow-x-auto font-mono text-[12px] leading-[1.75] whitespace-pre-wrap text-foreground/80">
              {memory}
            </pre>
          </div>
        </Window>
      </Container>
    </section>
  );
}
