import { useState, type FormEvent, type ReactNode } from "react";
import { useMutation } from "@tanstack/react-query";
import {
  defaultBuddy,
  type Buddy as BuddyValue,
  type ProfileDetail,
  type ProfileId,
} from "@tetherbox/core/app";
import { Button } from "@tetherbox/ui/components/button";
import { Field, FieldError, FieldLabel } from "@tetherbox/ui/components/field";
import { Input } from "@tetherbox/ui/components/input";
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
  onSaved: (profileId: ProfileId) => void;
}) {
  const applyUpdate = useApplyProfileUpdate();
  const editing = mode.kind === "edit" ? mode.profile : undefined;
  const [id, setId] = useState(editing?.id ?? "");
  const [name, setName] = useState(editing?.name ?? "");
  const [chosenBuddy, setChosenBuddy] = useState<BuddyValue | null>(editing?.buddy ?? null);
  const buddy = chosenBuddy ?? defaultBuddy(id.trim().toLowerCase() || "profile");

  const mutation = useMutation({
    mutationFn: async () => {
      const trimmedId = id.trim();
      const displayName = name.trim() || trimmedId;

      return unwrapJson(
        editing === undefined
          ? await appClient.profiles.$post({
              json: { id: trimmedId.toLowerCase(), name: displayName, buddy },
            })
          : await appClient.profiles[":profileId"].$patch({
              param: { profileId: editing.id },
              json: { name: displayName, buddy },
            }),
      );
    },
    onSuccess: (data) => {
      applyUpdate(data);
      onSaved(data.profile.id);
    },
  });

  const submitLabel =
    editing === undefined
      ? { idle: "Create and add integrations", pending: "Creating…" }
      : { idle: "Save and add integrations", pending: "Saving…" };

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
            ? "Creates a git-backed profile directory. You add MCP servers, CLIs, modules, and skills next."
            : "Change how this profile looks. Its ID is fixed once the profile exists.",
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
