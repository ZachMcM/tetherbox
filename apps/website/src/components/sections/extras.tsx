import type { ReactNode } from "react";
import {
  BarChart3Icon,
  FileCode2Icon,
  FileTextIcon,
  FolderIcon,
  GlobeLockIcon,
  LaptopIcon,
  LockIcon,
  PlugIcon,
  RotateCcwIcon,
  ServerIcon,
} from "lucide-react";
import { Container, SectionHeading } from "../section";

function Tile({
  title,
  body,
  icon,
  children,
}: {
  title: string;
  body: string;
  icon: ReactNode;
  children: ReactNode;
}) {
  return (
    <article className="flex flex-col bg-background">
      <div className="relative flex h-[220px] items-center justify-center overflow-hidden border-b border-border dot-grid px-6">
        {children}
      </div>
      <div className="p-6">
        <h3 className="flex items-center gap-2 text-[15px] font-medium">
          <span className="text-muted-foreground">{icon}</span>
          {title}
        </h3>
        <p className="mt-2 text-[14px] leading-relaxed text-muted-foreground">{body}</p>
      </div>
    </article>
  );
}

function BrowserIllustration() {
  return (
    <div className="w-full max-w-[280px] overflow-hidden rounded-lg border border-border bg-card shadow-xl">
      <div className="flex items-center gap-2 border-b border-border px-2.5 py-1.5">
        <LockIcon className="size-3 text-muted-foreground" />
        <span className="truncate rounded bg-background/70 px-2 py-0.5 font-mono text-[10px] text-muted-foreground">
          linear.app/login
        </span>
      </div>
      <div className="space-y-2 p-3.5">
        <p className="text-[11px] font-medium text-foreground/85">Log in to Linear</p>
        <div className="h-6 rounded border border-border bg-background/50" />
        <div className="h-6 rounded border border-border bg-background/50" />
        <div className="flex items-center justify-between pt-1">
          <span className="text-[10px] text-muted-foreground">Agent is waiting</span>
          <span className="rounded-md bg-foreground px-2 py-1 text-[10px] font-medium text-background">
            I&apos;m signed in
          </span>
        </div>
      </div>
    </div>
  );
}

const extensionFiles: { name: string; depth: number; folder?: boolean; tag?: string }[] = [
  { name: "integrations", depth: 0, folder: true },
  { name: "config.json", depth: 1 },
  { name: "skills/gh", depth: 1, folder: true, tag: "cli" },
  { name: "skills/claude", depth: 1, folder: true, tag: "harness" },
  { name: "modules/cursor", depth: 1, folder: true, tag: "module" },
  { name: "mcp/notion.json", depth: 1, tag: "mcp" },
];

function ExtensionsIllustration() {
  return (
    <ul className="w-full max-w-[260px] space-y-1 rounded-lg border border-border bg-card p-3 font-mono text-[11px] shadow-xl">
      {extensionFiles.map((file) => (
        <li
          key={file.name}
          className="flex items-center gap-2 text-foreground/75"
          style={{ paddingLeft: `${file.depth * 14}px` }}
        >
          {file.folder === true ? (
            <FolderIcon className="size-3 shrink-0 text-muted-foreground" />
          ) : (
            <FileCode2Icon className="size-3 shrink-0 text-muted-foreground" />
          )}
          {file.name}
          {file.tag !== undefined && (
            <span className="ml-auto rounded border border-border px-1 text-[9px] text-muted-foreground">
              {file.tag}
            </span>
          )}
        </li>
      ))}
    </ul>
  );
}

function TailnetIllustration() {
  return (
    <div className="flex w-full max-w-[300px] flex-col items-center gap-4">
      <div className="flex w-full items-center">
        <span className="grid size-12 place-items-center rounded-xl border border-border bg-card">
          <LaptopIcon className="size-5 text-foreground/70" />
        </span>
        <span className="relative mx-2 h-px flex-1 border-t border-dashed border-foreground/25">
          <span
            className="animate-travel absolute -top-[3.5px] left-0 size-1.5 rounded-full bg-[var(--buddy-lime)]"
            style={{ offsetPath: 'path("M0 0 L170 0")' }}
          />
        </span>
        <span className="grid size-12 place-items-center rounded-xl border border-border bg-card">
          <ServerIcon className="size-5 text-foreground/70" />
        </span>
      </div>
      <span className="flex items-center gap-2 rounded-md border border-border bg-card px-2.5 py-1.5 font-mono text-[10.5px] text-foreground/75">
        <LockIcon className="size-3 text-[var(--buddy-lime)]" />
        https://devbox.tail4f2a.ts.net
      </span>
    </div>
  );
}

function MemoryIllustration() {
  return (
    <div className="w-full max-w-[270px] rounded-lg border border-border bg-card p-3.5 font-mono text-[10.5px] leading-[1.7] text-foreground/70 shadow-xl">
      <p className="text-foreground/90"># Home</p>
      <p>- Flights: aisle seat, no red-eyes.</p>
      <p>- Lisbon trip: Mar 14 to 21.</p>
      <p className="relative">
        - Dentist moved to Apr 2.
        <span className="animate-blink ml-0.5 inline-block h-3 w-[5px] translate-y-0.5 bg-foreground/70" />
      </p>
    </div>
  );
}

function ArtifactIllustration() {
  const bars = [38, 52, 44, 70, 58, 84, 66, 92];

  return (
    <div className="w-full max-w-[270px] rounded-lg border border-border bg-card p-3.5 shadow-xl">
      <p className="text-[11px] font-medium text-foreground/85">p95 checkout latency</p>
      <p className="font-mono text-[10px] text-muted-foreground">artifacts/latency-report.html</p>
      <div className="mt-3 flex h-20 items-end gap-1.5">
        {bars.map((height, index) => (
          <span
            key={index}
            className="flex-1 rounded-sm bg-[var(--buddy-iris)]/60"
            style={{ height: `${height}%` }}
          />
        ))}
      </div>
    </div>
  );
}

function UpdateIllustration() {
  return (
    <div className="w-full max-w-[310px] rounded-lg border border-border bg-card p-3.5 font-mono text-[10px] whitespace-nowrap leading-[1.8] shadow-xl">
      <p className="text-foreground/85">
        <span className="text-muted-foreground">$</span> tetherbox update
      </p>
      <p className="text-muted-foreground">◇ Checking the latest Tetherbox release</p>
      <p className="text-muted-foreground">◇ Applying Tetherbox 0.1.1 on devbox</p>
      <p className="text-[var(--buddy-lime)]">└ The CLI and devbox are on Tetherbox 0.1.1.</p>
    </div>
  );
}

export function Extras() {
  return (
    <section className="border-b border-border py-24 sm:py-32">
      <Container>
        <SectionHeading eyebrow="And the rest" title="Small core, plain files, room to grow.">
          The runtime stays small. Service integrations and coding harnesses live in files you can
          read, edit, and ask the agent to write.
        </SectionHeading>
        <div className="mt-16 grid gap-px overflow-hidden rounded-xl border border-border bg-border sm:grid-cols-2 lg:grid-cols-3">
          <Tile
            icon={<GlobeLockIcon className="size-4" />}
            title="One browser, signed in once"
            body="Every run shares a Chromium on the VM. When a site needs a login, you sign in from the chat and the agent picks up where it stopped."
          >
            <BrowserIllustration />
          </Tile>
          <Tile
            icon={<PlugIcon className="size-4" />}
            title="Skills, CLIs, modules, MCP"
            body="Wrap a CLI as a skill, write a TypeScript module, or connect a remote MCP server. Starters cover gh, Claude Code, OpenCode, Cursor, and more."
          >
            <ExtensionsIllustration />
          </Tile>
          <Tile
            icon={<LockIcon className="size-4" />}
            title="Private on your tailnet"
            body="Tailscale Serve puts the app on HTTPS inside your tailnet. Nothing listens on the public internet unless you pass --funnel for webhooks."
          >
            <TailnetIllustration />
          </Tile>
          <Tile
            icon={<FileTextIcon className="size-4" />}
            title="Memory in Markdown"
            body="Each profile keeps a short MEMORY.md that loads into every turn, plus a memory/ folder for detail. Open it in any editor."
          >
            <MemoryIllustration />
          </Tile>
          <Tile
            icon={<BarChart3Icon className="size-4" />}
            title="Artifacts and inline UI"
            body="Answers can include tables, charts, and status cards. Bigger results become standalone pages that open in a side panel."
          >
            <ArtifactIllustration />
          </Tile>
          <Tile
            icon={<RotateCcwIcon className="size-4" />}
            title="Updates that roll back"
            body="tetherbox update upgrades the CLI and the VM together. If the new service fails its health check, the VM tries to restore the last healthy release."
          >
            <UpdateIllustration />
          </Tile>
        </div>
        <p className="mt-6 text-[13px] text-muted-foreground">
          Bring your own model: Anthropic, OpenAI, Codex, Google, OpenRouter, OpenCode, xAI, or
          GitHub Copilot, with an API key or a subscription login.
        </p>
      </Container>
    </section>
  );
}
