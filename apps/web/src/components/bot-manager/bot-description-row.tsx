import { useState, type FormEvent } from "react";
import { useMutation } from "@tanstack/react-query";
import { BOT_DESCRIPTION_MAX_LENGTH, type BotDetail } from "@tetherbox/core/app";
import { Button } from "@tetherbox/ui/components/button";
import { Field, FieldError, FieldLabel } from "@tetherbox/ui/components/field";
import { Textarea } from "@tetherbox/ui/components/textarea";
import { toast } from "@tetherbox/ui/components/toast";
import { appClient, unwrapJson } from "../../lib/api.ts";

export function BotDescriptionRow({
  bot,
  onSaved,
}: {
  bot: BotDetail;
  onSaved: (updated: { bot: BotDetail }) => void;
}) {
  const [description, setDescription] = useState(bot.description);
  const trimmed = description.trim();
  const dirty = trimmed !== bot.description;

  const mutation = useMutation({
    mutationFn: async () =>
      unwrapJson(
        await appClient.bots[":botId"].$patch({
          param: { botId: bot.id },
          json: { description: trimmed },
        }),
      ),
    onSuccess: (data) => {
      onSaved(data);
      toast.add({ type: "success", title: "Bot description updated" });
    },
  });

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();

    if (dirty) {
      mutation.mutate();
    }
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-2">
      <Field>
        <FieldLabel htmlFor={`bot-description-${bot.id}`}>Description</FieldLabel>
        <Textarea
          id={`bot-description-${bot.id}`}
          placeholder="What this bot is for and how the assistant should work here."
          value={description}
          onChange={(event) => setDescription(event.target.value)}
          maxLength={BOT_DESCRIPTION_MAX_LENGTH}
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
