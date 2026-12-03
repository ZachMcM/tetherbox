import { useId, useState, type FormEvent } from "react";
import { SparklesIcon } from "lucide-react";
import { Button } from "@tetherbox/ui/components/button";
import { Field, FieldLabel } from "@tetherbox/ui/components/field";
import { Input } from "@tetherbox/ui/components/input";
import { LogoTile } from "@tetherbox/ui/components/logo-tile";
import { NativeSelect, NativeSelectOption } from "@tetherbox/ui/components/native-select";
import { Textarea } from "@tetherbox/ui/components/textarea";
import { WizardShell } from "./wizard-shell.tsx";

const CONNECTIONS = {
  auto: {
    label: "Let the agent choose",
    instruction:
      "Pick the lightest fit: a hosted MCP server, a TypeScript module for its HTTP API, or a skill that wraps a small CLI.",
  },
  http: {
    label: "HTTP API module",
    instruction: "Write a TypeScript module for its HTTP API.",
  },
  cli: {
    label: "CLI skill",
    instruction: "Wrap its CLI as a skill.",
  },
  mcp: {
    label: "Remote MCP server",
    instruction: "Connect its hosted MCP server.",
  },
} as const satisfies Record<string, { label: string; instruction: string }>;

type Connection = keyof typeof CONNECTIONS;

function isConnection(value: string): value is Connection {
  return Object.hasOwn(CONNECTIONS, value);
}

interface CustomIntegrationRequest {
  service: string;
  goal: string;
  connection: Connection;
  docsUrl: string;
}

function customIntegrationPrompt({
  service,
  goal,
  connection,
  docsUrl,
}: CustomIntegrationRequest): string {
  return [
    `Build a custom integration for ${service}.`,
    `What I want to do with it: ${goal}`,
    ...(docsUrl === "" ? [] : [`Docs: ${docsUrl}`]),
    `Check list_integrations for a starter first. ${CONNECTIONS[connection].instruction} Keep credentials behind the secret proxy, and tell me what setup you need from me when you're done.`,
  ].join("\n\n");
}

export function CustomIntegrationWizard({ onSubmit }: { onSubmit: (prompt: string) => void }) {
  const fieldId = useId();
  const [service, setService] = useState("");
  const [goal, setGoal] = useState("");
  const [connection, setConnection] = useState<Connection>("auto");
  const [docsUrl, setDocsUrl] = useState("");
  const ready = service.trim() !== "" && goal.trim() !== "";

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();

    if (ready) {
      onSubmit(
        customIntegrationPrompt({
          service: service.trim(),
          goal: goal.trim(),
          connection,
          docsUrl: docsUrl.trim(),
        }),
      );
    }
  };

  return (
    <form className="contents" onSubmit={handleSubmit}>
      <WizardShell
        icon={
          <LogoTile size="sm">
            <SparklesIcon />
          </LogoTile>
        }
        title="Build a custom integration"
        description="Describe the tool and your agent writes the integration. You review the prompt in chat before anything runs."
        footer={
          <Button type="submit" disabled={!ready}>
            Open in chat
          </Button>
        }
      >
        <Field>
          <FieldLabel htmlFor={`${fieldId}-service`}>Service</FieldLabel>
          <Input
            id={`${fieldId}-service`}
            placeholder="Plausible Analytics"
            value={service}
            onChange={(event) => setService(event.target.value)}
            autoFocus
          />
        </Field>
        <Field>
          <FieldLabel htmlFor={`${fieldId}-goal`}>What should your agent do with it?</FieldLabel>
          <Textarea
            id={`${fieldId}-goal`}
            placeholder="Pull last week's traffic and flag pages that dropped more than 20%"
            value={goal}
            onChange={(event) => setGoal(event.target.value)}
          />
        </Field>
        <Field>
          <FieldLabel htmlFor={`${fieldId}-connection`}>How it connects</FieldLabel>
          <NativeSelect
            id={`${fieldId}-connection`}
            className="w-full"
            value={connection}
            onChange={(event) => {
              if (isConnection(event.target.value)) {
                setConnection(event.target.value);
              }
            }}
          >
            {Object.entries(CONNECTIONS).map(([value, { label }]) => (
              <NativeSelectOption key={value} value={value}>
                {label}
              </NativeSelectOption>
            ))}
          </NativeSelect>
        </Field>
        <Field>
          <FieldLabel htmlFor={`${fieldId}-docs`}>Docs or API link (optional)</FieldLabel>
          <Input
            id={`${fieldId}-docs`}
            type="url"
            placeholder="https://plausible.io/docs/stats-api"
            value={docsUrl}
            onChange={(event) => setDocsUrl(event.target.value)}
          />
        </Field>
        <p className="text-xs text-muted-foreground">
          The integration is enabled for the profile you build it in. Turn it on for other profiles
          from its integration page.
        </p>
      </WizardShell>
    </form>
  );
}
