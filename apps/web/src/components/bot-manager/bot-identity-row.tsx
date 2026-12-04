import { useState, type FormEvent } from "react";
import { useMutation } from "@tanstack/react-query";
import type { Buddy as BuddyValue, BotDetail } from "@tetherbox/core/app";
import { Button } from "@tetherbox/ui/components/button";
import { Field, FieldError, FieldLabel } from "@tetherbox/ui/components/field";
import { Input } from "@tetherbox/ui/components/input";
import { toast } from "@tetherbox/ui/components/toast";
import { appClient, unwrapJson } from "../../lib/api.ts";
import { BuddyPicker, BuddyTile } from "../buddy-picker.tsx";
import { BotDescriptionRow } from "./bot-description-row.tsx";

function BotNameSection({
  bot,
  buddy,
  onSaved,
}: {
  bot: BotDetail;
  buddy: BuddyValue;
  onSaved: (updated: { bot: BotDetail }) => void;
}) {
  const [name, setName] = useState(bot.name);
  const trimmed = name.trim();
  const dirty = trimmed !== "" && trimmed !== bot.name;

  const mutation = useMutation({
    mutationFn: async () =>
      unwrapJson(
        await appClient.bots[":botId"].$patch({
          param: { botId: bot.id },
          json: { name: trimmed },
        }),
      ),
    onSuccess: (data) => {
      onSaved(data);
      toast.add({ type: "success", title: "Bot name updated" });
    },
  });

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();

    if (dirty) {
      mutation.mutate();
    }
  };

  return (
    <div className="space-y-2">
      <div className="flex items-end gap-4">
        <BuddyTile buddy={buddy} />
        <form onSubmit={handleSubmit} className="flex flex-1 items-end gap-2">
          <Field className="flex-1">
            <FieldLabel htmlFor={`bot-name-${bot.id}`}>Display name</FieldLabel>
            <Input
              id={`bot-name-${bot.id}`}
              value={name}
              onChange={(event) => setName(event.target.value)}
              required
            />
          </Field>
          {dirty && (
            <Button type="submit" disabled={mutation.isPending}>
              {mutation.isPending ? "Saving…" : "Save"}
            </Button>
          )}
        </form>
      </div>
      {mutation.error !== null && <FieldError>{mutation.error.message}</FieldError>}
    </div>
  );
}

export function BotIdentityRow({
  bot,
  onSaved,
}: {
  bot: BotDetail;
  onSaved: (updated: { bot: BotDetail }) => void;
}) {
  const buddyMutation = useMutation({
    scope: { id: `bot-buddy-${bot.id}` },
    mutationFn: async (buddy: BuddyValue) =>
      unwrapJson(
        await appClient.bots[":botId"].$patch({
          param: { botId: bot.id },
          json: { buddy },
        }),
      ),
    onSuccess: onSaved,
  });

  const buddy = buddyMutation.isPending ? buddyMutation.variables : bot.buddy;

  return (
    <div className="space-y-4 px-4 py-4">
      <BotNameSection key={bot.name} bot={bot} buddy={buddy} onSaved={onSaved} />
      <BotDescriptionRow key={bot.description} bot={bot} onSaved={onSaved} />
      <BuddyPicker value={buddy} onChange={(next) => buddyMutation.mutate(next)} />
      {buddyMutation.error !== null && <FieldError>{buddyMutation.error.message}</FieldError>}
    </div>
  );
}
