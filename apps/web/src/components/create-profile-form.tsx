import { useState, type FormEvent, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  defaultBuddy,
  type Buddy as BuddyValue,
  type ProfileDetail,
  type StarterSummary,
} from "@tetherbox/core/app";
import { ArrowLeftIcon } from "lucide-react";
import { Button } from "@tetherbox/ui/components/button";
import { Field, FieldError, FieldLabel } from "@tetherbox/ui/components/field";
import { Input } from "@tetherbox/ui/components/input";
import { Spinner } from "@tetherbox/ui/components/spinner";
import { appClient, queryKeys, unwrapJson } from "../lib/api.ts";
import { startersQueryOptions } from "../lib/queries.ts";
import { BuddyPicker, BuddyTile } from "./buddy-picker.tsx";
import {
  CustomMcpServerFields,
  type CustomMcpServer,
} from "./integration-setup/custom-mcp-server-fields.tsx";
import { StarterSelectionFields } from "./integration-setup/integration-selection-fields.tsx";
import { ProfileSetupList } from "./integration-setup/profile-setup-list.tsx";
import { useIntegrationSetupState } from "./integration-setup/use-integration-setup-state.ts";
import { integrationHasSetup, starterNeedsConfigToAdd } from "../lib/integration-readiness.ts";

function hasSetupStep(starter: StarterSummary): boolean {
  return starter.kind === "mcp" || integrationHasSetup(starter);
}

export function CreateProfileForm({
  idPrefix,
  title,
  secondaryAction,
  renderHeader,
  renderFooter,
  onCreated,
}: {
  idPrefix: string;
  title: string;
  secondaryAction: ReactNode;
  renderHeader: (heading: { title: string; description: string }) => ReactNode;
  renderFooter: (actions: ReactNode) => ReactNode;
  onCreated: (profileId: string) => void;
}) {
  const queryClient = useQueryClient();
  const [id, setId] = useState("");
  const [name, setName] = useState("");
  const [chosenBuddy, setChosenBuddy] = useState<BuddyValue | null>(null);
  const [selectedStarters, setSelectedStarters] = useState<string[]>([]);
  const [customMcpServers, setCustomMcpServers] = useState<CustomMcpServer[]>([]);
  const [createdProfile, setCreatedProfile] = useState<ProfileDetail | null>(null);
  const [step, setStep] = useState<"select" | "setup">("select");
  const buddy = chosenBuddy ?? defaultBuddy(id.trim().toLowerCase() || "profile");

  const startersQuery = useQuery(startersQueryOptions);
  const starters = startersQuery.data?.starters ?? [];
  const { readinessByKey } = useIntegrationSetupState({
    profileId: undefined,
    integrations: starters.flatMap((starter) => (starter.kind === "mcp" ? [] : [starter])),
  });

  const selectedSet = new Set(selectedStarters);
  const picked = starters.filter((starter) => selectedSet.has(starter.id));
  const needsSetup = customMcpServers.length > 0 || picked.some(hasSetupStep);

  const startersToAdd = picked.filter((starter) => !starterNeedsConfigToAdd(starter));

  const storeProfile = (data: { profile: ProfileDetail }) => {
    setCreatedProfile(data.profile);
    void queryClient.invalidateQueries({ queryKey: queryKeys.profiles });
  };

  const createProfile = async () => {
    const trimmedId = id.trim();

    return unwrapJson(
      await appClient.profiles.$post({
        json: {
          id: trimmedId.toLowerCase(),
          name: name.trim() || trimmedId,
          buddy,
          starters: startersToAdd.map((starter) => starter.id),
          mcpServers: customMcpServers,
        },
      }),
    );
  };

  const syncProfile = async (profileId: string) => {
    const wantedMcpNames = new Set([
      ...picked.flatMap((starter) => (starter.kind === "mcp" ? [starter.id] : [])),
      ...customMcpServers.map((server) => server.name),
    ]);
    let latest = await unwrapJson(
      await appClient.profiles[":profileId"].$patch({
        param: { profileId },
        json: { name: name.trim() || profileId, buddy },
      }),
    );

    for (const entry of latest.profile.mcpServers) {
      if (!wantedMcpNames.has(entry.name)) {
        latest = await unwrapJson(
          await appClient.profiles[":profileId"].mcp[":name"].$delete({
            param: { profileId, name: entry.name },
          }),
        );
      }
    }

    for (const integration of latest.profile.integrations) {
      if (!selectedSet.has(integration.id)) {
        latest = await unwrapJson(
          await appClient.profiles[":profileId"].integrations[":kind"][":name"].$delete({
            param: { profileId, kind: integration.kind, name: integration.id },
          }),
        );
      }
    }

    const addedIds = new Set([
      ...latest.profile.mcpServers.map((entry) => entry.name),
      ...latest.profile.integrations.map((integration) => integration.id),
    ]);

    for (const starter of startersToAdd) {
      if (!addedIds.has(starter.id)) {
        latest = await unwrapJson(
          await appClient.profiles[":profileId"].starters[":starterId"].$post({
            param: { profileId, starterId: starter.id },
            json: { config: {} },
          }),
        );
      }
    }

    for (const { name: serverName, server } of customMcpServers) {
      latest = await unwrapJson(
        await appClient.profiles[":profileId"].mcp[":name"].$put({
          param: { profileId, name: serverName },
          json: server,
        }),
      );
    }

    return latest;
  };

  const mutation = useMutation({
    mutationFn: () => (createdProfile === null ? createProfile() : syncProfile(createdProfile.id)),
    onSuccess: (data) => {
      storeProfile(data);

      if (needsSetup) {
        setStep("setup");
      } else {
        onCreated(data.profile.id);
      }
    },
  });

  const [verb, pendingLabel] =
    createdProfile === null ? ["Create", "Creating…"] : ["Save", "Saving…"];
  const submitLabel = mutation.isPending
    ? pendingLabel
    : needsSetup
      ? `${verb} and set up`
      : `${verb} profile`;

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    mutation.mutate();
  };

  if (step === "setup" && createdProfile !== null) {
    return (
      <>
        {renderHeader({
          title: `Set up ${createdProfile.name}`,
          description:
            "Fill in settings and connect accounts for what you picked. CLIs install in the background. Skip anything you don't need yet and finish it later from profile settings or chat.",
        })}
        <div className="flex min-h-0 flex-1 flex-col">
          <div className="min-h-0 flex-1 overflow-y-auto pr-1 pb-4">
            <ProfileSetupList profile={createdProfile} starters={picked} onUpdated={storeProfile} />
          </div>
          {renderFooter(
            <>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="mr-auto"
                onClick={() => setStep("select")}
              >
                <ArrowLeftIcon className="size-3.5" />
                <span>Back</span>
              </Button>
              <Button type="button" onClick={() => onCreated(createdProfile.id)}>
                Finish
              </Button>
            </>,
          )}
        </div>
      </>
    );
  }

  return (
    <>
      {renderHeader({
        title,
        description:
          "Creates a git-backed profile directory with the starters and MCP servers you pick. You set each one up on the next step, or later in profile settings or by asking the agent.",
      })}
      <form onSubmit={handleSubmit} className="flex min-h-0 flex-1 flex-col">
        <div className="min-h-0 flex-1 overflow-y-auto pr-1 pb-4">
          <fieldset disabled={mutation.isPending} className="min-w-0 space-y-4">
            <div className="flex items-end gap-4">
              <BuddyTile buddy={buddy} />
              <div className="grid flex-1 grid-cols-2 gap-3">
                <Field>
                  <FieldLabel htmlFor={`${idPrefix}-id`}>Profile ID</FieldLabel>
                  <Input
                    id={`${idPrefix}-id`}
                    placeholder="work"
                    value={id}
                    onChange={(event) => setId(event.target.value)}
                    disabled={createdProfile !== null}
                    pattern="[A-Za-z0-9][A-Za-z0-9-]{0,62}"
                    title="Letters, numbers, and hyphens"
                    required
                  />
                </Field>
                <Field>
                  <FieldLabel htmlFor={`${idPrefix}-name`}>Display name</FieldLabel>
                  <Input
                    id={`${idPrefix}-name`}
                    placeholder="Work"
                    value={name}
                    onChange={(event) => setName(event.target.value)}
                  />
                </Field>
              </div>
            </div>

            <BuddyPicker value={buddy} onChange={setChosenBuddy} />

            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <div className="text-sm font-medium">Integrations</div>
                <span className="text-xs text-muted-foreground">
                  Green check means already ready on this VM
                </span>
              </div>
              {startersQuery.isPending ? (
                <div className="flex justify-center py-4">
                  <Spinner className="size-4 text-muted-foreground" />
                </div>
              ) : startersQuery.error !== null ? (
                <FieldError>{startersQuery.error.message}</FieldError>
              ) : (
                <StarterSelectionFields
                  idPrefix={idPrefix}
                  starters={starters}
                  selectedStarters={selectedStarters}
                  readinessByKey={readinessByKey}
                  disabled={mutation.isPending}
                  mcpExtras={
                    <CustomMcpServerFields
                      idPrefix={idPrefix}
                      servers={customMcpServers}
                      takenNames={
                        new Set([
                          ...starters.flatMap((starter) =>
                            starter.kind === "mcp" ? [starter.id] : [],
                          ),
                          ...customMcpServers.map((entry) => entry.name),
                        ])
                      }
                      onChange={setCustomMcpServers}
                    />
                  }
                  onChange={setSelectedStarters}
                />
              )}
            </div>
            {mutation.error !== null && <FieldError>{mutation.error.message}</FieldError>}
          </fieldset>
        </div>
        {renderFooter(
          <>
            {secondaryAction}
            <Button type="submit" disabled={mutation.isPending || id.trim() === ""}>
              {submitLabel}
            </Button>
          </>,
        )}
      </form>
    </>
  );
}
