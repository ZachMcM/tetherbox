import { cn } from "@tetherbox/ui/lib/utils";
import { Container, SectionHeading, WindowCard } from "../section";

interface TreeLine {
  depth: number;
  name: string;
  highlight?: boolean;
}

const tree: TreeLine[] = [
  { depth: 0, name: "integrations/" },
  { depth: 1, name: "skills/" },
  { depth: 2, name: "gh/SKILL.md", highlight: true },
  { depth: 2, name: "claude/SKILL.md" },
  { depth: 1, name: "modules/" },
  { depth: 2, name: "linear/index.ts", highlight: true },
  { depth: 1, name: "mcp/" },
  { depth: 2, name: "notion.json", highlight: true },
  { depth: 0, name: "profiles/" },
  { depth: 1, name: "work/" },
  { depth: 2, name: "MEMORY.md", highlight: true },
  { depth: 2, name: "memory/" },
  { depth: 2, name: "cron/weekday-brief.json", highlight: true },
  { depth: 2, name: "webhooks/github.json" },
];

const notes = [
  {
    path: "skills/gh/SKILL.md",
    title: "Skills",
    body: "Markdown that teaches the agent a headless CLI. Starters cover gh, Claude Code, OpenCode, and more.",
  },
  {
    path: "modules/linear/index.ts",
    title: "TypeScript modules",
    body: "For HTTP APIs. Calls go through Tetherbox, so the key never reaches the agent.",
  },
  {
    path: "mcp/notion.json",
    title: "Remote MCP servers",
    body: "Point at a hosted MCP server. Tetherbox handles the OAuth sign-in.",
  },
  {
    path: "work/MEMORY.md",
    title: "Memory and jobs",
    body: "A short MEMORY.md loads into every turn. Cron jobs and webhooks sit next to it as JSON.",
  },
];

export function Extend() {
  return (
    <section className="border-b border-border py-24 sm:py-32">
      <Container>
        <SectionHeading eyebrow="Grows with you" title="Small core, plain files, room to grow.">
          Everything you add is a file on your VM that you can read and edit. Ask the agent for a
          new skill or job and it writes the file for you.
        </SectionHeading>
        <div className="mt-16 grid gap-10 md:grid-cols-[1fr_1fr] md:gap-16">
          <WindowCard>
            <ul className="py-4 font-mono text-[13px] leading-7">
              {tree.map((line) => (
                <li
                  key={`${line.depth}-${line.name}`}
                  style={{ paddingLeft: `${1.25 + line.depth * 1.25}rem` }}
                  className={cn(
                    "pr-4",
                    line.highlight === true
                      ? "bg-foreground/[0.04] text-foreground"
                      : "text-muted-foreground",
                  )}
                >
                  {line.name}
                </li>
              ))}
            </ul>
          </WindowCard>
          <dl className="grid content-center gap-8">
            {notes.map((note) => (
              <div key={note.path}>
                <dt className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                  <span className="text-base font-medium">{note.title}</span>
                  <code className="font-mono text-xs text-muted-foreground">{note.path}</code>
                </dt>
                <dd className="mt-1.5 text-[15px] leading-relaxed text-muted-foreground">
                  {note.body}
                </dd>
              </div>
            ))}
          </dl>
        </div>
        <p className="mt-12 text-sm text-muted-foreground">
          Bring your own model: Anthropic, OpenAI, Codex, Google, OpenRouter, OpenCode, xAI, or
          GitHub Copilot, with an API key or a subscription login.
        </p>
      </Container>
    </section>
  );
}
