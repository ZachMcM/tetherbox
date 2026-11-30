import { useState, type ReactNode } from "react";
import type { ProfileDetail, ProfileId } from "@tetherbox/core/app";
import { ArrowLeftIcon, BlocksIcon, PlusIcon } from "lucide-react";
import { Button } from "@tetherbox/ui/components/button";
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@tetherbox/ui/components/card";
import { FieldError } from "@tetherbox/ui/components/field";
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@tetherbox/ui/components/empty";
import { StarterPickerDialog } from "./profile-manager/add-view.tsx";
import { IntegrationList } from "./profile-manager/integration-list.tsx";
import { ProfileManager } from "./profile-manager/profile-manager.tsx";
import { HOME_VIEW, type ManagerView } from "./profile-manager/views.ts";
import {
  WizardLayoutProvider,
  WizardStepPills,
  type WizardShellProps,
} from "./profile-manager/wizard-shell.tsx";

function OnboardingCard({
  icon,
  title,
  description,
  steps = [],
  onBack,
  headerAction,
  footerAction,
  children,
}: Omit<WizardShellProps, "footer"> & { headerAction?: ReactNode; footerAction?: ReactNode }) {
  return (
    <Card className="flex max-h-[90svh] w-full max-w-xl flex-col">
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          {icon}
          <span>{title}</span>
        </CardTitle>
        {description !== undefined && <CardDescription>{description}</CardDescription>}
        {headerAction !== undefined && <CardAction>{headerAction}</CardAction>}
      </CardHeader>
      <CardContent className="min-h-0 flex-1 space-y-4 overflow-y-auto">
        <WizardStepPills steps={steps} />
        {children}
      </CardContent>
      <CardFooter className="gap-2 border-t pt-4">
        <Button type="button" variant="ghost" size="sm" onClick={onBack}>
          <ArrowLeftIcon className="size-3.5" />
          <span>Back</span>
        </Button>
        {footerAction}
      </CardFooter>
    </Card>
  );
}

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
  const [pickerOpen, setPickerOpen] = useState(false);

  const renderHome = (profile: ProfileDetail) => {
    const hasIntegrations = profile.integrations.length > 0 || profile.mcpServers.length > 0;
    const addButton = (variant: "default" | "outline") => (
      <Button type="button" variant={variant} size="sm" onClick={() => setPickerOpen(true)}>
        <PlusIcon data-icon="inline-start" />
        <span>Add integration</span>
      </Button>
    );

    return (
      <>
        <OnboardingCard
          icon={null}
          title="4. Add integrations"
          description="Add what this profile should use and set each one up as you go. You can add more later from the profile manager or by asking the agent."
          onBack={onPreviousStep}
          headerAction={hasIntegrations ? addButton("outline") : undefined}
          footerAction={
            <>
              {finishError !== null && <FieldError>{finishError.message}</FieldError>}
              <Button
                type="button"
                size="sm"
                className="ml-auto"
                disabled={isFinishing}
                onClick={onFinish}
              >
                {isFinishing ? "Finishing…" : "Finish"}
              </Button>
            </>
          }
        >
          {hasIntegrations ? (
            <IntegrationList profile={profile} onOpen={setView} />
          ) : (
            <Empty className="border">
              <EmptyHeader>
                <EmptyMedia variant="icon">
                  <BlocksIcon />
                </EmptyMedia>
                <EmptyTitle>No integrations yet</EmptyTitle>
                <EmptyDescription>
                  Add an MCP server, CLI, module, or skill, or ask the agent to write one later.
                </EmptyDescription>
              </EmptyHeader>
              <EmptyContent>{addButton("default")}</EmptyContent>
            </Empty>
          )}
        </OnboardingCard>
        <StarterPickerDialog
          profile={profile}
          open={pickerOpen}
          onOpenChange={setPickerOpen}
          onOpen={setView}
        />
      </>
    );
  };

  return (
    <WizardLayoutProvider value={OnboardingCard}>
      <ProfileManager
        profileId={profileId}
        view={view}
        variant={{ kind: "onboarding", renderHome }}
        onViewChange={setView}
        onComplete={() => setView(HOME_VIEW)}
      />
    </WizardLayoutProvider>
  );
}
