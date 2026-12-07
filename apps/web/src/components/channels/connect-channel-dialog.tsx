import { useId, useState, type FormEvent, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  channelProviderSchema,
  type ChannelCredentials,
  type ChannelDetail,
  type ChannelPeer,
  type ChannelProvider,
} from "@tetherbox/core/app";
import { ChevronRightIcon, ExternalLinkIcon } from "lucide-react";
import { Button } from "@tetherbox/ui/components/button";
import {
  Field,
  FieldDescription,
  FieldError,
  FieldGroup,
  FieldLabel,
} from "@tetherbox/ui/components/field";
import { Input } from "@tetherbox/ui/components/input";
import { NativeSelect, NativeSelectOption } from "@tetherbox/ui/components/native-select";
import {
  ResponsiveDialog,
  ResponsiveDialogContent,
  ResponsiveDialogDescription,
  ResponsiveDialogFooter,
  ResponsiveDialogHeader,
  ResponsiveDialogTitle,
} from "@tetherbox/ui/components/responsive-dialog";
import { appClient, queryKeys, unwrapJson } from "../../lib/api.ts";
import { botsQueryOptions } from "../../lib/queries.ts";
import { ChannelIcon, PROVIDER_INFO } from "./channel-display.tsx";

type Step = { kind: "choose" } | { kind: "form"; provider: ChannelProvider };

const DEFAULT_NAMES: Record<ChannelProvider, string> = {
  telegram: "Telegram",
  sendblue: "iMessage",
};

export function ConnectChannelDialog({
  open,
  initialProvider,
  onOpenChange,
  onConnected,
}: {
  open: boolean;
  initialProvider: ChannelProvider | undefined;
  onOpenChange: (open: boolean) => void;
  onConnected: (channel: ChannelDetail) => void;
}) {
  return (
    <ResponsiveDialog open={open} onOpenChange={onOpenChange}>
      <ResponsiveDialogContent dialogClassName="flex max-h-[85vh] flex-col sm:max-w-md">
        {open && (
          <ConnectChannelFlow
            initialStep={
              initialProvider === undefined
                ? { kind: "choose" }
                : { kind: "form", provider: initialProvider }
            }
            onCancel={() => onOpenChange(false)}
            onConnected={onConnected}
          />
        )}
      </ResponsiveDialogContent>
    </ResponsiveDialog>
  );
}

function ConnectChannelFlow({
  initialStep,
  onCancel,
  onConnected,
}: {
  initialStep: Step;
  onCancel: () => void;
  onConnected: (channel: ChannelDetail) => void;
}) {
  const [step, setStep] = useState<Step>(initialStep);

  if (step.kind === "choose") {
    return (
      <>
        <ResponsiveDialogHeader>
          <ResponsiveDialogTitle>Connect a channel</ResponsiveDialogTitle>
          <ResponsiveDialogDescription>
            Text a bot from your phone. Replies come back in the same thread.
          </ResponsiveDialogDescription>
        </ResponsiveDialogHeader>
        <div className="divide-y divide-border overflow-hidden rounded-xl border border-border">
          {channelProviderSchema.options.map((provider) => (
            <ProviderOption
              key={provider}
              provider={provider}
              onSelect={() => setStep({ kind: "form", provider })}
            />
          ))}
        </div>
        <ResponsiveDialogFooter>
          <Button type="button" variant="outline" onClick={onCancel}>
            Cancel
          </Button>
        </ResponsiveDialogFooter>
      </>
    );
  }

  return (
    <ChannelForm
      provider={step.provider}
      onBack={initialStep.kind === "choose" ? () => setStep({ kind: "choose" }) : onCancel}
      backLabel={initialStep.kind === "choose" ? "Back" : "Cancel"}
      onConnected={onConnected}
    />
  );
}

export function ProviderOption({
  provider,
  onSelect,
}: {
  provider: ChannelProvider;
  onSelect: () => void;
}) {
  const { label, summary } = PROVIDER_INFO[provider];

  return (
    <button
      type="button"
      onClick={onSelect}
      className="flex w-full cursor-pointer items-center gap-3 px-4 py-3.5 text-left transition-colors hover:bg-muted/50 focus-visible:bg-muted/50 focus-visible:outline-none"
    >
      <ChannelIcon provider={provider} />
      <div className="min-w-0 flex-1">
        <div className="text-sm font-medium">{label}</div>
        <div className="mt-0.5 text-xs text-muted-foreground">{summary}</div>
      </div>
      <ChevronRightIcon className="size-4 shrink-0 text-muted-foreground" />
    </button>
  );
}

function TextField({
  label,
  description,
  value,
  onChange,
  type = "text",
  placeholder,
}: {
  label: string;
  description?: ReactNode;
  value: string;
  onChange: (value: string) => void;
  type?: "text" | "password" | "tel";
  placeholder?: string;
}) {
  const id = useId();

  return (
    <Field>
      <FieldLabel htmlFor={id}>{label}</FieldLabel>
      <Input
        id={id}
        type={type}
        value={value}
        placeholder={placeholder}
        autoComplete="off"
        onChange={(event) => onChange(event.target.value)}
        required
      />
      {description !== undefined && (
        <FieldDescription className="text-xs">{description}</FieldDescription>
      )}
    </Field>
  );
}

function ExternalLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <a href={href} target="_blank" rel="noreferrer" className="inline-flex items-center gap-0.5">
      {children}
      <ExternalLinkIcon className="size-3" />
    </a>
  );
}

interface FormValues {
  name: string;
  botId: string;
  botToken: string;
  apiKeyId: string;
  apiSecretKey: string;
  fromNumber: string;
  ownerNumber: string;
}

function credentialsFrom(provider: ChannelProvider, values: FormValues): ChannelCredentials {
  switch (provider) {
    case "telegram":
      return { provider, botToken: values.botToken.trim() };
    case "sendblue":
      return {
        provider,
        apiKeyId: values.apiKeyId.trim(),
        apiSecretKey: values.apiSecretKey.trim(),
        fromNumber: values.fromNumber.trim(),
      };
    default: {
      const exhaustive: never = provider;

      return exhaustive;
    }
  }
}

export function ChannelForm({
  provider,
  onBack,
  backLabel,
  onConnected,
  notice,
}: {
  provider: ChannelProvider;
  onBack: () => void;
  backLabel: string;
  onConnected: (channel: ChannelDetail) => void;
  notice?: ReactNode;
}) {
  const queryClient = useQueryClient();
  const botsQuery = useQuery(botsQueryOptions);
  const bots = botsQuery.data?.bots ?? [];
  const nameId = useId();
  const botSelectId = useId();
  const [values, setValues] = useState<FormValues>({
    name: DEFAULT_NAMES[provider],
    botId: "",
    botToken: "",
    apiKeyId: "",
    apiSecretKey: "",
    fromNumber: "",
    ownerNumber: "",
  });
  const set = (key: keyof FormValues) => (value: string) =>
    setValues((current) => ({ ...current, [key]: value }));
  const botId = values.botId === "" ? (bots[0]?.id ?? "") : values.botId;

  const mutation = useMutation({
    mutationFn: async () => {
      const allowedPeers: ChannelPeer[] =
        provider === "sendblue" && values.ownerNumber.trim() !== ""
          ? [{ id: values.ownerNumber.trim(), name: "Me" }]
          : [];

      return unwrapJson(
        await appClient.channels.$post({
          json: {
            name: values.name.trim(),
            botId,
            credentials: credentialsFrom(provider, values),
            allowedPeers,
          },
        }),
      );
    },
    onSuccess: ({ channel }) => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.channels });
      onConnected(channel);
    },
  });

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    mutation.mutate();
  };

  return (
    <form onSubmit={handleSubmit} className="flex min-h-0 flex-1 flex-col gap-4">
      <ResponsiveDialogHeader>
        <ResponsiveDialogTitle className="flex items-center gap-2.5">
          <ChannelIcon provider={provider} size="sm" />
          <span>Connect {PROVIDER_INFO[provider].label}</span>
        </ResponsiveDialogTitle>
        <ResponsiveDialogDescription>
          {provider === "telegram"
            ? "Create a bot with BotFather, paste its token, then text it. Approve yourself on the next screen."
            : "Paste your Sendblue API keys and line. Tetherbox registers the webhook for you."}
        </ResponsiveDialogDescription>
      </ResponsiveDialogHeader>

      {notice}

      <FieldGroup className="-m-1 min-h-0 flex-1 gap-4 overflow-y-auto p-1">
        <Field>
          <FieldLabel htmlFor={nameId}>Name</FieldLabel>
          <Input
            id={nameId}
            value={values.name}
            onChange={(event) => set("name")(event.target.value)}
            required
          />
        </Field>
        <Field>
          <FieldLabel htmlFor={botSelectId}>Bot</FieldLabel>
          <NativeSelect
            id={botSelectId}
            className="w-full"
            value={botId}
            onChange={(event) => set("botId")(event.target.value)}
          >
            {bots.map((bot) => (
              <NativeSelectOption key={bot.id} value={bot.id}>
                {bot.name}
              </NativeSelectOption>
            ))}
          </NativeSelect>
          <FieldDescription className="text-xs">
            Messages start turns in this bot's inbox.
          </FieldDescription>
        </Field>

        {provider === "telegram" ? (
          <TextField
            label="Bot token"
            type="password"
            placeholder="123456789:AA…"
            value={values.botToken}
            onChange={set("botToken")}
            description={
              <>
                Send <code>/newbot</code> to{" "}
                <ExternalLink href="https://t.me/BotFather">@BotFather</ExternalLink> and copy the
                token it replies with.
              </>
            }
          />
        ) : (
          <>
            <TextField
              label="API key ID"
              value={values.apiKeyId}
              onChange={set("apiKeyId")}
              description={
                <>
                  From{" "}
                  <ExternalLink href="https://dashboard.sendblue.com">
                    the Sendblue dashboard
                  </ExternalLink>{" "}
                  under API keys.
                </>
              }
            />
            <TextField
              label="API secret key"
              type="password"
              value={values.apiSecretKey}
              onChange={set("apiSecretKey")}
            />
            <TextField
              label="Sendblue number"
              type="tel"
              placeholder="+15551234567"
              value={values.fromNumber}
              onChange={set("fromNumber")}
              description="The line your bot texts from, in E.164 format."
            />
            <TextField
              label="Your number"
              type="tel"
              placeholder="+15557654321"
              value={values.ownerNumber}
              onChange={set("ownerNumber")}
              description="Only allowed numbers can text the bot. Add more later."
            />
          </>
        )}
      </FieldGroup>

      {mutation.error !== null && <FieldError>{mutation.error.message}</FieldError>}

      <ResponsiveDialogFooter>
        <Button type="button" variant="outline" onClick={onBack}>
          {backLabel}
        </Button>
        <Button type="submit" disabled={mutation.isPending || botId === ""}>
          {mutation.isPending ? "Connecting…" : "Connect"}
        </Button>
      </ResponsiveDialogFooter>
    </form>
  );
}
