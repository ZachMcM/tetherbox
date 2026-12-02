import { GitHubIcon } from "./github-icon";
import { Container } from "./section";
import { TrackedLink } from "./tracked-link";
import { Wordmark } from "./wordmark";
import { docsUrl, repoUrl } from "@/lib/site";

const links = [
  { href: "#features", label: "Features" },
  { href: "#security", label: "Security" },
  { href: "#install", label: "Install" },
];

export function SiteHeader() {
  return (
    <header className="sticky top-0 z-50 border-b border-border/60 bg-background/70 backdrop-blur-xl">
      <Container className="flex h-14 items-center gap-8">
        <a href="#top" aria-label="Tetherbox home" className="text-[15px]">
          <Wordmark />
        </a>
        <nav className="hidden items-center gap-6 text-[13px] text-muted-foreground md:flex">
          {links.map((link) => (
            <a key={link.href} href={link.href} className="transition-colors hover:text-foreground">
              {link.label}
            </a>
          ))}
          <TrackedLink
            href={`${docsUrl}/troubleshooting.md`}
            target="docs"
            location="header"
            className="transition-colors hover:text-foreground"
          >
            Docs
          </TrackedLink>
        </nav>
        <TrackedLink
          href={repoUrl}
          target="github"
          location="header"
          className="ml-auto inline-flex h-8 items-center gap-2 rounded-md bg-foreground px-3 text-[13px] font-medium text-background transition-opacity hover:opacity-90"
        >
          <GitHubIcon className="size-3.5" />
          GitHub
        </TrackedLink>
      </Container>
    </header>
  );
}
