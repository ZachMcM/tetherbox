import type { ComponentProps } from "react";
import { Badge } from "@tetherbox/ui/components/badge";
import { Container, Eyebrow } from "../section";
import { Buddy } from "../ui";

type Look = Pick<ComponentProps<typeof Buddy>, "shape" | "color" | "gaze">;

interface Run {
  time: string;
  trigger: string;
  profile: string;
  look: Look;
  result: string;
}

const runs: Run[] = [
  {
    time: "07:00",
    trigger: "Cron",
    profile: "Personal",
    look: { shape: "circle", color: "sky", gaze: "up-right" },
    result: "Three meetings, rent due Friday, and rain after 4. I moved your run to 6:30.",
  },
  {
    time: "10:12",
    trigger: "Webhook",
    profile: "Work",
    look: { shape: "triangle", color: "coral", gaze: "right" },
    result:
      "You were asked to review #482. It's a small diff. Summary and two questions are below.",
  },
  {
    time: "13:30",
    trigger: "Reminder",
    profile: "Personal",
    look: { shape: "circle", color: "sky", gaze: "up" },
    result: "Call the landlord about the heater. Their office closes at 2.",
  },
  {
    time: "16:45",
    trigger: "Poll job",
    profile: "Side projects",
    look: { shape: "squircle", color: "lime", gaze: "up" },
    result: "Claude Code finished the retry fix. PR #31 is up and CI passed.",
  },
];

export function Triggers() {
  return (
    <section className="border-b border-border py-24 sm:py-32">
      <Container className="grid gap-14 md:grid-cols-[1fr_1.25fr] md:gap-16">
        <div className="md:sticky md:top-28 md:self-start">
          <Eyebrow className="mb-5">Always on</Eyebrow>
          <h2 className="text-[2rem] leading-[1.08] font-medium tracking-[-0.03em] text-balance sm:text-[2.6rem]">
            It keeps working after you close the tab.
          </h2>
          <p className="mt-6 text-[17px] leading-relaxed text-muted-foreground">
            Cron jobs, webhooks, reminders, and poll jobs each start a turn on their own. Ask in
            plain words and the agent writes the job for you. What it finds waits in a conversation.
          </p>
          <p className="mt-4 text-sm text-muted-foreground">
            Webhooks are reachable from the internet only if you install with{" "}
            <code className="font-mono whitespace-nowrap text-foreground">--funnel</code>.
          </p>
        </div>
        <ol className="relative grid gap-3 before:absolute before:top-6 before:bottom-6 before:left-[27px] before:w-px before:bg-border">
          {runs.map((run) => (
            <li key={run.time} className="relative flex gap-4">
              <span className="z-10 grid size-14 shrink-0 place-items-center rounded-xl bg-muted ring-1 ring-foreground/10">
                <Buddy {...run.look} size={40} />
              </span>
              <div className="flex-1 rounded-xl bg-card p-4 ring-1 ring-foreground/10">
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
                  <span className="font-mono text-xs text-foreground">{run.time}</span>
                  <Badge variant="outline" className="font-mono text-[10px] font-normal">
                    {run.trigger}
                  </Badge>
                  <span className="text-xs text-muted-foreground">{run.profile}</span>
                </div>
                <p className="mt-2 text-[15px] leading-relaxed">{run.result}</p>
              </div>
            </li>
          ))}
        </ol>
      </Container>
    </section>
  );
}
