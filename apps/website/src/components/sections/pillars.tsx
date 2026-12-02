import type { ReactNode } from "react";
import { AlwaysOnFigure, CodeModeFigure, ProfilesFigure } from "../figures";
import { Container } from "../section";

const pillars: { fig: string; title: string; body: string; figure: ReactNode }[] = [
  {
    fig: "Fig 0.1",
    title: "Code Mode by default",
    body: "The model writes one TypeScript script that calls your tools, instead of a long chain of single tool calls. Fewer round trips, smaller context.",
    figure: <CodeModeFigure />,
  },
  {
    fig: "Fig 0.2",
    title: "Profiles, not one big context",
    body: "Each profile has its own memory, integrations, cron jobs, and webhooks. Work sessions never see your personal notes.",
    figure: <ProfilesFigure />,
  },
  {
    fig: "Fig 0.3",
    title: "On when you're not",
    body: "Cron, webhooks, reminders, and poll jobs start turns on their own. Results land in a session you can open later.",
    figure: <AlwaysOnFigure />,
  },
];

export function Pillars() {
  return (
    <section id="features" className="border-b border-border py-24 sm:py-32">
      <Container>
        <p className="max-w-[30ch] text-[1.9rem] leading-[1.15] font-medium tracking-[-0.03em] text-balance sm:text-[2.6rem]">
          A chat app on the front, a daemon on the back.{" "}
          <span className="text-muted-foreground">
            Tetherbox gives every turn a fresh process, a scoped profile, and no access to your
            keys.
          </span>
        </p>
        <div className="mt-20 grid gap-px overflow-hidden rounded-xl border border-border bg-border md:grid-cols-3">
          {pillars.map((pillar) => (
            <article key={pillar.fig} className="flex flex-col bg-background p-7">
              <p className="font-mono text-[10px] tracking-[0.14em] text-muted-foreground/70 uppercase">
                {pillar.fig}
              </p>
              <div className="my-8 px-2">{pillar.figure}</div>
              <h3 className="text-[15px] font-medium">{pillar.title}</h3>
              <p className="mt-2 text-[14px] leading-relaxed text-muted-foreground">
                {pillar.body}
              </p>
            </article>
          ))}
        </div>
      </Container>
    </section>
  );
}
