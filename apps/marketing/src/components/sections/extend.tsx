import { McpFigure, MemoryFigure, ModuleFigure, SkillFigure } from "../figures";
import { Container, FeatureCard, SectionHeading } from "../section";

export function Extend() {
  return (
    <section className="border-b border-border py-24 sm:py-32">
      <Container>
        <SectionHeading eyebrow="Grows with you" title="Small core, plain files, room to grow.">
          The core stays small enough for a 1 GB RAM VPS. Integrations are plain files that call
          remote APIs or your workstation, and the agent can write new ones when you ask.
        </SectionHeading>
        <div className="mt-16 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <FeatureCard
            title="Skills and CLIs"
            description="Wrap a small headless CLI in a Markdown skill. Its login sits where turns can read it. Starters cover Orca and Rex."
            figure={<SkillFigure />}
          />
          <FeatureCard
            title="TypeScript modules"
            description="Zero-install clients for HTTP APIs, including Cursor and remote OpenCode servers. Secrets stay behind the proxy."
            figure={<ModuleFigure />}
          />
          <FeatureCard
            title="Remote MCP servers"
            description="Point a bot at a hosted MCP server. The daemon handles the OAuth sign-in and keeps the token."
            figure={<McpFigure />}
          />
          <FeatureCard
            title="Memory in Markdown"
            description="Each bot keeps a short MEMORY.md that loads into every turn, plus a folder for detail."
            figure={<MemoryFigure />}
          />
        </div>
        <p className="mt-8 text-sm text-muted-foreground">
          Bring your own model: Anthropic, OpenAI, Codex, Google, OpenRouter, OpenCode, xAI, or
          GitHub Copilot, with an API key or a subscription login.
        </p>
      </Container>
    </section>
  );
}
