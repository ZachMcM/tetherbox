import { useMutation, useQueryClient } from "@tanstack/react-query";
import type { SessionId } from "@tetherbox/core/app";
import { appClient, queryKeys, unwrapJson } from "./api.ts";
import { clearSessionDraft } from "./drafts.ts";

export function useSetSessionArchived() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async ({ sessionId, archived }: { sessionId: SessionId; archived: boolean }) =>
      unwrapJson(
        await appClient.sessions[":sessionId"].$patch({
          param: { sessionId },
          json: { archived },
        }),
      ),
    onSuccess: (_data, { sessionId, archived }) => {
      if (archived) {
        clearSessionDraft(sessionId);
      }

      void queryClient.invalidateQueries({ queryKey: queryKeys.sessions });
    },
  });
}
