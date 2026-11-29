import { useMutation, useQueryClient } from "@tanstack/react-query";
import type { SessionId } from "@tetherbox/core/app";
import { appClient, queryKeys, unwrapJson } from "./api.ts";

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
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.sessions });
    },
  });
}
