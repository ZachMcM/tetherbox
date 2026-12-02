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

interface Profile {
  name: string;
  look: Look;
  description: string;
  integrations: string[];
  jobs: string;
}

const profiles: Profile[] = [
  {
    name: "Personal",
    look: { shape: "circle", color: "sky", gaze: "up-right" },
    description: "Trips, bills, and the apartment. My calendar is the source of truth.",
    integrations: ["Gmail", "Google Calendar", "Notion"],
    jobs: "1 cron job · 3 reminders",
  },
  {
    name: "Work",
    look: { shape: "triangle", color: "coral", gaze: "right" },
    description: "Platform team at Acme. Keep my week planned and my inbox short.",
    integrations: ["Slack", "Linear", "Google Calendar"],
    jobs: "2 cron jobs · 1 webhook",
  },
  {
    name: "Side projects",
    look: { shape: "squircle", color: "lime", gaze: "up" },
    description: "Hand coding tasks to Claude Code or Cursor, and tell me when the PR is up.",
    integrations: ["GitHub", "Cursor"],
    jobs: "2 poll jobs",
  },
];

function iconFor(name: string) {
  return integrationIcons.find((icon) => icon.name === name);
}

function ProfileCard({ profile }: { profile: Profile }) {
  return (
    <Card className="gap-5 py-6">
      <CardHeader className="flex items-center gap-4 px-6">
        <span className="grid size-[72px] place-items-center rounded-xl bg-muted">
          <Buddy {...profile.look} size={60} />
        </span>
        <div className="grid gap-1">
          <CardTitle>{profile.name}</CardTitle>
          <CardDescription className="font-mono text-xs">{profile.jobs}</CardDescription>
        </div>
      </CardHeader>
      <CardContent className="flex flex-1 flex-col gap-6 px-6">
        <p className="leading-relaxed text-muted-foreground">{profile.description}</p>
        <div className="mt-auto flex items-center gap-2">
          {profile.integrations.map((name) => {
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

export function Profiles() {
  return (
    <section className="border-b border-border py-24 sm:py-32">
      <Container>
        <SectionHeading eyebrow="Profiles" title="Personal, work, and side projects stay apart.">
          A profile is a folder of plain files: a standing description, memory, jobs, and the
          integrations it may load. Pick one per conversation. Its buddy sits next to every
          conversation, so you always know which one you&apos;re talking to.
        </SectionHeading>
        <div className="mt-16 grid gap-4 md:grid-cols-3">
          {profiles.map((profile) => (
            <ProfileCard key={profile.name} profile={profile} />
          ))}
        </div>
      </Container>
    </section>
  );
}
