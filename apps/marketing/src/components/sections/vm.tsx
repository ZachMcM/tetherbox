import { RollbackFigure, SharedBrowserFigure, SshInstallFigure, TailnetFigure } from "../figures";
import { InstallCommand } from "../install-command";
import { Container, FeatureCard, SectionHeading } from "../section";
import { TrackedLink } from "../tracked-link";
import { docsUrl } from "@/lib/site";

const points = [
  {
    title: "Installs from your laptop",
    body: "The installer drives the VM over SSH, shows the plan, and changes nothing until you say yes.",
    figure: <SshInstallFigure />,
  },
  {
    title: "Private on your tailnet",
    body: "Tailscale Serve puts the app on HTTPS inside your tailnet. Nothing listens on the public internet unless you pass --funnel for webhooks.",
    figure: <TailnetFigure />,
  },
  {
    title: "One browser, signed in once",
    body: "Every run shares a Chromium on the VM. When a site needs a login, you sign in from the chat.",
    figure: <SharedBrowserFigure />,
  },
  {
    title: "Updates that roll back",
    body: "tetherbox update upgrades the CLI and the VM together. If the new service fails its health check, the VM tries to restore the last healthy release.",
    figure: <RollbackFigure />,
  },
];

const docLinks = [
  { label: "SSH setup", file: "ssh.md" },
  { label: "Tailscale", file: "tailscale.md" },
  { label: "troubleshooting", file: "troubleshooting.md" },
];

export function Vm() {
  return (
    <section id="vm" className="border-b border-border py-24 sm:py-32">
      <Container>
        <SectionHeading eyebrow="Your VM" title="It lives on a box you own.">
          Any x86-64 or ARM64 Linux VM with glibc and systemd. Your conversations, credentials,
          profiles, and browser logins stay on it.
          <InstallCommand location="vm" className="mt-6 flex w-full sm:w-auto" />
        </SectionHeading>
        <div className="mt-16 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {points.map((point) => (
            <FeatureCard
              key={point.title}
              title={point.title}
              description={point.body}
              figure={point.figure}
            />
          ))}
        </div>
        <p className="mt-12 text-sm text-muted-foreground">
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
      </Container>
    </section>
  );
}
