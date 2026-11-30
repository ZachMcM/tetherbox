import { useMutation, useQueryClient } from "@tanstack/react-query";
import type { AppSettings } from "@tetherbox/core/app";
import { useEffect } from "react";
import { appClient, queryKeys, unwrapJson } from "./api.ts";

export function browserTimezone(): string {
  return Intl.DateTimeFormat().resolvedOptions().timeZone;
}

export function useUpdateTimezone() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (timezone: string) =>
      unwrapJson(await appClient.settings.$patch({ json: { timezone } })),
    onSuccess: (data) => queryClient.setQueryData(queryKeys.settings, data),
  });
}

export function useDefaultTimezone(settings: AppSettings | undefined): void {
  const { mutate } = useUpdateTimezone();
  const needsTimezone = settings?.timezone === null;

  useEffect(() => {
    if (needsTimezone) {
      mutate(browserTimezone());
    }
  }, [needsTimezone, mutate]);
}
