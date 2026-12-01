import { useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import type { SecretListEntry } from "@tetherbox/core/app";
import {
  ConnectionsGroup,
  CustomOAuthView,
} from "../../components/integrations/connections-group.tsx";
import { IntegrationDialog } from "../../components/integrations/integration-dialog.tsx";
import { SecretFormView, SecretsGroup } from "../../components/integrations/secrets-group.tsx";
import { SectionHeader } from "../../components/settings/shared.tsx";

type View = { kind: "create" } | { kind: "edit"; entry: SecretListEntry } | { kind: "oauth" };

function CredentialsPage() {
  const [view, setView] = useState<View | null>(null);
  const close = () => setView(null);

  return (
    <div className="space-y-6">
      <SectionHeader
        title="Credentials"
        description="Secrets and OAuth connections shared by every integration on this VM."
      />
      <SecretsGroup
        onAdd={() => setView({ kind: "create" })}
        onEdit={(entry) => setView({ kind: "edit", entry })}
      />
      <ConnectionsGroup onAddCustom={() => setView({ kind: "oauth" })} />
      <IntegrationDialog open={view !== null} onClose={close}>
        {view?.kind === "oauth" ? (
          <CustomOAuthView onClose={close} />
        ) : (
          view && <SecretFormView mode={view} onClose={close} />
        )}
      </IntegrationDialog>
    </div>
  );
}

export const Route = createFileRoute("/integrations/credentials")({ component: CredentialsPage });
