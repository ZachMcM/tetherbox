import type { ElicitationHandlers } from "@tetherbox/core";
import type { McpElicitationStore } from "../../../sessions/elicitations.ts";

export function createElicitationHandlers({
  elicitations,
}: {
  elicitations: McpElicitationStore;
}): ElicitationHandlers {
  return {
    request(run, input, signal) {
      return elicitations.request(run, input, signal);
    },
  };
}
