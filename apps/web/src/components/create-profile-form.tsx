import { useState, type FormEvent, type ReactNode } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { defaultBuddy, type Buddy as BuddyValue, type ProfileId } from "@tetherbox/core/app";
import { Button } from "@tetherbox/ui/components/button";
import { Field, FieldError, FieldLabel } from "@tetherbox/ui/components/field";
import { Input } from "@tetherbox/ui/components/input";
import { appClient, queryKeys, unwrapJson } from "../lib/api.ts";
import { BuddyPicker, BuddyTile } from "./buddy-picker.tsx";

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
  onCreated: (profileId: ProfileId) => void;
}) {
  const queryClient = useQueryClient();
  const [id, setId] = useState("");
  const [name, setName] = useState("");
  const [chosenBuddy, setChosenBuddy] = useState<BuddyValue | null>(null);
  const buddy = chosenBuddy ?? defaultBuddy(id.trim().toLowerCase() || "profile");

  const mutation = useMutation({
    mutationFn: async () => {
      const trimmedId = id.trim();

      return unwrapJson(
        await appClient.profiles.$post({
          json: { id: trimmedId.toLowerCase(), name: name.trim() || trimmedId, buddy },
        }),
      );
    },
    onSuccess: (data) => {
      queryClient.setQueryData(queryKeys.profile(data.profile.id), data);
      void queryClient.invalidateQueries({ queryKey: queryKeys.profiles });
      onCreated(data.profile.id);
    },
  });

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    mutation.mutate();
  };

  return (
    <>
      {renderHeader({
        title,
        description:
          "Creates a git-backed profile directory. You add MCP servers, CLIs, modules, and skills next.",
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
                  pattern="[A-Za-z0-9][A-Za-z0-9-]{0,62}"
                  title="Letters, numbers, and hyphens"
                  autoFocus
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
              {mutation.isPending ? "Creating…" : "Create and add integrations"}
            </Button>
          </>,
        )}
      </form>
    </>
  );
}
