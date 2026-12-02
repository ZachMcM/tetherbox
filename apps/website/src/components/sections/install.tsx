import { InstallCommand } from "../install-command";
import { Container, Eyebrow, Window } from "../section";
import { TrackedLink } from "../tracked-link";
import { docsUrl } from "@/lib/site";

const steps = [
  {
    title: "Point it at a VM",
    body: "Any Linux box you can reach by SSH with sudo: x86-64 or ARM64, glibc and systemd. Debian gets Chromium installed for you.",
  },
  {
    title: "Review the plan",
    body: "The wizard checks the VM and lists every package and service it will change. Nothing happens until you say yes.",
  },
  {
    title: "Open your tailnet URL",
    body: "Sign in with the app token, connect a model provider, create a profile, and start a session.",
  },
];

type Line =
  | { kind: "command"; text: string }
  | { kind: "rail" }
  | { kind: "step"; text: string }
  | { kind: "info"; text: string }
  | { kind: "success"; text: string }
  | { kind: "answer"; text: string }
  | { kind: "output"; label: string; value: string }
  | { kind: "end"; text: string };

const transcript: Line[] = [
  { kind: "command", text: "npx @tetherbox/cli@latest install devbox" },
  { kind: "step", text: "Tetherbox 0.1.0" },
  { kind: "rail" },
  { kind: "step", text: "Checking SSH and VM prerequisites on devbox" },
  { kind: "info", text: "Install Tetherbox 0.1.0 on devbox (debian 13, arm64)." },
  { kind: "info", text: "Install VM packages: chromium, xvfb, xauth." },
  { kind: "info", text: "Fetch the VM runtime from npm and provision Node.js 24 as needed." },
  {
    kind: "info",
    text: "Set up private Tailscale access. Use --funnel to enable public webhooks.",
  },
  { kind: "rail" },
  { kind: "step", text: "Apply this plan to the VM?" },
  { kind: "answer", text: "Yes" },
  { kind: "rail" },
  { kind: "step", text: "Installing and verifying the Tetherbox service" },
  { kind: "success", text: "The Tetherbox service is running." },
  { kind: "step", text: "Checking Tailscale and configuring HTTPS" },
  { kind: "rail" },
  { kind: "output", label: "Tetherbox app", value: "https://devbox.tail4f2a.ts.net/" },
  { kind: "output", label: "App token    ", value: "tbx_8c1f••••••••••••••••" },
  { kind: "rail" },
  { kind: "end", text: "Open the app URL above and sign in with the app token." },
];

function TerminalLine({ line }: { line: Line }) {
  switch (line.kind) {
    case "command":
      return (
        <p className="mb-2 text-foreground">
          <span className="text-muted-foreground">~ $ </span>
          {line.text}
        </p>
      );
    case "rail":
      return <p className="text-muted-foreground/50">│</p>;
    case "step":
      return (
        <p className="text-foreground/90">
          <span className="text-[var(--buddy-lime)]">◇</span> {line.text}
        </p>
      );
    case "info":
      return (
        <p className="text-muted-foreground">
          <span className="text-[var(--buddy-sky)]">●</span> {line.text}
        </p>
      );
    case "success":
      return (
        <p className="text-foreground/90">
          <span className="text-[var(--buddy-lime)]">◆</span> {line.text}
        </p>
      );
    case "answer":
      return <p className="text-muted-foreground">│ {line.text}</p>;
    case "output":
      return (
        <p className="whitespace-pre text-muted-foreground">
          │ {line.label} <span className="text-foreground">{line.value}</span>
        </p>
      );
    case "end":
      return (
        <p className="text-foreground/90">
          <span className="text-muted-foreground/50">└</span> {line.text}
        </p>
      );
    default: {
      const exhaustive: never = line;

      return exhaustive;
    }
  }
}

export function Install() {
  return (
    <section id="install" className="border-b border-border py-24 sm:py-32">
      <Container className="grid gap-14 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)] lg:gap-16">
        <div>
          <Eyebrow className="mb-5">Install</Eyebrow>
          <h2 className="text-[2rem] leading-[1.08] font-medium tracking-[-0.03em] text-balance sm:text-[2.6rem]">
            From an SSH alias to a chat in one command.
          </h2>
          <p className="mt-5 text-[17px] leading-relaxed text-muted-foreground">
            Run it on your laptop. It drives the VM over SSH, so there is nothing to clone and no
            Docker to set up.
          </p>
          <InstallCommand location="install" className="mt-8 w-full sm:w-auto" />
          <ol className="mt-12 space-y-8">
            {steps.map((step, index) => (
              <li key={step.title} className="grid grid-cols-[2rem_1fr] gap-3">
                <span className="grid size-6 place-items-center rounded-full border border-border font-mono text-[11px] text-muted-foreground">
                  {index + 1}
                </span>
                <div>
                  <h3 className="text-[15px] font-medium">{step.title}</h3>
                  <p className="mt-1.5 text-[14px] leading-relaxed text-muted-foreground">
                    {step.body}
                  </p>
                </div>
              </li>
            ))}
          </ol>
          <p className="mt-10 text-[13px] text-muted-foreground">
            Stuck? Read{" "}
            <TrackedLink
              href={`${docsUrl}/ssh.md`}
              target="docs-ssh"
              location="install"
              className="text-foreground/85 underline decoration-foreground/25 underline-offset-4 hover:decoration-foreground/60"
            >
              SSH setup
            </TrackedLink>
            ,{" "}
            <TrackedLink
              href={`${docsUrl}/tailscale.md`}
              target="docs-tailscale"
              location="install"
              className="text-foreground/85 underline decoration-foreground/25 underline-offset-4 hover:decoration-foreground/60"
            >
              Tailscale
            </TrackedLink>
            , or{" "}
            <TrackedLink
              href={`${docsUrl}/troubleshooting.md`}
              target="docs-troubleshooting"
              location="install"
              className="text-foreground/85 underline decoration-foreground/25 underline-offset-4 hover:decoration-foreground/60"
            >
              troubleshooting
            </TrackedLink>
            .
          </p>
        </div>
        <Window title="zsh · ~" className="self-start" bodyClassName="overflow-x-auto p-5">
          <div className="min-w-[500px] font-mono text-[11px] leading-[1.75] whitespace-nowrap sm:text-[11.5px]">
            {transcript.map((line, index) => (
              <TerminalLine key={index} line={line} />
            ))}
            <p className="mt-2 text-muted-foreground">
              ~ ${" "}
              <span className="animate-blink inline-block h-3.5 w-[7px] translate-y-0.5 bg-foreground/70" />
            </p>
          </div>
        </Window>
      </Container>
    </section>
  );
}
