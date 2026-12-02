import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import {
  webhookPath,
  type ProfileDetail,
  type ProfileWebhookSummary,
  type SecretListEntry,
} from "@tetherbox/core/app";
import { PlusIcon, WebhookIcon } from "lucide-react";
import { Button } from "@tetherbox/ui/components/button";
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@tetherbox/ui/components/empty";
import { FieldError } from "@tetherbox/ui/components/field";
import { StatusBadge } from "@tetherbox/ui/components/status-badge";
import { secretsQueryOptions } from "../../lib/queries.ts";
import { SecretValueForm } from "../auth-setup/secret-value-form.tsx";
import { SettingGroup, SettingRow } from "../settings/shared.tsx";

const ADD_WEBHOOK_PROMPT = "Help me set up a new webhook for this profile: ";

function WebhookRow({
  profile,
  summary: { name, webhook },
  secrets,
}: {
  profile: ProfileDetail;
  summary: ProfileWebhookSummary;
  secrets: readonly SecretListEntry[] | undefined;
}) {
  const [replacing, setReplacing] = useState(false);
  const path = webhookPath(profile.id, name);

  if (webhook.verify.kind === "public") {
    return <SettingRow title={path} description="Public: accepts any request" control={null} />;
  }

  const { secretKey, header } = webhook.verify;
  const isSet = secrets?.some(
    (entry) => entry.key === secretKey && entry.binding.kind === "daemon",
  );

  return (
    <div>
      <SettingRow
        title={path}
        description={`HMAC-SHA256 of the body in ${header}, signed with ${secretKey}`}
        status={isSet === true ? <StatusBadge status="success">Secret set</StatusBadge> : undefined}
        control={
          isSet === true ? (
            <Button size="sm" variant="outline" onClick={() => setReplacing(!replacing)}>
              {replacing ? "Cancel" : "Replace"}
            </Button>
          ) : null
        }
      />
      {isSet === false || replacing ? (
        <div className="px-4 pb-3.5">
          <SecretValueForm
            secretKey={secretKey}
            binding={{ kind: "daemon" }}
            onSaved={() => setReplacing(false)}
          />
        </div>
      ) : null}
    </div>
  );
}

export function WebhooksGroup({ profile }: { profile: ProfileDetail }) {
  const hasSignedWebhook = profile.webhooks.some(
    ({ webhook }) => webhook.verify.kind === "hmac-sha256",
  );
  const secretsQuery = useQuery({ ...secretsQueryOptions, enabled: hasSignedWebhook });

  const addWebhookButton = (
    <Button
      size="sm"
      variant="outline"
      nativeButton={false}
      render={<Link to="/" search={{ profile: profile.id, prompt: ADD_WEBHOOK_PROMPT }} />}
    >
      <PlusIcon data-icon="inline-start" />
      <span>Add webhook</span>
    </Button>
  );

  const empty =
    profile.webhooks.length === 0 ? (
      <Empty>
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <WebhookIcon />
          </EmptyMedia>
          <EmptyTitle>No webhooks configured</EmptyTitle>
          <EmptyDescription>Ask the assistant to add a webhook to this profile.</EmptyDescription>
        </EmptyHeader>
        <EmptyContent>{addWebhookButton}</EmptyContent>
      </Empty>
    ) : undefined;

  return (
    <SettingGroup
      title="Webhooks"
      description="Signing secrets stay in the daemon and are never shown to agent runs."
      action={addWebhookButton}
      empty={empty}
    >
      {profile.webhooks.map((summary) => (
        <WebhookRow
          key={summary.name}
          profile={profile}
          summary={summary}
          secrets={secretsQuery.data?.secrets}
        />
      ))}
      {secretsQuery.error !== null && (
        <div className="px-4 py-3">
          <FieldError>{secretsQuery.error.message}</FieldError>
        </div>
      )}
    </SettingGroup>
  );
}
