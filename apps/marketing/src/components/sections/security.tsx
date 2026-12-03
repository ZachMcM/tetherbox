import type { LucideIcon } from "lucide-react";
import { CheckIcon, XIcon } from "lucide-react";
import { Container, Eyebrow } from "../section";

interface Column {
  title: string;
  icon: LucideIcon;
  items: string[];
}

const columns: Column[] = [
  {
    title: "Every turn can",
    icon: CheckIcon,
    items: [
      "Call GitHub, Gmail, Linear, or any API you add.",
      "Use your model through an API key or a subscription login.",
      "Run skills, CLIs, and remote MCP servers enabled for the profile.",
    ],
  },
  {
    title: "No turn can",
    icon: XIcon,
    items: [
      "Read an API key or OAuth token you saved in Tetherbox.",
      "Send your GitHub key anywhere except GitHub.",
      "Leak your model login. The agent holds a stand-in token that works nowhere else.",
    ],
  },
];

export function Security() {
  return (
    <section id="security" className="border-b border-border py-24 sm:py-32">
      <Container>
        <Eyebrow className="mb-6">Your keys</Eyebrow>
        <p className="max-w-[30ch] text-[1.9rem] leading-[1.15] font-medium tracking-[-0.03em] text-balance sm:text-[2.6rem]">
          The agent uses your accounts.{" "}
          <span className="text-muted-foreground">It never sees the keys.</span>
        </p>
        <p className="mt-6 max-w-[58ch] text-[17px] leading-relaxed text-muted-foreground">
          Tetherbox adds your credentials to each request after it leaves the agent, and only for
          the site they belong to. A prompt injection or a bad skill can&apos;t copy out a key the
          agent never had.
        </p>
        <div className="mt-14 grid gap-4 md:grid-cols-2">
          {columns.map((column) => (
            <div key={column.title} className="rounded-xl bg-card p-7 ring-1 ring-foreground/10">
              <h3 className="text-base font-medium">{column.title}</h3>
              <ul className="mt-5 grid gap-4">
                {column.items.map((item) => (
                  <li key={item} className="flex gap-3 text-[15px] leading-relaxed">
                    <span className="mt-0.5 grid size-5 shrink-0 place-items-center rounded-full bg-muted">
                      <column.icon className="size-3 text-muted-foreground" />
                    </span>
                    {item}
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      </Container>
    </section>
  );
}
