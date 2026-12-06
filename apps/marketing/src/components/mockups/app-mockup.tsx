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
  ListFilterIcon,
  MicIcon,
  PlusIcon,
  SearchIcon,
  WebhookIcon,
  WrenchIcon,
} from "lucide-react";
import { Bubble, BubbleContent } from "@tetherbox/ui/components/bubble";
import { Buddy } from "@tetherbox/ui/components/buddy";
import { Button } from "@tetherbox/ui/components/button";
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
  TraceCollapsible,
  TraceCollapsibleTrigger,
  TraceDescription,
  TraceIcon,
  TraceLine,
  TraceTitle,
} from "@tetherbox/ui/components/trace";
import { Wordmark } from "../wordmark";

type BuddyLook = Pick<ComponentProps<typeof Buddy>, "shape" | "color" | "gaze">;

interface Bot {
  name: string;
  buddy: BuddyLook;
}

const personal: Bot = {
  name: "Personal",
  buddy: { shape: "circle", color: "sky", gaze: "up-right" },
};
const work: Bot = { name: "Work", buddy: { shape: "triangle", color: "coral", gaze: "right" } };
const sideProjects: Bot = {
  name: "Side projects",
  buddy: { shape: "squircle", color: "lime", gaze: "up" },
};
const homelab: Bot = {
  name: "Homelab",
  buddy: { shape: "triangle", color: "amber", gaze: "left" },
};

type Trigger = "user" | "cron" | "webhook" | "poll" | "reminder";

interface SessionRow {
  title: string;
  bot: Bot;
  trigger: Trigger;
  active?: true;
}

const days: { label: string; sessions: SessionRow[] }[] = [
  {
    label: "Today",
    sessions: [
      { title: "Fix the checkout 500s", bot: work, trigger: "user", active: true },
      { title: "Morning brief", bot: personal, trigger: "cron" },
      { title: "Hand the onboarding fix to T3 Code", bot: sideProjects, trigger: "poll" },
      { title: "Call the landlord about the lease", bot: personal, trigger: "reminder" },
    ],
  },
  {
    label: "Yesterday",
    sessions: [
      { title: "Weekly review", bot: work, trigger: "cron" },
      { title: "Is the NAS backup running?", bot: homelab, trigger: "user" },
      { title: "Gift ideas for Mom", bot: personal, trigger: "user" },
    ],
  },
];

const triggerIcons: Record<Exclude<Trigger, "user">, typeof ClockIcon> = {
  cron: ClockIcon,
  webhook: WebhookIcon,
  poll: ActivityIcon,
  reminder: BellIcon,
};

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
                      <Buddy {...session.bot.buddy} size={28} />
                      <span className="flex min-w-0 flex-1 flex-col">
                        <span className="truncate">{session.title}</span>
                        <span className="truncate text-xs font-normal text-muted-foreground">
                          {session.bot.name}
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

function MockTrace({
  icon,
  title,
  description,
  done = false,
}: {
  icon: ReactNode;
  title: string;
  description?: string;
  done?: boolean;
}) {
  return (
    <Trace>
      <TraceCollapsible>
        <TraceCollapsibleTrigger>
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
        </TraceCollapsibleTrigger>
      </TraceCollapsible>
    </Trace>
  );
}

function InlineCode({ children }: { children: ReactNode }) {
  return <code className="rounded bg-muted px-1 py-0.5 font-mono text-[0.875em]">{children}</code>;
}

function Transcript() {
  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-6 px-4 py-6 sm:px-6">
      <Message align="end">
        <MessageContent className="items-end gap-2">
          <Bubble variant="secondary" align="end">
            <BubbleContent className="text-base leading-relaxed whitespace-pre-wrap">
              Checkout has been throwing 500s since lunch. Can you find what broke and get T3 Code
              on a fix?
            </BubbleContent>
          </Bubble>
        </MessageContent>
      </Message>
      <Message align="start">
        <MessageContent className="gap-3">
          <MockTrace icon={<BrainIcon className="size-3.5" />} title="Thought process" />
          <MockTrace
            icon={<WrenchIcon className="size-3.5" />}
            title="sentry_get_issue"
            description="0.6s"
            done
          />
          <MockTrace
            icon={<WrenchIcon className="size-3.5" />}
            title="github_list_commits"
            description="0.5s"
            done
          />
          <MockTrace
            icon={<WrenchIcon className="size-3.5" />}
            title="t3code_start_thread"
            description="1.2s"
            done
          />
          <MockTrace
            icon={<WrenchIcon className="size-3.5" />}
            title="register_poll_job"
            description="0.1s"
            done
          />
          <div className="min-w-0 space-y-2.5 text-base leading-relaxed">
            <p>
              It&apos;s #482, merged at 12:40. It made <InlineCode>coupon</InlineCode> required in{" "}
              <InlineCode>applyDiscount</InlineCode>, but guest carts don&apos;t send one. Sentry
              has 214 errors since then, all from guest checkouts.
            </p>
            <p>
              T3 Code is writing the fix on a branch of <InlineCode>acme/web</InlineCode>. I&apos;ll
              message you here when the PR is up.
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
              <Buddy {...work.buddy} size={20} animated={false} />
              <span>{work.name}</span>
            </div>
            <span className="truncate text-sm text-muted-foreground">Fix the checkout 500s</span>
          </header>
          <div className="min-h-0 flex-1 overflow-hidden">
            <Transcript />
          </div>
          <Composer />
        </SidebarInset>
      </SidebarProvider>
    </div>
  );
}
