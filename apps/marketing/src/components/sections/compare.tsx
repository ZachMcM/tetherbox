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
      Tetherbox:
        "A Linux VM you own. The core fits in 1 GB of RAM, and coding runs on your workstation.",
      OpenClaw: "Your own hardware, with no hosted service in the middle.",
      "Hermes Agent":
        "Your machine, a VPS, or a GPU cluster, with local, Docker, SSH, or cloud sandbox backends.",
      "Grok Bot": "xAI's cloud. Your bots share a cloud computer xAI runs.",
    },
  },
  {
    label: "Your API keys",
    cells: {
      Tetherbox:
        "Held by a separate daemon that adds them to requests for their pinned hosts. CLI logins are readable by turns.",
      OpenClaw:
        "Files under ~/.openclaw. Its docs say any process with filesystem access can read them, and tools run on the host unless you set up sandboxing.",
      "Hermes Agent":
        "~/.hermes/.env. File tools block credential paths, but its docs say the terminal tool can still read them.",
      "Grok Bot": "Bots sign in to your tools from xAI's cloud computer.",
    },
  },
  {
    label: "Extending it",
    cells: {
      Tetherbox: "Skills, TypeScript modules, and remote MCP servers, as plain files on your VM.",
      OpenClaw: "Skills, plugins, and the ClawHub marketplace.",
      "Hermes Agent": "Skills the agent writes and refines on its own, plus MCP servers.",
      "Grok Bot": "Tools and skills on your account, and routines on a schedule or event.",
    },
  },
  {
    label: "Where you chat",
    cells: {
      Tetherbox: "Its web app on your tailnet, Telegram, and iMessage or SMS through Sendblue.",
      OpenClaw: "WhatsApp, iMessage, Signal, Slack, Telegram, Discord, and more.",
      "Hermes Agent": "Telegram, Discord, Slack, WhatsApp, Signal, SMS, email, and more.",
      "Grok Bot": "Its phone and desktop apps, group chats, and X.",
    },
  },
  {
    label: "Cost",
    cells: {
      Tetherbox: "Free under MIT. You pay for the VM and your model.",
      OpenClaw: "Free under MIT. You pay for hosting and your model.",
      "Hermes Agent": "Free under MIT. You pay for hosting and your model.",
      "Grok Bot": "In beta with SuperGrok and Cursor plans, with separate usage.",
    },
  },
];

const fits = [
  {
    title: "Pick Tetherbox if",
    body: "you want an assistant watching GitHub, CI, and your tickets that hands coding work to the tools you already use, on a small VM, with stored keys the agent can't read.",
  },
  {
    title: "Pick OpenClaw or Hermes if",
    body: "you want to chat from WhatsApp, Discord, or Signal, run tools on the same machine, or start from a large catalog of community skills.",
  },
  {
    title: "Pick Grok Bot if",
    body: "you want a hosted assistant with no server to run.",
  },
];

const sources = [
  { label: "OpenClaw security", href: "https://docs.openclaw.ai/security" },
  {
    label: "OpenClaw secrets and storage",
    href: "https://docs.openclaw.ai/gateway/security/secrets-and-storage",
  },
  { label: "Hermes Agent docs", href: "https://hermes-agent.nousresearch.com/docs" },
  { label: "Introducing Grok Bot", href: "https://grok.com/news/introducing-grok-bot" },
  { label: "Designing Grok Bot", href: "https://grok.com/news/designing-grok-bot" },
];

export function Compare() {
  return (
    <section id="compare" className="border-b border-border py-24 sm:py-32">
      <Container>
        <SectionHeading eyebrow="How it compares" title="A smaller agent, on purpose.">
          OpenClaw and Hermes are open source and run on hardware you control. Grok Bot is hosted by
          xAI. OpenClaw and Hermes do more out of the box. Tetherbox keeps the core small and keeps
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
