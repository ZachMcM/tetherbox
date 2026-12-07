import { CheckIcon } from "lucide-react";
import { InstallCommand } from "../install-command";
import { Container, Eyebrow, WindowCard } from "../section";
import { repoUrl } from "@/lib/site";

const points = [
  "Core fits in 1 GB of RAM",
  "Installs over SSH once you approve the plan",
  "Private on your tailnet by default",
  "Updates roll back if the health check fails",
];

type TerminalLine =
  | { kind: "command"; text: string }
  | { kind: "log"; glyph: string; text: string };

const terminal: TerminalLine[] = [
  {
    kind: "command",
    text: "curl -fsSL https://raw.githubusercontent.com/ZachMcM/tetherbox/main/install.sh | sh -s -- homebox",
  },
  { kind: "log", glyph: "◇", text: "Checking SSH and VM prerequisites on homebox" },
  { kind: "log", glyph: "●", text: "Install Tetherbox 0.1.0 on homebox (debian, x64)." },
  { kind: "log", glyph: "●", text: "Set up private Tailscale access." },
  { kind: "log", glyph: "◇", text: "Apply this plan to the VM? Yes" },
  { kind: "log", glyph: "◆", text: "The Tetherbox service is running." },
];

function TerminalRow({ line }: { line: TerminalLine }) {
  switch (line.kind) {
    case "command":
      return (
        <p className="mb-2 text-foreground">
          <span className="text-muted-foreground">$ </span>
          {line.text}
        </p>
      );
    case "log":
      return (
        <p className="flex gap-3">
          <span className="w-3 shrink-0 text-foreground/40">{line.glyph}</span>
          <span>{line.text}</span>
        </p>
      );
    default: {
      const exhaustive: never = line;

      return exhaustive;
    }
  }
}

export function Vm() {
  return (
    <section id="vm" className="border-b border-border py-24 sm:py-32">
      <Container className="grid grid-cols-1 items-center gap-12 lg:grid-cols-2 lg:gap-16">
        <div>
          <Eyebrow className="mb-5">Your VM</Eyebrow>
          <h2 className="text-[2rem] leading-[1.08] font-medium tracking-[-0.03em] text-balance sm:text-[2.6rem]">
            It lives on a box you own.
          </h2>
          <p className="mt-5 text-[17px] leading-relaxed text-muted-foreground">
            Any x86-64 or ARM64 Linux VM. The core fits in 1 GB of RAM, so the cheapest VPS tier
            works, and you can size up when you add heavier tools. Your data and logins stay on the
            box.
          </p>
          <InstallCommand location="vm" className="mt-7 flex w-full sm:w-auto" />
          <ul className="mt-8 grid gap-2.5 text-[15px] text-muted-foreground">
            {points.map((point) => (
              <li key={point} className="flex items-center gap-2.5">
                <CheckIcon className="size-4 shrink-0 text-foreground/50" />
                {point}
              </li>
            ))}
          </ul>
          <p className="mt-6 text-[13px] leading-relaxed text-muted-foreground">
            The daemon sends anonymous usage events by default, with no prompts, messages, or
            secrets.{" "}
            <a
              href={`${repoUrl}#telemetry`}
              className="underline underline-offset-2 transition-colors hover:text-foreground"
            >
              See what it sends and how to turn it off
            </a>
            .
          </p>
        </div>
        <WindowCard>
          <div className="p-5 font-mono text-[12px] leading-7 break-words text-muted-foreground sm:text-[13px]">
            {terminal.map((line) => (
              <TerminalRow key={line.text} line={line} />
            ))}
          </div>
        </WindowCard>
      </Container>
    </section>
  );
}
