import { useEffect, useRef, useState, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import {
  channelProviderSchema,
  type ChannelDetail,
  type ChannelProvider,
} from "@tetherbox/core/app";
import { ArrowRightIcon, CheckIcon, GlobeIcon } from "lucide-react";
import { Buddy } from "@tetherbox/ui/components/buddy";
import { Button } from "@tetherbox/ui/components/button";
import { RadioGroup, RadioGroupItem } from "@tetherbox/ui/components/radio-group";
import {
  ResponsiveDialog,
  ResponsiveDialogContent,
  ResponsiveDialogDescription,
  ResponsiveDialogFooter,
  ResponsiveDialogTitle,
} from "@tetherbox/ui/components/responsive-dialog";
import { cn } from "@tetherbox/ui/lib/utils";
import { channelsIntroQueryEnabled, shouldOfferChannelsIntro } from "../lib/channels-intro.ts";
import { usePreferences } from "../lib/preferences.ts";
import { botsQueryOptions, channelsQueryOptions } from "../lib/queries.ts";
import { ChannelGlyph, ChannelIcon, PROVIDER_INFO } from "./channels/channel-display.tsx";
import { ChannelForm } from "./channels/connect-channel-dialog.tsx";

const OPEN_DELAY_MS = 700;
const STEP_COUNT = 3;

type Step =
  | { kind: "choose" }
  | { kind: "connect"; provider: ChannelProvider }
  | { kind: "done"; channel: ChannelDetail };

const STEP_NUMBER: Record<Step["kind"], number> = { choose: 1, connect: 2, done: 3 };

const CARD_COPY: Record<ChannelProvider, string> = {
  telegram: "Text a Telegram bot you make with @BotFather in a minute.",
  sendblue: "iMessage and SMS through a Sendblue line. Free for up to 10 verified contacts.",
};

function StepIndicator({ step }: { step: Step["kind"] }) {
  const current = STEP_NUMBER[step];

  return (
    <div className="flex items-center gap-3">
      <p className="font-mono text-[11px] tracking-wide text-muted-foreground uppercase">
        Channels
        <span aria-hidden="true"> · </span>
        <span className="sr-only">, </span>
        Step {current} of {STEP_COUNT}
      </p>
      <div className="flex items-center gap-1" aria-hidden="true">
        {Array.from({ length: STEP_COUNT }, (_, index) => (
          <span
            key={index}
            className={cn(
              "h-1 rounded-full transition-all duration-300 ease-out motion-reduce:transition-none",
              index + 1 === current ? "w-5 bg-foreground" : "w-2",
              index + 1 < current && "bg-foreground/40",
              index + 1 > current && "bg-foreground/15",
            )}
          />
        ))}
      </div>
    </div>
  );
}

function Bubble({
  from,
  delay,
  children,
}: {
  from: "me" | "bot";
  delay: string;
  children: ReactNode;
}) {
  return (
    <p
      className={cn(
        "max-w-[78%] rounded-2xl px-3 py-1.5 text-[13px] leading-snug shadow-xs motion-safe:animate-in motion-safe:fill-mode-both motion-safe:fade-in-0 motion-safe:slide-in-from-bottom-1 motion-safe:duration-500",
        from === "me"
          ? "self-end rounded-br-md bg-primary text-primary-foreground"
          : "rounded-bl-md border bg-background text-foreground dark:bg-card",
      )}
      style={{ animationDelay: delay }}
    >
      {children}
    </p>
  );
}

function ThreadStage() {
  return (
    <div className="relative shrink-0 overflow-hidden border-b bg-muted/40 pt-3 md:pt-0">
      <div className="absolute inset-0 [background-image:radial-gradient(color-mix(in_oklch,var(--foreground)_9%,transparent)_1px,transparent_1px)] [background-size:16px_16px] [mask-image:radial-gradient(ellipse_at_center,black_35%,transparent_80%)]" />
      <div className="relative mx-auto flex max-w-[480px] py-6 sm:aspect-[12/5] sm:py-0 items-center justify-center">
        <span className="absolute top-[16%] left-[3%] sm:top-[22%] sm:left-[14%]">
          <span className="animate-bob grid size-9 place-items-center rounded-xl border bg-background shadow-sm sm:size-10 dark:bg-card">
            <ChannelGlyph provider="telegram" className="size-5" />
          </span>
        </span>
        <span className="absolute right-[3%] bottom-[14%] sm:right-[14%] sm:bottom-[20%]">
          <span
            className="animate-bob grid size-9 place-items-center rounded-xl border bg-background shadow-sm sm:size-10 dark:bg-card"
            style={{ animationDelay: "-2.1s" }}
          >
            <ChannelGlyph provider="sendblue" className="size-5" />
          </span>
        </span>
        <div
          className="flex w-[min(15rem,64%)] flex-col gap-1.5 rounded-[22px] border bg-background/80 p-3 shadow-md ring-4 ring-background/60 backdrop-blur-sm dark:bg-card/80"
          aria-hidden="true"
        >
          <div className="mb-0.5 flex items-center gap-2">
            <Buddy shape="triangle" color="stone" gaze="up" size={20} />
            <span className="text-[11px] font-medium text-muted-foreground">Tetherbox</span>
          </div>
          <Bubble from="me" delay="150ms">
            Did the nightly deploy pass?
          </Bubble>
          <Bubble from="bot" delay="650ms">
            Yes. All green on main, 2 min ago.
          </Bubble>
        </div>
      </div>
    </div>
  );
}

function FunnelNotice({ children }: { children: ReactNode }) {
  return (
    <div className="flex gap-3 rounded-xl border border-amber-500/30 bg-amber-500/5 p-3 text-xs leading-relaxed motion-safe:animate-in motion-safe:fade-in-0 motion-safe:duration-300 dark:border-amber-400/25 dark:bg-amber-400/5">
      <GlobeIcon className="mt-0.5 size-4 shrink-0 text-amber-600 dark:text-amber-400" />
      <div className="min-w-0 space-y-0.5">
        <p className="text-sm font-medium">Sendblue needs Funnel</p>
        <p className="text-muted-foreground">{children}</p>
      </div>
    </div>
  );
}

function FunnelCommand() {
  return (
    <code className="rounded bg-muted px-1 py-0.5 font-mono text-[11px] text-foreground">
      tetherbox funnel on
    </code>
  );
}

function ProviderCard({ provider }: { provider: ChannelProvider }) {
  const { label, needsFunnel } = PROVIDER_INFO[provider];

  return (
    <label className="group/card relative flex cursor-pointer items-start gap-3 rounded-xl border bg-background p-3.5 transition-[background-color,border-color,box-shadow] duration-150 hover:bg-muted/40 has-focus-visible:ring-3 has-focus-visible:ring-ring/50 has-data-checked:border-foreground/25 has-data-checked:bg-muted/40 has-data-checked:shadow-xs dark:bg-card/40 dark:has-data-checked:bg-muted/30">
      <ChannelIcon provider={provider} className="size-10 rounded-xl [&>svg]:size-5" />
      <span className="min-w-0 flex-1 space-y-0.5">
        <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <span className="text-sm font-medium">{label}</span>
          <span
            className={cn(
              "rounded-full border px-1.5 py-px font-mono text-[10px] tracking-wide uppercase",
              needsFunnel
                ? "border-amber-500/30 text-amber-700 dark:border-amber-400/25 dark:text-amber-400"
                : "text-muted-foreground",
            )}
          >
            {needsFunnel ? "Needs Funnel" : "No Funnel needed"}
          </span>
        </span>
        <span className="block text-xs leading-relaxed text-muted-foreground">
          {CARD_COPY[provider]}
        </span>
      </span>
      <RadioGroupItem value={provider} aria-label={label} className="mt-0.5" />
    </label>
  );
}

function ChooseStep({
  provider,
  onProviderChange,
  onContinue,
  onSkip,
}: {
  provider: ChannelProvider;
  onProviderChange: (provider: ChannelProvider) => void;
  onContinue: () => void;
  onSkip: () => void;
}) {
  return (
    <>
      <ThreadStage />
      <div className="space-y-5 px-5 pt-5 pb-1 sm:px-6 sm:pt-6">
        <div className="space-y-2">
          <StepIndicator step="choose" />
          <ResponsiveDialogTitle className="text-xl font-semibold tracking-tight text-balance">
            Text your bots from your phone
          </ResponsiveDialogTitle>
          <ResponsiveDialogDescription className="text-sm leading-relaxed text-pretty">
            Connect a messaging app and your bot replies in the same thread. Each person you allow
            gets their own conversation.
          </ResponsiveDialogDescription>
        </div>
        <RadioGroup
          aria-label="Messaging app"
          value={provider}
          onValueChange={(value) => {
            const parsed = channelProviderSchema.safeParse(value);

            if (parsed.success) {
              onProviderChange(parsed.data);
            }
          }}
          className="gap-2.5"
        >
          {channelProviderSchema.options.map((option) => (
            <ProviderCard key={option} provider={option} />
          ))}
        </RadioGroup>
        {PROVIDER_INFO[provider].needsFunnel && (
          <FunnelNotice>
            Sendblue delivers texts by webhook, so the VM needs a public URL. Run <FunnelCommand />{" "}
            on your computer before you connect.
          </FunnelNotice>
        )}
      </div>
      <ResponsiveDialogFooter className="mx-0 mt-5 mb-0 flex-col px-5 pb-[max(1rem,env(safe-area-inset-bottom))] sm:flex-row-reverse sm:justify-start sm:px-6">
        <Button onClick={onContinue}>
          Continue with {PROVIDER_INFO[provider].label}
          <ArrowRightIcon data-icon="inline-end" />
        </Button>
        <Button variant="outline" onClick={onSkip}>
          Maybe later
        </Button>
      </ResponsiveDialogFooter>
    </>
  );
}

function NextStep({
  index,
  title,
  children,
}: {
  index: number;
  title: string;
  children: ReactNode;
}) {
  return (
    <li className="flex gap-3">
      <span className="grid size-6 shrink-0 place-items-center rounded-full border bg-muted/40 font-mono text-[11px] text-muted-foreground">
        {index}
      </span>
      <div className="min-w-0 space-y-0.5">
        <p className="text-sm font-medium">{title}</p>
        <p className="text-xs leading-relaxed text-muted-foreground">{children}</p>
      </div>
    </li>
  );
}

function TelegramNextSteps({ account }: { account: string | null }) {
  const handle = account?.replace(/^@/, "");

  return (
    <>
      <NextStep index={1} title="Message your bot">
        {handle === undefined ? (
          "Open your new bot in Telegram and say hi."
        ) : (
          <>
            Open{" "}
            <a
              href={`https://t.me/${handle}`}
              target="_blank"
              rel="noreferrer"
              className="font-medium text-foreground underline underline-offset-3"
            >
              {account}
            </a>{" "}
            in Telegram and say hi.
          </>
        )}
      </NextStep>
      <NextStep index={2} title="Approve yourself">
        Your first message waits under{" "}
        <span className="font-medium text-foreground">Waiting for approval</span> in Settings →
        Channels. Approve it and the bot answers.
      </NextStep>
    </>
  );
}

function SendblueNextSteps() {
  return (
    <>
      <NextStep index={1} title="Text your Sendblue number">
        Send a message from the number you allowed. The reply comes back over iMessage or SMS.
      </NextStep>
      <NextStep index={2} title="Allow more people">
        Add numbers in Settings → Channels. Each one gets its own conversation with the bot.
      </NextStep>
    </>
  );
}

function DoneStep({ channel, onFinish }: { channel: ChannelDetail; onFinish: () => void }) {
  return (
    <>
      <div className="space-y-5 px-5 pt-5 pb-1 sm:px-6 sm:pt-6">
        <StepIndicator step="done" />
        <div className="flex items-start gap-4">
          <span className="relative shrink-0">
            <ChannelIcon
              provider={channel.provider}
              className="size-12 rounded-2xl [&>svg]:size-6"
            />
            <span className="absolute -right-1 -bottom-1 grid size-5 place-items-center rounded-full bg-emerald-500 text-white ring-2 ring-background motion-safe:animate-in motion-safe:zoom-in-50 motion-safe:duration-300">
              <CheckIcon className="size-3" strokeWidth={3} />
            </span>
          </span>
          <div className="min-w-0 space-y-1">
            <ResponsiveDialogTitle className="text-xl font-semibold tracking-tight text-balance">
              {channel.name} is connected
            </ResponsiveDialogTitle>
            <ResponsiveDialogDescription className="text-sm leading-relaxed text-pretty">
              Two more things and you can text your bot from anywhere.
            </ResponsiveDialogDescription>
          </div>
        </div>
        {channel.status.kind === "needs_public_url" && (
          <FunnelNotice>
            The channel is saved but can't receive texts yet. Run <FunnelCommand /> on your
            computer, and it connects on its own.
          </FunnelNotice>
        )}
        <ol className="space-y-3.5">
          {channel.provider === "telegram" ? (
            <TelegramNextSteps account={channel.account} />
          ) : (
            <SendblueNextSteps />
          )}
        </ol>
      </div>
      <ResponsiveDialogFooter className="mx-0 mt-5 mb-0 flex-col px-5 pb-[max(1rem,env(safe-area-inset-bottom))] sm:flex-row-reverse sm:justify-start sm:px-6">
        <Button
          data-step-focus
          nativeButton={false}
          render={<Link to="/settings/$tab" params={{ tab: "channels" }} onClick={onFinish} />}
        >
          Open channel settings
          <ArrowRightIcon data-icon="inline-end" />
        </Button>
        <Button variant="outline" onClick={onFinish}>
          Done
        </Button>
      </ResponsiveDialogFooter>
    </>
  );
}

const STEP_FOCUS_TARGET: Record<Step["kind"], string> = {
  choose: '[role="radio"][data-checked]',
  connect: "form input",
  done: "[data-step-focus]",
};

function useStepFocus(step: Step["kind"]) {
  const containerRef = useRef<HTMLDivElement>(null);
  const previousStep = useRef(step);

  useEffect(() => {
    if (previousStep.current === step) {
      return;
    }

    previousStep.current = step;
    containerRef.current?.querySelector<HTMLElement>(STEP_FOCUS_TARGET[step])?.focus();
  }, [step]);

  return containerRef;
}

export function ChannelsIntroDialog() {
  const { preferences, updatePreferences } = usePreferences();
  const hasBot = (useQuery(botsQueryOptions).data?.bots.length ?? 0) > 0;
  const gate = {
    hasBot,
    integrationsVisited: preferences.integrationsVisited,
    channelsIntroSeen: preferences.channelsIntroSeen,
  };
  const channelsQuery = useQuery({
    ...channelsQueryOptions,
    enabled: channelsIntroQueryEnabled(gate),
  });
  const pending = shouldOfferChannelsIntro({
    ...gate,
    channelCount: channelsQuery.data?.channels.length,
  });
  const [opened, setOpened] = useState(false);
  const [provider, setProvider] = useState<ChannelProvider>("telegram");
  const [step, setStep] = useState<Step>({ kind: "choose" });
  const containerRef = useStepFocus(step.kind);

  useEffect(() => {
    if (!pending) {
      return;
    }

    const timer = window.setTimeout(() => setOpened(true), OPEN_DELAY_MS);

    return () => window.clearTimeout(timer);
  }, [pending]);

  const dismiss = () => updatePreferences({ channelsIntroSeen: true });

  return (
    <ResponsiveDialog
      open={opened && !preferences.channelsIntroSeen}
      onOpenChange={(open) => {
        if (!open) {
          dismiss();
        }
      }}
    >
      <ResponsiveDialogContent
        className={step.kind === "connect" ? "" : "gap-0 p-0"}
        dialogClassName={cn(
          "overflow-hidden",
          step.kind === "connect" ? "flex max-h-[85vh] flex-col sm:max-w-md" : "sm:max-w-[34rem]",
        )}
        overlaySwipeHandle={step.kind === "choose"}
      >
        <div
          ref={containerRef}
          key={step.kind}
          className="contents motion-safe:*:animate-in motion-safe:*:fade-in-0 motion-safe:*:duration-200"
        >
          {step.kind === "choose" && (
            <ChooseStep
              provider={provider}
              onProviderChange={setProvider}
              onContinue={() => setStep({ kind: "connect", provider })}
              onSkip={dismiss}
            />
          )}
          {step.kind === "connect" && (
            <>
              <StepIndicator step="connect" />
              <ChannelForm
                provider={step.provider}
                backLabel="Back"
                onBack={() => setStep({ kind: "choose" })}
                onConnected={(channel) => setStep({ kind: "done", channel })}
                notice={
                  PROVIDER_INFO[step.provider].needsFunnel && (
                    <FunnelNotice>
                      If you haven't yet, run <FunnelCommand /> on your computer. Tetherbox
                      registers the Sendblue webhook once the VM has a public URL.
                    </FunnelNotice>
                  )
                }
              />
            </>
          )}
          {step.kind === "done" && <DoneStep channel={step.channel} onFinish={dismiss} />}
        </div>
      </ResponsiveDialogContent>
    </ResponsiveDialog>
  );
}
