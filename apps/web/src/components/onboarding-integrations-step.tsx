import { useState } from "react";
import type { ProfileId } from "@tetherbox/core/app";
import { Button } from "@tetherbox/ui/components/button";
import { FieldError } from "@tetherbox/ui/components/field";
import {
  AddIntegrationButton,
  hasIntegrations,
  IntegrationList,
} from "./profile-manager/integration-list.tsx";
import { ProfileManager } from "./profile-manager/profile-manager.tsx";
import { HOME_VIEW, type ManagerView } from "./profile-manager/views.ts";
import { WizardShell } from "./profile-manager/wizard-shell.tsx";

export function OnboardingIntegrationsStep({
  profileId,
  finishError,
  isFinishing,
  onPreviousStep,
  onFinish,
}: {
  profileId: ProfileId;
  finishError: Error | null;
  isFinishing: boolean;
  onPreviousStep: () => void;
  onFinish: () => void;
}) {
  const [view, setView] = useState<ManagerView>(HOME_VIEW);

  return (
    <div className="flex max-h-[90svh] w-full max-w-xl flex-col">
      <ProfileManager
        profileId={profileId}
        view={view}
        onViewChange={setView}
        onComplete={() => setView(HOME_VIEW)}
        renderHome={({ profile, onOpen, onAdd }) => (
          <WizardShell
            icon={null}
            title="4. Add integrations"
            description="Add what this profile should use and set each one up as you go. You can add more later from Settings or by asking the agent."
            onBack={onPreviousStep}
            headerAction={
              hasIntegrations(profile) ? (
                <AddIntegrationButton variant="outline" onClick={onAdd} />
              ) : undefined
            }
            footer={
              <>
                {finishError !== null && <FieldError>{finishError.message}</FieldError>}
                <Button type="button" size="sm" disabled={isFinishing} onClick={onFinish}>
                  {isFinishing ? "Finishing…" : "Finish"}
                </Button>
              </>
            }
          >
            <IntegrationList profile={profile} onOpen={onOpen} onAdd={onAdd} />
          </WizardShell>
        )}
      />
    </div>
  );
}
