import { Container, SectionHeading } from "../section";

interface Run {
  time: string;
  trigger: string;
  profile: string;
  result: string;
}

const runs: Run[] = [
  {
    time: "07:00",
    trigger: "Cron",
    profile: "Personal",
    result: "Three meetings, rent due Friday, and rain after 4. I moved your run to 6:30.",
  },
  {
    time: "10:12",
    trigger: "Webhook",
    profile: "Work",
    result:
      "You were asked to review #482. It's a small diff. Summary and two questions are below.",
  },
  {
    time: "13:30",
    trigger: "Reminder",
    profile: "Personal",
    result: "Call the landlord about the heater. Their office closes at 2.",
  },
  {
    time: "16:45",
    trigger: "Poll job",
    profile: "Side projects",
    result: "Claude Code finished the retry fix. PR #31 is up and CI passed.",
  },
];

export function Triggers() {
  return (
    <section className="border-b border-border py-24 sm:py-32">
      <Container>
        <SectionHeading eyebrow="Always on" title="It keeps working after you close the tab.">
          Cron jobs, webhooks, reminders, and poll jobs each start a turn on their own. Ask in plain
          words and the agent writes the job for you. What it finds waits in a conversation.
        </SectionHeading>
        <ol className="mt-16 grid md:grid-cols-4">
          {runs.map((run) => (
            <li
              key={run.time}
              className="relative border-l border-border pb-10 pl-7 last:pb-0 md:border-t md:border-l-0 md:pt-8 md:pr-8 md:pb-0 md:pl-0"
            >
              <span className="absolute top-1.5 -left-[5px] size-[9px] rounded-full bg-foreground ring-4 ring-background md:-top-[5px] md:left-0" />
              <p className="font-mono text-2xl tracking-[-0.02em]">{run.time}</p>
              <p className="mt-2 font-mono text-[11px] tracking-[0.14em] text-muted-foreground uppercase">
                {run.trigger} · {run.profile}
              </p>
              <p className="mt-4 text-[15px] leading-relaxed text-muted-foreground">{run.result}</p>
            </li>
          ))}
        </ol>
        <p className="mt-14 text-sm text-muted-foreground">
          Webhooks are reachable from the internet only if you install with{" "}
          <code className="font-mono whitespace-nowrap text-foreground">--funnel</code>.
        </p>
      </Container>
    </section>
  );
}
