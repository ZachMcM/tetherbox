import { fileURLToPath } from "node:url";
import {
  integrationSchema,
  mcpStarterSchema,
  type IntegrationCliInstall,
  type IntegrationInput,
  type McpStarterInput,
  type SecretInjection,
  type Starter,
} from "@tetherbox/core";
import { REX_INSTALL_SCRIPT } from "./install-rex.ts";

type IntegrationSecretInput = NonNullable<IntegrationInput["secrets"]>[number];

function proxySecret(
  key: string,
  domains: [string, ...string[]],
  inject: SecretInjection = { kind: "bearer" },
): IntegrationSecretInput {
  return { kind: "fixed", key, binding: { kind: "proxy", domains, inject } };
}

type PromptDomainSecretInput = Extract<IntegrationSecretInput, { kind: "prompt-domain" }>;

function promptDomainProxySecret(
  input: Omit<PromptDomainSecretInput, "kind" | "inject"> & { inject?: SecretInjection },
): IntegrationSecretInput {
  return { kind: "prompt-domain", inject: { kind: "bearer" }, ...input };
}

function npmUserInstall(packageName: string): IntegrationCliInstall {
  return {
    description: `Install ${packageName} into ~/.local`,
    command: ["sh", "-c", `npm install -g --prefix "$HOME/.local" ${packageName}`],
  };
}

const GH_USER_INSTALL_SCRIPT = [
  "set -eu",
  'mkdir -p "$HOME/.local/bin"',
  'OS=$(uname -s | tr "[:upper:]" "[:lower:]")',
  "ARCH=$(uname -m)",
  'case "$ARCH" in x86_64|amd64) ARCH="amd64" ;; aarch64|arm64) ARCH="arm64" ;; *) echo "Unsupported arch: $ARCH" >&2; exit 1 ;; esac',
  'case "$OS" in linux) EXT="tar.gz" ;; darwin) OS="macOS"; EXT="zip" ;; *) echo "Unsupported OS: $OS" >&2; exit 1 ;; esac',
  'TAG=$(curl -fsSL https://api.github.com/repos/cli/cli/releases/latest | sed -n \'s/.*"tag_name"[[:space:]]*:[[:space:]]*"\\([^"]*\\)".*/\\1/p\' | head -n 1)',
  'VER="${TAG#v}"',
  "TMP=$(mktemp -d)",
  "trap 'rm -rf \"$TMP\"' EXIT",
  'URL="https://github.com/cli/cli/releases/download/${TAG}/gh_${VER}_${OS}_${ARCH}.${EXT}"',
  'curl -fsSL "$URL" -o "$TMP/gh.${EXT}"',
  'if [ "$EXT" = "tar.gz" ]; then tar -xzf "$TMP/gh.tar.gz" -C "$TMP"; else unzip -q "$TMP/gh.zip" -d "$TMP"; fi',
  'install -m 0755 "$TMP/gh_${VER}_${OS}_${ARCH}/bin/gh" "$HOME/.local/bin/gh"',
].join("; ");

export const templatesDir = fileURLToPath(new URL("../templates", import.meta.url));

const integrationStarterInputs = [
  {
    kind: "skill",
    id: "gh",
    name: "GitHub CLI",
    cli: {
      binary: "gh",
      install: {
        description: "Download GitHub CLI into ~/.local/bin",
        command: ["sh", "-c", GH_USER_INSTALL_SCRIPT],
      },
      auth: {
        checkCommand: ["gh", "auth", "status"],
        configPaths: [".config/gh"],
        loginCommand: [
          "gh",
          "auth",
          "login",
          "--hostname",
          "github.com",
          "--web",
          "--git-protocol",
          "https",
        ],
      },
    },
  },
  {
    kind: "skill",
    id: "orca",
    name: "Orca",
    configFields: [
      {
        key: "target",
        kind: "string",
        prompt:
          "Orca workstation SSH target (Tailscale MagicDNS host from `tailscale status` or user@host)",
        placeholder: "workstation.tailnet.ts.net",
      },
    ],
    connectionCheck: {
      kind: "command",
      command: [
        "ssh",
        "-o",
        "BatchMode=yes",
        "-o",
        "ConnectTimeout=5",
        "--",
        "{{target}}",
        'PATH="$HOME/.local/bin:/opt/homebrew/bin:/usr/local/bin:$PATH" orca worktree list --json',
      ],
    },
    setupNote:
      "Keep either the Orca desktop app or `orca serve` running on your workstation, and ensure `tetherbox-agent` on the VM can SSH into it over Tailscale.",
  },
  {
    kind: "skill",
    id: "rex",
    name: "Rex",
    cli: {
      binary: "rex",
      install: {
        description: "Install the Rex remote client into ~/.local/bin",
        command: ["node", "--input-type=module", "-e", REX_INSTALL_SCRIPT],
      },
    },
    configFields: [
      {
        key: "target",
        kind: "string",
        prompt:
          "Rex remote target (Tailscale MagicDNS host from `tailscale status` or ssh://user@host)",
        placeholder: "workstation.tailnet.ts.net",
      },
    ],
    connectionCheck: {
      kind: "command",
      command: ["rex", "-S", "{{target}}", "ls", "--json"],
    },
  },
  {
    kind: "skill",
    id: "paseo",
    name: "Paseo",
    cli: {
      binary: "paseo",
      install: npmUserInstall("@getpaseo/cli"),
      auth: {
        loginCommand: ["paseo", "hub", "login"],
      },
    },
    configFields: [
      {
        key: "host",
        kind: "host-port",
        prompt: "Paseo daemon host:port (Tailscale MagicDNS host from `tailscale status`)",
        placeholder: "workstation.tailnet.ts.net:6767",
      },
    ],
    connectionCheck: {
      kind: "command",
      command: ["paseo", "--host", "{{host}}", "ls"],
    },
  },
  {
    kind: "skill",
    id: "opencode",
    name: "OpenCode",
    cli: {
      binary: "opencode",
      install: npmUserInstall("opencode-ai"),
    },
    configFields: [
      {
        key: "serverUrl",
        kind: "url",
        prompt: "OpenCode server URL (Tailscale MagicDNS host from `tailscale status`)",
        placeholder: "http://workstation.tailnet.ts.net:4096",
      },
    ],
    connectionCheck: {
      kind: "http",
      urlField: "serverUrl",
    },
    setupNote:
      "Keep `opencode serve` running on your workstation over Tailscale (for example via launchd on macOS or systemd --user on Linux) so Tetherbox can reach it.",
  },
  {
    kind: "skill",
    id: "claude",
    name: "Claude Code",
    cli: {
      binary: "claude",
      install: npmUserInstall("@anthropic-ai/claude-code"),
      auth: {
        checkCommand: ["claude", "auth", "status"],
        loginCommand: ["claude", "auth", "login"],
        configPaths: [".claude.json", ".claude/.credentials.json"],
      },
    },
  },
  {
    kind: "module",
    id: "t3code",
    name: "T3 Code",
    configFields: [
      {
        key: "endpointUrl",
        kind: "url",
        prompt: "T3 Code /mcp endpoint URL (from 'Use T3 Code in another app (MCP)')",
        placeholder: "https://<environment-host>/mcp",
      },
    ],
    connectionCheck: {
      kind: "http",
      urlField: "endpointUrl",
    },
    secrets: [
      promptDomainProxySecret({
        key: "T3CODE_TOKEN",
        domainPrompt: "Hostname for your T3 Code /mcp endpoint",
        domainPlaceholder: "<environment-host>",
        fromConfigUrl: { integrationId: "t3code", key: "endpointUrl" },
      }),
    ],
  },
  {
    kind: "module",
    id: "cursor",
    name: "Cursor",
    secrets: [proxySecret("CURSOR_API_KEY", ["api.cursor.com"])],
  },
  {
    kind: "module",
    id: "gcal",
    name: "Google Calendar",
    oauthPreset: "gcal",
  },
  {
    kind: "module",
    id: "gdrive",
    name: "Google Drive",
    oauthPreset: "gdrive",
  },
  {
    kind: "module",
    id: "gmail",
    name: "Gmail",
    oauthPreset: "gmail",
  },
] satisfies IntegrationInput[];

const mcpStarterInputs = [
  {
    kind: "mcp",
    id: "linear",
    name: "Linear",
    server: {
      url: "https://mcp.linear.app/mcp",
      description: "Linear issues, projects, cycles, and comments",
    },
  },
  {
    kind: "mcp",
    id: "notion",
    name: "Notion",
    server: {
      url: "https://mcp.notion.com/mcp",
      description: "Search, read, create, and update Notion pages and databases",
    },
  },
  {
    kind: "mcp",
    id: "sentry",
    name: "Sentry",
    server: {
      url: "https://mcp.sentry.dev/mcp",
      description: "Sentry issues, events, traces, releases, and Seer analysis",
    },
  },
  {
    kind: "mcp",
    id: "slack",
    name: "Slack",
    server: {
      url: "https://mcp.slack.com/mcp",
      description: "Search and read Slack messages, channels, and users, and send messages",
      auth: { kind: "oauth-client" },
    },
    setupNote:
      "Slack's MCP server needs a Slack app you create with MCP enabled. Add Tetherbox's redirect URI to the app's OAuth settings, then paste its client ID and secret.",
  },
  {
    kind: "mcp",
    id: "devin",
    name: "Devin",
    server: {
      url: "https://mcp.devin.ai/mcp",
      description: "Devin sessions, playbooks, knowledge, and repository docs",
      auth: { kind: "api-key" },
    },
    setupNote:
      "Use an org-scoped Devin service user API key (it starts with cog_). Personal and enterprise keys also need an organization header, which Tetherbox does not send.",
  },
  {
    kind: "mcp",
    id: "jira",
    name: "Jira",
    server: {
      url: "https://mcp.atlassian.com/v1/mcp",
      description: "Jira issues and Confluence pages through Atlassian Rovo",
    },
  },
] satisfies McpStarterInput[];

export const starters: readonly Starter[] = [
  ...integrationStarterInputs.map((starter) => integrationSchema.parse(starter)),
  ...mcpStarterInputs.map((starter) => mcpStarterSchema.parse(starter)),
];

const startersById = new Map<string, Starter>(starters.map((starter) => [starter.id, starter]));

export function getStarter(id: string): Starter | undefined {
  return startersById.get(id);
}
