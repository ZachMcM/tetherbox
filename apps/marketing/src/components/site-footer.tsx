import { Container } from "./section";
import { TrackedLink } from "./tracked-link";
import { Wordmark } from "./wordmark";
import { docsUrl, repoUrl } from "@/lib/site";

const columns = [
  {
    title: "Product",
    links: [
      { label: "Features", href: "#features" },
      { label: "Security", href: "#security" },
      { label: "Compare", href: "#compare" },
      { label: "Install", href: "#vm" },
    ],
  },
  {
    title: "Docs",
    links: [
      { label: "SSH setup", href: `${docsUrl}/ssh.md` },
      { label: "Tailscale", href: `${docsUrl}/tailscale.md` },
      { label: "Troubleshooting", href: `${docsUrl}/troubleshooting.md` },
      { label: "Security", href: `${repoUrl}/blob/main/SECURITY.md` },
    ],
  },
  {
    title: "Project",
    links: [
      { label: "GitHub", href: repoUrl },
      { label: "Releases", href: `${repoUrl}/releases` },
      { label: "License", href: `${repoUrl}/blob/main/LICENSE` },
    ],
  },
];

export function SiteFooter() {
  return (
    <footer className="border-t border-border py-14">
      <Container className="grid grid-cols-3 gap-10 sm:grid-cols-[1.4fr_repeat(3,1fr)]">
        <div className="col-span-3 sm:col-span-1">
          <Wordmark className="text-[15px]" />
          <p className="mt-3 max-w-[30ch] text-[13px] leading-relaxed text-muted-foreground">
            An always-on agent for engineers, on a VM you own.
          </p>
        </div>
        {columns.map((column) => (
          <div key={column.title}>
            <p className="text-[13px] font-medium">{column.title}</p>
            <ul className="mt-3 space-y-2 text-[13px] text-muted-foreground">
              {column.links.map((link) => (
                <li key={link.label}>
                  {link.href.startsWith("#") ? (
                    <a href={link.href} className="transition-colors hover:text-foreground">
                      {link.label}
                    </a>
                  ) : (
                    <TrackedLink
                      href={link.href}
                      target={link.label.toLowerCase()}
                      location="footer"
                      className="transition-colors hover:text-foreground"
                    >
                      {link.label}
                    </TrackedLink>
                  )}
                </li>
              ))}
            </ul>
          </div>
        ))}
      </Container>
    </footer>
  );
}
