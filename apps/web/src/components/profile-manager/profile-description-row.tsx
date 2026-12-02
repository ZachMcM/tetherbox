import { useState, type FormEvent } from "react";
import { useMutation } from "@tanstack/react-query";
import { PROFILE_DESCRIPTION_MAX_LENGTH, type ProfileDetail } from "@tetherbox/core/app";
import { Button } from "@tetherbox/ui/components/button";
import { Field, FieldError, FieldLabel } from "@tetherbox/ui/components/field";
import { Textarea } from "@tetherbox/ui/components/textarea";
import { toast } from "@tetherbox/ui/components/toast";
import { appClient, unwrapJson } from "../../lib/api.ts";

export function ProfileDescriptionRow({
  profile,
  onSaved,
}: {
  profile: ProfileDetail;
  onSaved: (updated: { profile: ProfileDetail }) => void;
}) {
  const [description, setDescription] = useState(profile.description);
  const trimmed = description.trim();
  const dirty = trimmed !== profile.description;

  const mutation = useMutation({
    mutationFn: async () =>
      unwrapJson(
        await appClient.profiles[":profileId"].$patch({
          param: { profileId: profile.id },
          json: { description: trimmed },
        }),
      ),
    onSuccess: (data) => {
      onSaved(data);
      toast.add({ type: "success", title: "Profile description updated" });
    },
  });

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();

    if (dirty) {
      mutation.mutate();
    }
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-2 px-4 pb-4">
      <Field>
        <FieldLabel htmlFor={`profile-description-${profile.id}`}>Description</FieldLabel>
        <Textarea
          id={`profile-description-${profile.id}`}
          placeholder="What this profile is for and how the assistant should work here."
          value={description}
          onChange={(event) => setDescription(event.target.value)}
          maxLength={PROFILE_DESCRIPTION_MAX_LENGTH}
          rows={3}
        />
      </Field>
      {dirty && (
        <div className="flex justify-end">
          <Button type="submit" disabled={mutation.isPending}>
            {mutation.isPending ? "Saving…" : "Save"}
          </Button>
        </div>
      )}
      {mutation.error !== null && <FieldError>{mutation.error.message}</FieldError>}
    </form>
  );
}
