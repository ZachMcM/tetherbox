import type { ReactNode } from "react";
import { AlwaysOnFigure, BotsFigure, SecretProxyFigure } from "../figures";
import { Container } from "../section";

const pillars: { fig: string; title: string; body: string; figure: ReactNode }[] = [
  {
    fig: "Fig 0.1",
    title: "Keys stay in the daemon",
    body: "Each turn runs in a separate unprivileged process. API keys and OAuth tokens stay in the daemon, which adds one only when a request goes to the host it belongs to.",
    figure: <SecretProxyFigure />,
  },
  {
    fig: "Fig 0.2",
    title: "Bots, not one big context",
    body: "Each bot has its own memory, enabled integrations, and jobs. Each turn loads only that bot's context by default.",
    figure: <BotsFigure />,
  },
  {
    fig: "Fig 0.3",
    title: "On when you're not",
    body: "Cron jobs, webhooks, reminders, and poll jobs start turns on their own. Results land in a conversation you can open later.",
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
            Every turn gets a fresh process, one bot's context, and no access to the keys you store
            in Tetherbox.
          </span>
        </p>
        <div className="mt-20 grid gap-px overflow-hidden rounded-xl bg-border ring-1 ring-foreground/10 md:grid-cols-3">
          {pillars.map((pillar) => (
            <article key={pillar.fig} className="flex flex-col bg-background p-7">
              <p className="font-mono text-[10px] tracking-[0.14em] text-muted-foreground uppercase">
                {pillar.fig}
              </p>
              <div className="my-8 px-2">{pillar.figure}</div>
              <h3 className="text-base font-medium">{pillar.title}</h3>
              <p className="mt-2 text-sm leading-relaxed text-muted-foreground">{pillar.body}</p>
            </article>
          ))}
        </div>
      </Container>
    </section>
  );
}
