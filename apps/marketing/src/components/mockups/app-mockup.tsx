"use client";

import type { ComponentProps, ReactNode } from "react";
import {
  ActivityIcon,
  BellIcon,
  BlocksIcon,
  BrainIcon,
  CheckCircle2Icon,
  ClockIcon,
  CogIcon,
  Code2Icon,
  ListFilterIcon,
  MicIcon,
  PlusIcon,
  SearchIcon,
  WebhookIcon,
} from "lucide-react";
import { Bubble, BubbleContent } from "@tetherbox/ui/components/bubble";
import { Buddy } from "@tetherbox/ui/components/buddy";
import { Button } from "@tetherbox/ui/components/button";
import {
  CodeBlock,
  CodeBlockContent,
  CodeBlockHeader,
  CodeBlockLine,
  CodeBlockTitle,
} from "@tetherbox/ui/components/code-block";
import { InputGroupButton } from "@tetherbox/ui/components/input-group";
import { Message, MessageContent } from "@tetherbox/ui/components/message";
import {
  PromptInput,
  PromptInputActions,
  PromptInputFooter,
  PromptInputSubmit,
  PromptInputTools,
} from "@tetherbox/ui/components/prompt-input";
import { Separator } from "@tetherbox/ui/components/separator";
import {
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarInset,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarProvider,
  SidebarTrigger,
} from "@tetherbox/ui/components/sidebar";
import {
  Trace,
  TraceIcon,
  TraceLine,
  TraceTitle,
  TraceDescription,
} from "@tetherbox/ui/components/trace";
import { useHighlightedCode } from "@tetherbox/ui/hooks/use-highlighted-code";
import { Wordmark } from "../wordmark";

type BuddyLook = Pick<ComponentProps<typeof Buddy>, "shape" | "color" | "gaze">;

interface Profile {
  name: string;
  buddy: BuddyLook;
}

const personal: Profile = {
  name: "Personal",
  buddy: { shape: "circle", color: "sky", gaze: "up-right" },
};
const work: Profile = { name: "Work", buddy: { shape: "triangle", color: "coral", gaze: "right" } };
const sideProjects: Profile = {
  name: "Side projects",
  buddy: { shape: "squircle", color: "lime", gaze: "up" },
};
const homelab: Profile = {
  name: "Homelab",
  buddy: { shape: "triangle", color: "amber", gaze: "left" },
};

type Trigger = "user" | "cron" | "webhook" | "poll" | "reminder";

interface SessionRow {
  title: string;
  profile: Profile;
  trigger: Trigger;
  active?: true;
}

const days: { label: string; sessions: SessionRow[] }[] = [
  {
    label: "Today",
    sessions: [
      {
        title: "Clear my afternoon for the flight",
        profile: personal,
        trigger: "user",
        active: true,
      },
      { title: "Morning brief", profile: personal, trigger: "cron" },
      { title: "Hand the onboarding fix to T3 Code", profile: sideProjects, trigger: "poll" },
      { title: "Call the landlord about the lease", profile: personal, trigger: "reminder" },
    ],
  },
  {
    label: "Yesterday",
    sessions: [
      { title: "Weekly review", profile: work, trigger: "cron" },
      { title: "Is the NAS backup running?", profile: homelab, trigger: "user" },
      { title: "Gift ideas for Mom", profile: personal, trigger: "user" },
    ],
  },
];

const triggerIcons: Record<Exclude<Trigger, "user">, typeof ClockIcon> = {
  cron: ClockIcon,
  webhook: WebhookIcon,
  poll: ActivityIcon,
  reminder: BellIcon,
};

const script = `const events = await calendar.listEvents({ date: "today", after: "12:00" });

for (const event of events) {
  await calendar.moveEvent({ id: event.id, to: "tomorrow" });
  await gmail.send({ to: event.organizer, subject: \`Moving \${event.title}\` });
}

return events.map((event) => event.title);`;

function StatusMark({ trigger }: { trigger: Trigger }) {
  if (trigger === "user") return null;

  const Icon = triggerIcons[trigger];

  return <Icon className="size-3.5 shrink-0 text-muted-foreground" />;
}

function MockSidebar() {
  return (
    <div
      data-slot="sidebar"
      data-variant="inset"
      data-state="expanded"
      className="peer hidden w-[17rem] shrink-0 flex-col bg-sidebar text-sidebar-foreground md:flex"
    >
      <SidebarHeader className="gap-2 px-3 pt-3">
        <div className="flex h-8 items-center justify-between pl-1.5">
          <Wordmark className="text-base" />
          <div className="flex items-center gap-0.5">
            <Button variant="ghost" size="icon-sm" className="text-sidebar-foreground/75">
              <SearchIcon />
            </Button>
            <Button variant="ghost" size="icon-sm" className="text-sidebar-foreground/75">
              <ListFilterIcon />
            </Button>
          </div>
        </div>
        <Button className="w-full justify-start">
          <PlusIcon data-icon="inline-start" />
          <span>New conversation</span>
        </Button>
      </SidebarHeader>
      <SidebarContent>
        {days.map((day) => (
          <SidebarGroup key={day.label} className="py-1">
            <SidebarGroupLabel>{day.label}</SidebarGroupLabel>
            <SidebarGroupContent>
              <SidebarMenu>
                {day.sessions.map((session) => (
                  <SidebarMenuItem key={session.title}>
                    <SidebarMenuButton
                      size="lg"
                      isActive={session.active === true}
                      className="gap-2.5 pr-10!"
                    >
                      <Buddy {...session.profile.buddy} size={28} />
                      <span className="flex min-w-0 flex-1 flex-col">
                        <span className="truncate">{session.title}</span>
                        <span className="truncate text-xs font-normal text-muted-foreground">
                          {session.profile.name}
                        </span>
                      </span>
                    </SidebarMenuButton>
                    <span className="pointer-events-none absolute top-1/2 right-2 flex size-5 -translate-y-1/2 items-center justify-center">
                      <StatusMark trigger={session.trigger} />
                    </span>
                  </SidebarMenuItem>
                ))}
              </SidebarMenu>
            </SidebarGroupContent>
          </SidebarGroup>
        ))}
      </SidebarContent>
      <SidebarFooter>
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton>
              <BlocksIcon className="size-4" />
              <span>Integrations</span>
            </SidebarMenuButton>
          </SidebarMenuItem>
          <SidebarMenuItem>
            <SidebarMenuButton>
              <CogIcon className="size-4" />
              <span>Settings</span>
            </SidebarMenuButton>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarFooter>
    </div>
  );
}

function ScriptFence() {
  const lines = useHighlightedCode(script, "javascript");

  return (
    <CodeBlock size="sm" className="my-0">
      <CodeBlockHeader>
        <CodeBlockTitle>javascript</CodeBlockTitle>
      </CodeBlockHeader>
      <CodeBlockContent>
        {lines.map((line, index) => (
          <CodeBlockLine key={index}>{line}</CodeBlockLine>
        ))}
      </CodeBlockContent>
    </CodeBlock>
  );
}

function MockTrace({
  icon,
  title,
  description,
  done,
  children,
}: {
  icon: ReactNode;
  title: string;
  description?: string;
  done: boolean;
  children?: ReactNode;
}) {
  return (
    <Trace>
      <TraceLine>
        <TraceIcon>{icon}</TraceIcon>
        <TraceTitle>{title}</TraceTitle>
        {description !== undefined && <TraceDescription>{description}</TraceDescription>}
        {done && (
          <TraceIcon>
            <CheckCircle2Icon className="size-3.5 text-muted-foreground/70" />
          </TraceIcon>
        )}
      </TraceLine>
      {children !== undefined && <div className="mt-2 text-xs">{children}</div>}
    </Trace>
  );
}

function Transcript() {
  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-6 px-4 py-6 sm:px-6">
      <Message align="end">
        <MessageContent className="items-end gap-2">
          <Bubble variant="secondary" align="end">
            <BubbleContent className="text-base leading-relaxed whitespace-pre-wrap">
              My flight to Lisbon moved up to 4:10. Can you clear my afternoon and let people know?
            </BubbleContent>
          </Bubble>
        </MessageContent>
      </Message>
      <Message align="start">
        <MessageContent className="gap-3">
          <MockTrace
            icon={<BrainIcon className="size-3.5" />}
            title="Thought process"
            done={false}
          />
          <MockTrace
            icon={<Code2Icon className="size-3.5" />}
            title="Ran script: calendar.listEvents, calendar.moveEvent, gmail.send"
            description="3.2s"
            done
          >
            <ScriptFence />
          </MockTrace>
          <div className="min-w-0 space-y-2.5 text-base leading-relaxed">
            <p>
              Done. Your 1:1 with Sam, the dentist, and book club are now tomorrow at the same
              times, and each organizer has an email from you. I&apos;ll remind you to leave at
              2:00.
            </p>
          </div>
        </MessageContent>
      </Message>
    </div>
  );
}

function Composer() {
  return (
    <div className="px-4 py-3 sm:px-6">
      <div className="mx-auto w-full max-w-3xl">
        <PromptInput>
          <p className="min-h-12 w-full px-4 pt-3 text-base text-muted-foreground">Reply…</p>
          <PromptInputFooter>
            <PromptInputTools>
              <InputGroupButton variant="ghost" size="icon-sm" aria-label="Attach files">
                <PlusIcon />
              </InputGroupButton>
            </PromptInputTools>
            <PromptInputActions>
              <InputGroupButton variant="ghost" size="icon-sm" aria-label="Dictate">
                <MicIcon />
              </InputGroupButton>
              <PromptInputSubmit disabled />
            </PromptInputActions>
          </PromptInputFooter>
        </PromptInput>
      </div>
    </div>
  );
}

export function AppMockup() {
  return (
    <div
      inert
      className="overflow-hidden rounded-xl bg-sidebar shadow-2xl ring-1 ring-foreground/10"
    >
      <SidebarProvider className="h-[680px] min-h-0">
        <MockSidebar />
        <SidebarInset className="min-h-0 overflow-hidden">
          <header className="flex h-16 shrink-0 items-center gap-2 px-4">
            <SidebarTrigger className="-ml-1" />
            <Separator
              orientation="vertical"
              className="mr-2 data-vertical:h-4 data-vertical:self-center"
            />
            <div className="flex shrink-0 items-center gap-2 text-sm font-medium">
              <Buddy {...personal.buddy} size={20} animated={false} />
              <span>{personal.name}</span>
            </div>
            <span className="truncate text-sm text-muted-foreground">
              Clear my afternoon for the flight
            </span>
          </header>
          <div className="flex min-h-0 flex-1 flex-col justify-end overflow-hidden">
            <Transcript />
          </div>
          <Composer />
        </SidebarInset>
      </SidebarProvider>
    </div>
  );
}
