import { useState, type FormEvent, type ReactNode } from "react";
import { useMutation } from "@tanstack/react-query";
import {
  defaultBuddy,
  PROFILE_DESCRIPTION_MAX_LENGTH,
  type Buddy as BuddyValue,
  type ProfileDetail,
  type ProfileId,
  type SessionId,
} from "@tetherbox/core/app";
import { Button } from "@tetherbox/ui/components/button";
import { Field, FieldDescription, FieldError, FieldLabel } from "@tetherbox/ui/components/field";
import { Input } from "@tetherbox/ui/components/input";
import { Textarea } from "@tetherbox/ui/components/textarea";
import { appClient, unwrapJson } from "../lib/api.ts";
import { BuddyPicker, BuddyTile } from "./buddy-picker.tsx";
import { useApplyProfileUpdate } from "./profile-manager/use-profile-update.ts";

type ProfileFormMode = { kind: "create" } | { kind: "edit"; profile: ProfileDetail };

export function ProfileForm({
  idPrefix,
  title,
  mode,
  secondaryAction,
  renderHeader,
  renderFooter,
  onSaved,
}: {
  idPrefix: string;
  title: string;
  mode: ProfileFormMode;
  secondaryAction: ReactNode;
  renderHeader: (heading: { title: string; description: string }) => ReactNode;
  renderFooter: (actions: ReactNode) => ReactNode;
  onSaved: (profileId: ProfileId, welcomeSessionId: SessionId | null) => void;
}) {
  const applyUpdate = useApplyProfileUpdate();
  const editing = mode.kind === "edit" ? mode.profile : undefined;
  const [id, setId] = useState(editing?.id ?? "");
  const [name, setName] = useState(editing?.name ?? "");
  const [description, setDescription] = useState(editing?.description ?? "");
  const [chosenBuddy, setChosenBuddy] = useState<BuddyValue | null>(editing?.buddy ?? null);
  const buddy = chosenBuddy ?? defaultBuddy(id.trim().toLowerCase() || "profile");

  const mutation = useMutation({
    mutationFn: async () => {
      const trimmedId = id.trim();
      const displayName = name.trim() || trimmedId;

      if (editing === undefined) {
        return unwrapJson(
          await appClient.profiles.$post({
            json: { id: trimmedId.toLowerCase(), name: displayName, description, buddy },
          }),
        );
      }

      const { profile } = await unwrapJson(
        await appClient.profiles[":profileId"].$patch({
          param: { profileId: editing.id },
          json: { name: displayName, description, buddy },
        }),
      );

      return { profile, welcomeSessionId: null };
    },
    onSuccess: ({ profile, welcomeSessionId }) => {
      applyUpdate({ profile });
      onSaved(profile.id, welcomeSessionId);
    },
  });

  const submitLabel =
    editing === undefined
      ? { idle: "Create profile", pending: "Creating…" }
      : { idle: "Save changes", pending: "Saving…" };

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    mutation.mutate();
  };

  return (
    <>
      {renderHeader({
        title,
        description:
          editing === undefined
            ? "Choose an ID and display name, and tell the assistant what this profile is for."
            : "Change how this profile looks and what it is for. Its ID is fixed once the profile exists.",
      })}
      <form onSubmit={handleSubmit} className="flex min-h-0 flex-1 flex-col">
        <fieldset disabled={mutation.isPending} className="min-w-0 space-y-4 pb-4">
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
                  pattern="[A-Za-z0-9][A-Za-z0-9\-]{0,62}"
                  title="Letters, numbers, and hyphens"
                  autoFocus={editing === undefined}
                  disabled={editing !== undefined}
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
          <Field>
            <FieldLabel htmlFor={`${idPrefix}-description`}>Description</FieldLabel>
            <Textarea
              id={`${idPrefix}-description`}
              placeholder="My work at Acme. I'm on the payments team, we track issues in Linear, and I prefer short answers."
              value={description}
              onChange={(event) => setDescription(event.target.value)}
              maxLength={PROFILE_DESCRIPTION_MAX_LENGTH}
              rows={3}
            />
            <FieldDescription>
              Included in every session in this profile. Describe what it is for and how the
              assistant should work here.
            </FieldDescription>
          </Field>
          <BuddyPicker value={buddy} onChange={setChosenBuddy} />
          {mutation.error !== null && <FieldError>{mutation.error.message}</FieldError>}
        </fieldset>
        {renderFooter(
          <>
            {secondaryAction}
            <Button type="submit" disabled={mutation.isPending || id.trim() === ""}>
              {mutation.isPending ? submitLabel.pending : submitLabel.idle}
            </Button>
          </>,
        )}
      </form>
    </>
  );
}
