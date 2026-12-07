import { Container, SectionHeading } from "../section";

const products = ["Tetherbox", "OpenClaw", "Hermes Agent", "Grok Bot"] as const;

interface Row {
  label: string;
  cells: Record<(typeof products)[number], string>;
}

const rows: Row[] = [
  {
    label: "Where it runs",
    cells: {
      Tetherbox: "Your VPS, with 1 GB RAM. No local browser or coding tools on the box.",
      OpenClaw:
        "Your machine or server. A gateway with channel bridges and optional browser control.",
      "Hermes Agent":
        "Your laptop, a VPS, a GPU cluster, or serverless. Terminal backends include local, Docker, SSH, and Modal.",
      "Grok Bot":
        "Hosted only. Every bot on your account shares one cloud computer with a browser and terminal.",
    },
  },
  {
    label: "Your API keys",
    cells: {
      Tetherbox:
        "API keys and OAuth tokens stay in a separate daemon that adds them to requests for their pinned hosts. CLI logins such as gh are readable by turns.",
      OpenClaw:
        "Stored under ~/.openclaw with 700/600 permissions, with SecretRef providers for some fields. File tools can reach that directory unless restricted. Optional Docker or Podman tool sandbox. No credential-injection proxy.",
      "Hermes Agent":
        "Stored in ~/.hermes/.env. Terminal subprocesses get a cleaned environment, and container backends get no host variables by default.",
      "Grok Bot":
        "Logins fill in from Vault, 1Password, or a secure form. API keys go in a secure card and aren't shown to the model.",
    },
  },
  {
    label: "Extending it",
    cells: {
      Tetherbox: "Skills, TypeScript modules, and remote MCP servers, as plain files on your VM.",
      OpenClaw: "Skills, including a public registry anyone can publish to.",
      "Hermes Agent": "Skills the agent writes and refines on its own, plus MCP servers.",
      "Grok Bot":
        "Connectors, skills saved from a task you walk through, custom MCP or API tools, and routines on schedules or app events.",
    },
  },
  {
    label: "Where you chat",
    cells: {
      Tetherbox: "Its web app on your tailnet, Telegram, and iMessage or SMS through Sendblue.",
      OpenClaw: "WhatsApp, Telegram, Slack, iMessage, and dozens more.",
      "Hermes Agent": "Terminal, Telegram, Discord, Slack, WhatsApp, Signal, and more.",
      "Grok Bot": "Desktop, mobile, voice, Slack, and X.",
    },
  },
  {
    label: "Cost",
    cells: {
      Tetherbox: "Free and open source. You pay for the VPS and your model.",
      OpenClaw: "Free and open source. You pay for hosting and your model.",
      "Hermes Agent": "Free and open source. You pay for hosting and your model.",
      "Grok Bot": "Included in X Premium, Super, and Ultra.",
    },
  },
];

const fits = [
  {
    title: "Pick Tetherbox if",
    body: "you want a small agent on a 1 GB RAM VPS that hands coding work to the tools you already use, separate bots for work and personal, and stored keys the agent can't read.",
  },
  {
    title: "Pick OpenClaw or Hermes if",
    body: "you want to talk to it from WhatsApp, Discord, or Signal, or you'd rather start from a large catalog of community skills.",
  },
  {
    title: "Pick Grok Bot if",
    body: "you want a hosted assistant with a cloud browser and no server to run.",
  },
];

const sources = [
  { label: "OpenClaw security", href: "https://docs.openclaw.ai/security" },
  {
    label: "OpenClaw secrets and storage",
    href: "https://docs.openclaw.ai/gateway/security/secrets-and-storage",
  },
  {
    label: "Hermes Agent README",
    href: "https://github.com/NousResearch/hermes-agent/blob/main/README.md",
  },
  {
    label: "Hermes Agent security",
    href: "https://hermes-agent.nousresearch.com/docs/user-guide/security/",
  },
  { label: "Grok Bot overview", href: "https://docs.grok.com/grok-bot/overview" },
  {
    label: "Grok Bot security",
    href: "https://docs.grok.com/grok-bot/approvals-security-and-privacy",
  },
];

export function Compare() {
  return (
    <section id="compare" className="border-b border-border py-24 sm:py-32">
      <Container>
        <SectionHeading
          eyebrow="How it compares"
          title="Smaller than OpenClaw and Hermes, on purpose."
        >
          OpenClaw and Hermes are open source and run on hardware you control. Grok Bot is hosted.
          OpenClaw and Hermes do more out of the box. Tetherbox keeps the core small and keeps
          stored keys away from the agent.
        </SectionHeading>
        <div className="mt-16 overflow-hidden rounded-xl ring-1 ring-foreground/10">
          <div className="hidden grid-cols-[10rem_repeat(4,1fr)] border-b border-border bg-muted/40 lg:grid">
            <span />
            {products.map((product) => (
              <span
                key={product}
                className={
                  product === "Tetherbox"
                    ? "px-5 py-3 text-sm font-medium"
                    : "px-5 py-3 text-sm text-muted-foreground"
                }
              >
                {product}
              </span>
            ))}
          </div>
          {rows.map((row) => (
            <div
              key={row.label}
              className="grid border-b border-border last:border-b-0 lg:grid-cols-[10rem_repeat(4,1fr)]"
            >
              <p className="px-5 pt-5 font-mono text-[11px] tracking-[0.14em] text-muted-foreground uppercase lg:py-5">
                {row.label}
              </p>
              {products.map((product) => (
                <div
                  key={product}
                  className={
                    product === "Tetherbox"
                      ? "px-5 py-3 text-[15px] leading-relaxed lg:bg-foreground/[0.03] lg:py-5"
                      : "px-5 py-3 text-[15px] leading-relaxed text-muted-foreground last:pb-5 lg:py-5"
                  }
                >
                  <span className="mb-0.5 block text-xs font-medium text-foreground lg:hidden">
                    {product}
                  </span>
                  {row.cells[product]}
                </div>
              ))}
            </div>
          ))}
        </div>
        <p className="mt-4 text-xs leading-relaxed text-muted-foreground">
          Based on each project&apos;s documentation as of December 2026. Sources:{" "}
          {sources.map((source, index) => (
            <span key={source.href}>
              <a
                href={source.href}
                className="underline underline-offset-2 transition-colors hover:text-foreground"
              >
                {source.label}
              </a>
              {index < sources.length - 1 ? ", " : "."}
            </span>
          ))}
        </p>
        <div className="mt-12 grid gap-8 md:grid-cols-3">
          {fits.map((fit) => (
            <p key={fit.title} className="text-[17px] leading-relaxed text-muted-foreground">
              <span className="font-medium text-foreground">{fit.title}</span> {fit.body}
            </p>
          ))}
        </div>
      </Container>
    </section>
  );
}
