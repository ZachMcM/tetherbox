import { fileURLToPath } from "node:url";
import {
  integrationSchema,
  mcpStarterSchema,
  type IntegrationInput,
  type McpAuth,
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

const GITHUB_SETUP_NOTE =
  "Create a fine-grained personal access token at https://github.com/settings/personal-access-tokens/new. Under Repository access, pick only the repositories the agent should reach. Under Repository permissions, grant Read and write for Issues and Pull requests, and Read-only for Actions, Checks, Commit statuses, and Contents (Metadata is added automatically). Organization repositories may need an owner to approve the token. Tetherbox sends it only to api.github.com, so agent runs never see it.";

const integrationStarterInputs = [
  {
    kind: "module",
    id: "github",
    name: "GitHub",
    description:
      "Recommended. Issues, pull requests, checks, and CI logs with a token agent runs never see",
    secrets: [proxySecret("GITHUB_TOKEN", ["api.github.com"])],
    connectionCheck: {
      kind: "http-secret",
      url: "https://api.github.com/user",
      secretKey: "GITHUB_TOKEN",
    },
    setupNote: GITHUB_SETUP_NOTE,
  },
  {
    kind: "skill",
    id: "gh",
    name: "GitHub CLI",
    description:
      "GitHub through the gh CLI. Its login is readable by agent runs; use the GitHub module to keep the token hidden",
    cli: {
      binary: "gh",
      install: {
        description: "Download GitHub CLI into ~/.local/bin",
        command: ["sh", "-c", GH_USER_INSTALL_SCRIPT],
      },
      auth: {
        checkCommand: ["gh", "auth", "status"],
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
    description: "Dispatch and monitor Orca worktrees and coding agents on your workstation",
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
    description: "Drive terminal sessions and coding agents on your workstation through Rex",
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
    id: "ntfy",
    name: "ntfy",
    description: "Send push notifications to your phone through an ntfy topic",
    configFields: [
      {
        key: "topicUrl",
        kind: "url",
        prompt:
          "ntfy topic URL. Pick a long random topic name, since anyone who knows it can read and send to it.",
        placeholder: "https://ntfy.sh/tetherbox-k3j9x2qp7v",
      },
    ],
    connectionCheck: {
      kind: "http",
      urlField: "topicUrl",
      path: "/json?poll=1",
    },
    setupNote:
      "Install the ntfy app on your phone and subscribe to the same topic. Messages on ntfy.sh are not encrypted, so the agent keeps secrets out of them.",
  },
  {
    kind: "module",
    id: "opencode",
    name: "OpenCode",
    description: "Dispatch and monitor coding sessions on a remote OpenCode server",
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
      path: "/global/health",
    },
    setupNote:
      "Keep `opencode serve` running on your workstation over Tailscale (for example via launchd on macOS or systemd --user on Linux) so Tetherbox can reach it.",
  },
  {
    kind: "module",
    id: "cursor",
    name: "Cursor",
    description: "Launch and monitor Cursor Cloud Agents",
    secrets: [proxySecret("CURSOR_API_KEY", ["api.cursor.com"])],
  },
] satisfies (IntegrationInput & { description: string })[];

const GOOGLE_WORKSPACE_SETUP_NOTE =
  "Google's Workspace MCP servers are in developer preview. In Google Cloud, enable this product's MCP API, then create a Web application OAuth client with \"Use this client for an AI-powered agent\" checked. Add Tetherbox's redirect URI to the client, then paste its client ID and secret.";

function googleWorkspaceAuth(scopes: [string, ...string[]]): McpAuth {
  return {
    kind: "oauth-client",
    scopes,
    authorizationParams: { access_type: "offline", prompt: "consent" },
  };
}

const mcpStarterInputs = [
  {
    kind: "mcp",
    id: "linear",
    name: "Linear",
    url: { kind: "fixed", url: "https://mcp.linear.app/mcp" },
    server: {
      description: "Linear issues, projects, cycles, and comments",
    },
  },
  {
    kind: "mcp",
    id: "notion",
    name: "Notion",
    url: { kind: "fixed", url: "https://mcp.notion.com/mcp" },
    server: {
      description: "Search, read, create, and update Notion pages and databases",
    },
  },
  {
    kind: "mcp",
    id: "sentry",
    name: "Sentry",
    url: { kind: "fixed", url: "https://mcp.sentry.dev/mcp" },
    server: {
      description: "Sentry issues, events, traces, releases, and Seer analysis",
    },
  },
  {
    kind: "mcp",
    id: "slack",
    name: "Slack",
    url: { kind: "fixed", url: "https://mcp.slack.com/mcp" },
    server: {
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
    url: { kind: "fixed", url: "https://mcp.devin.ai/mcp" },
    server: {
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
    url: { kind: "fixed", url: "https://mcp.atlassian.com/v1/mcp" },
    server: {
      description: "Jira issues and Confluence pages through Atlassian Rovo",
    },
  },
  {
    kind: "mcp",
    id: "gmail",
    name: "Gmail",
    url: { kind: "fixed", url: "https://gmailmcp.googleapis.com/mcp/v1" },
    server: {
      description: "Search and read Gmail threads, draft replies, and manage labels",
      auth: googleWorkspaceAuth([
        "https://www.googleapis.com/auth/gmail.readonly",
        "https://www.googleapis.com/auth/gmail.compose",
        "https://www.googleapis.com/auth/gmail.modify",
      ]),
    },
    setupNote: GOOGLE_WORKSPACE_SETUP_NOTE,
  },
  {
    kind: "mcp",
    id: "gcal",
    name: "Google Calendar",
    url: { kind: "fixed", url: "https://calendarmcp.googleapis.com/mcp/v1" },
    server: {
      description: "List and manage Google Calendar events and find free time",
      auth: googleWorkspaceAuth([
        "https://www.googleapis.com/auth/calendar.calendarlist.readonly",
        "https://www.googleapis.com/auth/calendar.events.freebusy",
        "https://www.googleapis.com/auth/calendar.events.readonly",
        "https://www.googleapis.com/auth/calendar.events",
      ]),
    },
    setupNote: GOOGLE_WORKSPACE_SETUP_NOTE,
  },
  {
    kind: "mcp",
    id: "gdrive",
    name: "Google Drive",
    url: { kind: "fixed", url: "https://drivemcp.googleapis.com/mcp/v1" },
    server: {
      description: "Search, read, and upload Google Drive files and manage sharing",
      auth: googleWorkspaceAuth([
        "https://www.googleapis.com/auth/drive.readonly",
        "https://www.googleapis.com/auth/drive.file",
      ]),
    },
    setupNote: GOOGLE_WORKSPACE_SETUP_NOTE,
  },
  {
    kind: "mcp",
    id: "granola",
    name: "Granola",
    url: { kind: "fixed", url: "https://mcp.granola.ai/mcp" },
    server: {
      description: "Search and read Granola meeting notes and transcripts",
    },
    setupNote:
      "Free Granola plans see notes from the last 30 days and can't read transcripts or edit notes. Paid plans unlock both.",
  },
  {
    kind: "mcp",
    id: "t3code",
    name: "T3 Code",
    url: {
      kind: "prompt",
      prompt: "T3 Code /mcp endpoint URL (from 'Use T3 Code in another app (MCP)')",
      placeholder: "https://<environment-host>/mcp",
    },
    server: {
      description: "Tools from a T3 Code environment's /mcp endpoint",
    },
  },
] satisfies (McpStarterInput & { server: { description: string } })[];

export const starters: readonly Starter[] = [
  ...integrationStarterInputs.map((starter) => integrationSchema.parse(starter)),
  ...mcpStarterInputs.map((starter) => mcpStarterSchema.parse(starter)),
];

const startersById = new Map<string, Starter>(starters.map((starter) => [starter.id, starter]));

export function getStarter(id: string): Starter | undefined {
  return startersById.get(id);
}
