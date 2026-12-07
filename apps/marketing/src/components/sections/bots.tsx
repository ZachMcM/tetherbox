import type { ComponentProps } from "react";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@tetherbox/ui/components/card";
import { BrandIcon } from "../brand-icon";
import { Container, SectionHeading } from "../section";
import { Buddy } from "../ui";
import { integrationIcons } from "@/lib/brand-icons";

type Look = Pick<ComponentProps<typeof Buddy>, "shape" | "color" | "gaze">;

interface Bot {
  name: string;
  look: Look;
  description: string;
  integrations: string[];
  jobs: string;
}

const bots: Bot[] = [
  {
    name: "Work",
    look: { shape: "triangle", color: "coral", gaze: "right" },
    description:
      "Platform team at Acme. Watch CI on main, keep my review queue short, and flag new Sentry issues.",
    integrations: ["GitHub", "Linear", "Sentry"],
    jobs: "2 cron jobs · 1 webhook",
  },
  {
    name: "Side projects",
    look: { shape: "squircle", color: "lime", gaze: "up" },
    description: "Hand coding tasks to Cursor or OpenCode, and tell me when the PR is up.",
    integrations: ["GitHub", "Cursor"],
    jobs: "2 poll jobs",
  },
  {
    name: "Personal",
    look: { shape: "circle", color: "sky", gaze: "up-right" },
    description: "Inbox and calendar. Flag anything that needs an answer from me today.",
    integrations: ["Gmail", "Google Calendar"],
    jobs: "1 cron job · 3 reminders",
  },
];

function iconFor(name: string) {
  return integrationIcons.find((icon) => icon.name === name);
}

function BotCard({ bot }: { bot: Bot }) {
  return (
    <Card className="gap-5 py-6">
      <CardHeader className="flex items-center gap-4 px-6">
        <span className="grid size-[72px] place-items-center rounded-xl bg-muted">
          <Buddy {...bot.look} size={60} />
        </span>
        <div className="grid gap-1">
          <CardTitle>{bot.name}</CardTitle>
          <CardDescription className="font-mono text-xs">{bot.jobs}</CardDescription>
        </div>
      </CardHeader>
      <CardContent className="flex flex-1 flex-col gap-6 px-6">
        <p className="leading-relaxed text-muted-foreground">{bot.description}</p>
        <div className="mt-auto flex items-center gap-2">
          {bot.integrations.map((name) => {
            const icon = iconFor(name);

            return icon === undefined ? null : (
              <span
                key={name}
                title={name}
                className="grid size-7 place-items-center rounded-md ring-1 ring-foreground/10"
              >
                <BrandIcon icon={icon} className="size-3.5" />
              </span>
            );
          })}
        </div>
      </CardContent>
    </Card>
  );
}

export function Bots() {
  return (
    <section className="border-b border-border py-24 sm:py-32">
      <Container>
        <SectionHeading
          eyebrow="Bots"
          title="Separate contexts for work, side projects, and personal."
        >
          Each bot pairs its own memory and jobs with the integrations you enable for it. Pick one
          per conversation. Its buddy sits next to every conversation, so you always know which one
          you&apos;re talking to. Bots keep contexts apart in normal use. They aren&apos;t a
          security boundary, since every turn runs as the same OS user.
        </SectionHeading>
        <div className="mt-16 grid gap-4 md:grid-cols-3">
          {bots.map((bot) => (
            <BotCard key={bot.name} bot={bot} />
          ))}
        </div>
      </Container>
    </section>
  );
}
