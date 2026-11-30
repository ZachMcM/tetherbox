import { useQueryClient } from "@tanstack/react-query";
import type { ProfileDetail } from "@tetherbox/core/app";
import { queryKeys } from "../../lib/api.ts";

export function useApplyProfileUpdate(profileId: string) {
  const queryClient = useQueryClient();

  return (data: { profile: ProfileDetail }) => {
    queryClient.setQueryData(queryKeys.profile(profileId), data);
    void queryClient.invalidateQueries({ queryKey: queryKeys.profiles });
  };
}
