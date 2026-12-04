import { z } from "zod";
import {
  entryNameSchema,
  SECRET_KEY_MAX_LENGTH,
  secretKeySchema,
  type EntryName,
  type SecretKey,
} from "./ids.ts";
import {
  mcpClientSecretKeys,
  mcpSecretKey,
  mcpServerSchema,
  mcpServerUrlSchema,
  type McpServer,
} from "./mcp.ts";
import { httpsUrlSchema, nonEmptyHostnamesSchema, nonEmptyStringsSchema } from "./oauth.ts";
import { integrationsLayout } from "./paths.ts";
import { matchesPinnedDomain, proxySecretBindingSchema, secretInjectionSchema } from "./secrets.ts";

const OAUTH_KEY_MAX_LENGTH = SECRET_KEY_MAX_LENGTH - "_CLIENT_SECRET".length;

export const integrationIdSchema = z
  .string()
  .regex(/^[a-z0-9][a-z0-9-]{0,62}$/, "use a lowercase slug of letters, digits, and hyphens");

export const integrationConfigFieldKindSchema = z.enum(["string", "host-port", "url"]);
export type IntegrationConfigFieldKind = z.infer<typeof integrationConfigFieldKindSchema>;

export const integrationConfigFieldSchemas: Readonly<
  Record<IntegrationConfigFieldKind, z.ZodType<string>>
> = {
  string: z.string().trim().min(1, "A value is required"),
  "host-port": z
    .string()
    .trim()
    .min(1, "A host or host:port is required")
    .refine((value) => {
      if (/[/?#@\\]/.test(value)) {
        return false;
      }

      const parsed = URL.parse(`http://${value}`);

      return parsed !== null && parsed.hostname !== "" && parsed.pathname === "/";
    }, "Enter a valid host or host:port (for example workstation.tailnet.ts.net:6767)"),
  url: z
    .string()
    .trim()
    .pipe(z.url({ protocol: /^https?$/, error: "Enter a valid http:// or https:// URL" })),
};

export const integrationConfigFieldSchema = z.object({
  key: z.string().regex(/^[A-Za-z0-9_-]+$/),
  kind: integrationConfigFieldKindSchema,
  prompt: z.string().min(1),
  placeholder: z.string().min(1),
});

export const integrationSecretSchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("fixed"),
    key: secretKeySchema,
    binding: proxySecretBindingSchema,
  }),
  z.object({
    kind: z.literal("prompt-domain"),
    key: secretKeySchema,
    inject: secretInjectionSchema,
    domainPrompt: z.string().min(1),
    domainPlaceholder: z.string().min(1),
    fromConfigUrl: z
      .object({ integrationId: integrationIdSchema, key: z.string().min(1) })
      .optional(),
  }),
  z.object({
    kind: z.literal("oauth"),
    key: secretKeySchema.refine(
      (key) => key.length <= OAUTH_KEY_MAX_LENGTH,
      `use at most ${OAUTH_KEY_MAX_LENGTH} characters so the client credential keys fit`,
    ),
    authorizationUrl: httpsUrlSchema,
    tokenUrl: httpsUrlSchema,
    scopes: nonEmptyStringsSchema,
    domains: nonEmptyHostnamesSchema,
    extraAuthParams: z.record(z.string().min(1), z.string()).optional(),
  }),
]);
export type IntegrationSecret = z.infer<typeof integrationSecretSchema>;
export type IntegrationOAuthSecret = Extract<IntegrationSecret, { kind: "oauth" }>;

export function oauthClientSecretKeys(key: SecretKey): {
  clientId: SecretKey;
  clientSecret: SecretKey;
} {
  return {
    clientId: secretKeySchema.parse(`${key}_CLIENT_ID`),
    clientSecret: secretKeySchema.parse(`${key}_CLIENT_SECRET`),
  };
}

const commandSchema = z.tuple([z.string().min(1)], z.string());

export const integrationConnectionCheckSchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("command"),
    command: commandSchema,
  }),
  z.object({
    kind: z.literal("http"),
    urlField: z.string().min(1),
    path: z.string().startsWith("/").optional(),
  }),
  z.object({
    kind: z.literal("http-secret"),
    url: httpsUrlSchema.refine((value) => {
      const url = new URL(value);

      return url.port === "" && url.username === "" && url.password === "";
    }, "use an https:// URL without a port or credentials"),
    secretKey: secretKeySchema,
  }),
]);
export type IntegrationConnectionCheck = z.infer<typeof integrationConnectionCheckSchema>;

export const CONFIG_PLACEHOLDER_PATTERN = /\{\{([A-Za-z0-9_-]+)\}\}/g;

export const integrationCliSchema = z.object({
  binary: z.string().regex(/^[A-Za-z0-9._-]+$/),
  install: z
    .object({
      description: z.string().min(1),
      command: commandSchema,
    })
    .optional(),
  auth: z
    .object({
      checkCommand: commandSchema.optional(),
      loginCommand: commandSchema,
    })
    .optional(),
});
export type IntegrationCli = z.infer<typeof integrationCliSchema>;
export type IntegrationCliInstall = NonNullable<IntegrationCli["install"]>;
export type IntegrationCliAuth = NonNullable<IntegrationCli["auth"]>;

export const integrationKindSchema = z.enum(["skill", "module"]);
export type IntegrationKind = z.infer<typeof integrationKindSchema>;

export const integrationSchema = z
  .strictObject({
    id: integrationIdSchema,
    kind: integrationKindSchema,
    name: z.string().min(1),
    description: z.string().trim().min(1).max(300).optional(),
    secrets: z.array(integrationSecretSchema).default([]),
    cli: integrationCliSchema.optional(),
    configFields: z.array(integrationConfigFieldSchema).default([]),
    connectionCheck: integrationConnectionCheckSchema.optional(),
    setupNote: z.string().min(1).optional(),
  })
  .superRefine((integration, ctx) => {
    const configKeys = new Set(integration.configFields.map((field) => field.key));

    for (const [index, secret] of integration.secrets.entries()) {
      if (secret.kind !== "prompt-domain" || secret.fromConfigUrl === undefined) {
        continue;
      }

      if (
        secret.fromConfigUrl.integrationId !== integration.id ||
        !configKeys.has(secret.fromConfigUrl.key)
      ) {
        ctx.addIssue({
          code: "custom",
          path: ["secrets", index, "fromConfigUrl"],
          message: "must name one of this integration's config fields",
        });
      }
    }

    const check = integration.connectionCheck;

    if (check?.kind === "http") {
      const urlField = integration.configFields.find((field) => field.key === check.urlField);

      if (urlField === undefined || urlField.kind !== "url") {
        ctx.addIssue({
          code: "custom",
          path: ["connectionCheck", "urlField"],
          message: 'must name one of this integration\'s "url" config fields',
        });
      }
    } else if (check?.kind === "http-secret") {
      const secret = integration.secrets.find((item) => item.key === check.secretKey);

      if (secret === undefined || secret.kind === "prompt-domain") {
        ctx.addIssue({
          code: "custom",
          path: ["connectionCheck", "secretKey"],
          message: 'must name one of this integration\'s "fixed" or "oauth" secrets',
        });
      } else {
        const domains = secret.kind === "fixed" ? secret.binding.domains : secret.domains;

        if (!matchesPinnedDomain(new URL(check.url).hostname, domains)) {
          ctx.addIssue({
            code: "custom",
            path: ["connectionCheck", "url"],
            message: `host must match one of ${check.secretKey}'s domains: ${domains.join(", ")}`,
          });
        }
      }
    } else if (check?.kind === "command") {
      for (const [index, arg] of check.command.entries()) {
        for (const match of arg.matchAll(CONFIG_PLACEHOLDER_PATTERN)) {
          const key = match[1];

          if (key !== undefined && !configKeys.has(key)) {
            ctx.addIssue({
              code: "custom",
              path: ["connectionCheck", "command", index],
              message: `placeholder "{{${key}}}" must name one of this integration's config fields`,
            });
          }
        }
      }
    }
  });
export type IntegrationInput = z.input<typeof integrationSchema>;
export type Integration = z.infer<typeof integrationSchema>;

export const mcpStarterUrlSchema = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("fixed"), url: mcpServerUrlSchema }),
  z.strictObject({
    kind: z.literal("prompt"),
    prompt: z.string().min(1),
    placeholder: z.string().min(1),
  }),
]);
export type McpStarterUrl = z.infer<typeof mcpStarterUrlSchema>;

export const mcpStarterSchema = z.strictObject({
  kind: z.literal("mcp"),
  id: entryNameSchema,
  name: z.string().min(1),
  url: mcpStarterUrlSchema,
  server: mcpServerSchema.omit({ url: true }),
  setupNote: z.string().min(1).optional(),
});
export type McpStarter = z.infer<typeof mcpStarterSchema>;
export type McpStarterInput = z.input<typeof mcpStarterSchema>;

export const MCP_STARTER_URL_KEY = "url";

export function resolveMcpStarterServer(
  starter: McpStarter,
  config: Readonly<Record<string, string>>,
): { ok: true; server: McpServer } | { ok: false; errors: Record<string, string> } {
  if (starter.url.kind === "fixed") {
    return { ok: true, server: { ...starter.server, url: starter.url.url } };
  }

  const url = mcpServerUrlSchema.safeParse(config[MCP_STARTER_URL_KEY]?.trim() ?? "");

  return url.success
    ? { ok: true, server: { ...starter.server, url: url.data } }
    : {
        ok: false,
        errors: { [MCP_STARTER_URL_KEY]: url.error.issues[0]?.message ?? "Enter an https:// URL" },
      };
}

/** A template Tetherbox ships. Adding one creates that integration or MCP server on the VM. */
export type Starter = Integration | McpStarter;

export function starterConfigKeys(
  starter: Pick<Integration, "kind" | "configFields"> | Pick<McpStarter, "kind" | "url">,
): string[] {
  if (starter.kind === "mcp") {
    return starter.url.kind === "prompt" ? [MCP_STARTER_URL_KEY] : [];
  }

  return starter.configFields.map(({ key }) => key);
}

export const installStarterInputSchema = z.object({
  config: z.record(z.string(), z.string()).default({}),
});
export type InstallStarterInput = z.infer<typeof installStarterInputSchema>;

export type IntegrationConfigParse =
  | { ok: true; values: Record<string, string> }
  | { ok: false; errors: Record<string, string> };

/** Validates raw values for an integration's config fields. Errors are keyed by field key. */
export function parseIntegrationConfig(
  integration: Pick<Integration, "configFields">,
  raw: Readonly<Record<string, string>>,
): IntegrationConfigParse {
  const values: Record<string, string> = {};
  const errors: Record<string, string> = {};

  for (const field of integration.configFields) {
    const parsed = integrationConfigFieldSchemas[field.kind].safeParse(raw[field.key] ?? "");

    if (parsed.success) {
      values[field.key] = parsed.data;
    } else {
      errors[field.key] = parsed.error.issues[0]?.message ?? "Invalid value";
    }
  }

  return Object.keys(errors).length > 0 ? { ok: false, errors } : { ok: true, values };
}

export function integrationFromManifestSchema(id: string, kind: IntegrationKind) {
  return z.preprocess((manifest, ctx) => {
    if (typeof manifest !== "object" || manifest === null) {
      return manifest;
    }

    if ("id" in manifest || "kind" in manifest) {
      ctx.issues.push({
        code: "custom",
        message: "remove id and kind; they come from the directory path",
        input: manifest,
      });
    }

    return { ...manifest, id, kind };
  }, integrationSchema);
}

export const integrationKindDirs = {
  skill: integrationsLayout.skillsDir,
  module: integrationsLayout.modulesDir,
} as const satisfies Record<IntegrationKind, string>;

export function integrationPath(integration: Pick<Integration, "id" | "kind">) {
  return `${integrationKindDirs[integration.kind]}/${integration.id}` as const;
}

export function mcpServerPath(name: string) {
  return `${integrationsLayout.mcpDir}/${name}.json` as const;
}

export function integrationEntryPath(ref: IntegrationRef): string {
  return ref.kind === "mcp" ? mcpServerPath(ref.name) : integrationPath(ref);
}

export const integrationConfigSchema = z.record(
  z.string().min(1),
  z.record(z.string().min(1), z.string().min(1)),
);
export type IntegrationConfig = z.infer<typeof integrationConfigSchema>;

export type IntegrationId = z.infer<typeof integrationIdSchema>;

export const integrationRefSchema = z.discriminatedUnion("kind", [
  z.strictObject({ kind: integrationKindSchema, id: integrationIdSchema }),
  z.strictObject({ kind: z.literal("mcp"), name: entryNameSchema }),
]);
export type IntegrationRef = z.infer<typeof integrationRefSchema>;
export type FileIntegrationRef = Exclude<IntegrationRef, { kind: "mcp" }>;

export const REQUEST_SETUP_TOOL_NAME = "request_setup";
export const requestSetupArgsSchema = z.strictObject({
  ref: integrationRefSchema,
  reason: z.string().min(1).max(500),
});
export type RequestSetupArgs = z.infer<typeof requestSetupArgsSchema>;

export const REMOVE_INTEGRATION_TOOL_NAME = "remove_integration";
export const removeIntegrationArgsSchema = z.strictObject({
  ref: integrationRefSchema,
  reason: z.string().min(1).max(500),
});
export type RemoveIntegrationArgs = z.infer<typeof removeIntegrationArgsSchema>;

export const integrationKeySchema = z.union([
  z.templateLiteral([integrationKindSchema, "/", integrationIdSchema]),
  z.templateLiteral(["mcp/", entryNameSchema]),
]);
export type IntegrationKey = z.infer<typeof integrationKeySchema>;

export function starterRef(
  starter: Pick<Integration, "kind" | "id"> | Pick<McpStarter, "kind" | "id">,
): IntegrationRef {
  return starter.kind === "mcp"
    ? { kind: "mcp", name: starter.id }
    : { kind: starter.kind, id: starter.id };
}

/**
 * The stored secret and sign-in keys an integration owns: the secrets its manifest declares, or an
 * MCP server's sign-in or API key and its OAuth app's client credentials.
 */
export function ownedSecretKeys(
  owner:
    | { kind: "mcp"; name: EntryName }
    | { kind: IntegrationKind; secrets: readonly IntegrationSecret[] },
): SecretKey[] {
  if (owner.kind === "mcp") {
    const { clientId, clientSecret } = mcpClientSecretKeys(owner.name);

    return [mcpSecretKey(owner.name), clientId, clientSecret];
  }

  return owner.secrets.flatMap((secret) => {
    if (secret.kind !== "oauth") {
      return [secret.key];
    }

    const { clientId, clientSecret } = oauthClientSecretKeys(secret.key);

    return [secret.key, clientId, clientSecret];
  });
}

export function integrationKey(ref: IntegrationRef): IntegrationKey {
  return ref.kind === "mcp" ? `mcp/${ref.name}` : `${ref.kind}/${ref.id}`;
}

export function integrationPagePath(ref: IntegrationRef): string {
  return `/integrations/${integrationKey(ref)}`;
}
