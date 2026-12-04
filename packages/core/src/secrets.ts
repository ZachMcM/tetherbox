import { z } from "zod";
import { secretKeySchema, type SecretKey } from "./ids.ts";
import { llmProviderSchema } from "./llm-auth.ts";

export const hostnameSchema = z
  .string()
  .regex(/^(?=.{1,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/);

const headerNameSchema = z.string().regex(/^[!#$%&'*+\-.^_`|~0-9A-Za-z]+$/);
const queryNameSchema = z.string().regex(/^[!-~]+$/);

export const secretInjectionSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("bearer") }),
  z.object({ kind: z.literal("header"), name: headerNameSchema }),
  z.object({ kind: z.literal("query"), name: queryNameSchema }),
]);
export type SecretInjection = z.infer<typeof secretInjectionSchema>;

/** True when `host` is one of `domains` or a subdomain of one. */
export function matchesPinnedDomain(host: string, domains: readonly string[]): boolean {
  return domains.some((domain) => host === domain || host.endsWith(`.${domain}`));
}

export const proxySecretBindingSchema = z.object({
  kind: z.literal("proxy"),
  domains: z.array(hostnameSchema).nonempty(),
  inject: secretInjectionSchema,
});

/** An OAuth app's client credentials, which the daemon sends only to this MCP server host. */
export const mcpClientSecretBindingSchema = z.object({
  kind: z.literal("mcp-client"),
  host: hostnameSchema,
});

export const secretBindingSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("daemon") }),
  proxySecretBindingSchema,
  z.object({
    kind: z.literal("llm"),
    provider: llmProviderSchema,
  }),
  mcpClientSecretBindingSchema,
]);
export type SecretBinding = z.infer<typeof secretBindingSchema>;
export type SecretKind = SecretBinding["kind"];

export const secretListEntrySchema = z.object({
  key: secretKeySchema,
  binding: secretBindingSchema,
});
export const secretListSchema = z.array(secretListEntrySchema);
export type SecretListEntry = z.infer<typeof secretListEntrySchema>;

export type SecretCheckKind = SecretKind | "oauth";
export type SecretCheckResult =
  | { status: "undeclared" }
  | { status: "missing" }
  | { status: "set"; kind: SecretCheckKind };

export function undeclaredSecretMessage(key: string): string {
  return `${key} is not declared by any integration enabled in this bot. Add it to the "secrets" in that integration's integration.json, run validate_bot, then call request_setup for the integration so the user can set it.`;
}

export type UnusedSecret =
  | { kind: "secret"; key: SecretKey; binding: SecretBinding }
  | { kind: "oauth"; key: SecretKey; domains: [string, ...string[]] };

export function formatSecretInjection(inject: SecretInjection): string {
  switch (inject.kind) {
    case "bearer":
      return "bearer";
    case "header":
    case "query":
      return `${inject.kind}:${inject.name}`;
    default: {
      const exhaustive: never = inject;

      return exhaustive;
    }
  }
}
