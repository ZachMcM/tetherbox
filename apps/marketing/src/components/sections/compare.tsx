import { Container, SectionHeading } from "../section";

const products = ["Tetherbox", "OpenClaw", "Hermes Agent"] as const;

interface Row {
  label: string;
  cells: Record<(typeof products)[number], string>;
}

const rows: Row[] = [
  {
    label: "Your API keys",
    cells: {
      Tetherbox: "Held by a separate daemon. Agent runs never see them.",
      OpenClaw: "Read from ~/.openclaw/.env into the agent's process.",
      "Hermes Agent":
        "Read from ~/.hermes/.env into the agent's process. Shell commands get a cleaned environment.",
    },
  },
  {
    label: "VM footprint",
    cells: {
      Tetherbox: "Runs on a 1 GB RAM VPS. No local browser or coding tools on the box.",
      OpenClaw: "Runs a gateway with local browser automation and channel bridges.",
      "Hermes Agent": "Runs locally with built-in terminal, browser, and coding tools.",
    },
  },
  {
    label: "Extending it",
    cells: {
      Tetherbox: "Skills, TypeScript modules, and remote MCP servers, as plain files on your VM.",
      OpenClaw: "Skills, including a public registry anyone can publish to.",
      "Hermes Agent": "Skills the agent writes and refines on its own, plus MCP servers.",
    },
  },
  {
    label: "Where you chat",
    cells: {
      Tetherbox: "Its own web app, private on your tailnet.",
      OpenClaw: "WhatsApp, Telegram, Slack, iMessage, and dozens more.",
      "Hermes Agent": "Terminal, a desktop app, Telegram, Discord, Slack, and more.",
    },
  },
];

const fits = [
  {
    title: "Pick Tetherbox if",
    body: "you want a small agent that runs on a 1 GB RAM VPS, separate profiles for work and personal, and keys the agent can't reach.",
  },
  {
    title: "Pick OpenClaw or Hermes if",
    body: "you want to talk to it from WhatsApp or iMessage, or you'd rather start from a large catalog of community skills.",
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
          All three are open source and run on hardware you control. OpenClaw and Hermes do more out
          of the box. Tetherbox keeps the core small and keeps your keys away from the agent.
        </SectionHeading>
        <div className="mt-16 overflow-hidden rounded-xl ring-1 ring-foreground/10">
          <div className="hidden grid-cols-[11rem_repeat(3,1fr)] border-b border-border bg-muted/40 md:grid">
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
              className="grid border-b border-border last:border-b-0 md:grid-cols-[11rem_repeat(3,1fr)]"
            >
              <p className="px-5 pt-5 font-mono text-[11px] tracking-[0.14em] text-muted-foreground uppercase md:py-5">
                {row.label}
              </p>
              {products.map((product) => (
                <div
                  key={product}
                  className={
                    product === "Tetherbox"
                      ? "px-5 py-3 text-[15px] leading-relaxed md:bg-foreground/[0.03] md:py-5"
                      : "px-5 py-3 text-[15px] leading-relaxed text-muted-foreground last:pb-5 md:py-5"
                  }
                >
                  <span className="mb-0.5 block text-xs font-medium text-foreground md:hidden">
                    {product}
                  </span>
                  {row.cells[product]}
                </div>
              ))}
            </div>
          ))}
        </div>
        <p className="mt-4 text-xs text-muted-foreground">
          Based on each project&apos;s documentation as of December 2026.
        </p>
        <div className="mt-12 grid gap-8 md:grid-cols-2">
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
