import { InstallCommand } from "../install-command";
import { Container, Eyebrow, WindowCard } from "../section";
import { TrackedLink } from "../tracked-link";
import { docsUrl } from "@/lib/site";

const points = [
  {
    title: "Installs from your laptop.",
    body: "The installer drives the VM over SSH, shows its plan, and changes nothing until you say yes.",
  },
  {
    title: "Private on your tailnet.",
    body: "Nothing listens on the public internet unless you pass --funnel for webhooks.",
  },
  {
    title: "One browser, signed in once.",
    body: "Every run shares a Chromium on the VM. When a site needs a login, you sign in from the chat.",
  },
  {
    title: "Updates that roll back.",
    body: "tetherbox update upgrades the CLI and the VM together, and restores the last healthy release if the new one fails its health check.",
  },
];

type TerminalLine =
  | { kind: "command"; text: string }
  | { kind: "log"; glyph: string; text: string }
  | { kind: "gap" };

const terminal: TerminalLine[] = [
  { kind: "command", text: "npx @tetherbox/cli@latest install homebox" },
  { kind: "log", glyph: "┌", text: "Tetherbox 0.1.0" },
  { kind: "gap" },
  { kind: "log", glyph: "◇", text: "Checking SSH and VM prerequisites on homebox" },
  { kind: "gap" },
  { kind: "log", glyph: "●", text: "Install Tetherbox 0.1.0 on homebox (debian, x64)." },
  { kind: "log", glyph: "●", text: "Install VM packages: xvfb, xauth, chromium." },
  {
    kind: "log",
    glyph: "●",
    text: "Fetch the VM runtime from npm and provision Node.js 24 as needed.",
  },
  {
    kind: "log",
    glyph: "●",
    text: "Set up private Tailscale access. Use --funnel to enable public webhooks.",
  },
  { kind: "gap" },
  { kind: "log", glyph: "◇", text: "Apply this plan to the VM? Yes" },
  { kind: "gap" },
  { kind: "log", glyph: "◆", text: "The Tetherbox service is running." },
  { kind: "log", glyph: "└", text: "Open the app URL above and sign in with the app token." },
];

const docLinks = [
  { label: "SSH setup", file: "ssh.md" },
  { label: "Tailscale", file: "tailscale.md" },
  { label: "troubleshooting", file: "troubleshooting.md" },
];

function TerminalRow({ line }: { line: TerminalLine }) {
  switch (line.kind) {
    case "command":
      return (
        <p className="mb-3 text-foreground">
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
    case "gap":
      return (
        <p className="flex gap-3" aria-hidden="true">
          <span className="w-3 shrink-0 text-foreground/40">│</span>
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
      <Container className="grid gap-14 lg:grid-cols-[1fr_1.15fr] lg:gap-16">
        <div>
          <Eyebrow className="mb-5">Your VM</Eyebrow>
          <h2 className="text-[2rem] leading-[1.08] font-medium tracking-[-0.03em] text-balance sm:text-[2.6rem]">
            It lives on a box you own.
          </h2>
          <p className="mt-6 text-[17px] leading-relaxed text-muted-foreground">
            Any x86-64 or ARM64 Linux VM with glibc and systemd. Your conversations, credentials,
            profiles, and browser logins stay on it.
          </p>
          <InstallCommand location="vm" className="mt-7 flex w-full sm:w-auto" />
          <ul className="mt-10 grid gap-5">
            {points.map((point) => (
              <li key={point.title} className="text-[15px] leading-relaxed text-muted-foreground">
                <span className="font-medium text-foreground">{point.title}</span> {point.body}
              </li>
            ))}
          </ul>
          <p className="mt-10 text-sm text-muted-foreground">
            Stuck? Read{" "}
            {docLinks.map((link, index) => (
              <span key={link.file}>
                <TrackedLink
                  href={`${docsUrl}/${link.file}`}
                  target={`docs-${link.file}`}
                  location="vm"
                  className="text-foreground underline underline-offset-4"
                >
                  {link.label}
                </TrackedLink>
                {index < docLinks.length - 2 ? ", " : index === docLinks.length - 2 ? ", or " : "."}
              </span>
            ))}
          </p>
        </div>
        <WindowCard className="self-start lg:sticky lg:top-28">
          <div className="p-5 font-mono text-[12px] leading-6 break-words text-muted-foreground sm:text-[13px]">
            {terminal.map((line, index) => (
              <TerminalRow key={index} line={line} />
            ))}
          </div>
        </WindowCard>
      </Container>
    </section>
  );
}
