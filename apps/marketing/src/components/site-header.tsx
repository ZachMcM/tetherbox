import { Button } from "@tetherbox/ui/components/button";
import { GitHubIcon } from "./github-icon";
import { Container } from "./section";
import { TrackedLink } from "./tracked-link";
import { Wordmark } from "./wordmark";
import { docsUrl, repoUrl } from "@/lib/site";

const links = [
  { href: "#features", label: "Features" },
  { href: "#security", label: "Security" },
  { href: "#compare", label: "Compare" },
  { href: "#vm", label: "Install" },
];

export function SiteHeader() {
  return (
    <header className="sticky top-0 z-50 border-b border-border bg-background/80 backdrop-blur-xl">
      <Container className="flex h-14 items-center gap-6">
        <a href="#top" aria-label="Tetherbox home" className="flex items-center text-base">
          <Wordmark />
        </a>
        <nav className="hidden items-center gap-1 md:flex">
          {links.map((link) => (
            <Button
              key={link.href}
              variant="ghost"
              size="sm"
              className="text-muted-foreground"
              nativeButton={false}
              render={<a href={link.href} />}
            >
              {link.label}
            </Button>
          ))}
          <Button
            variant="ghost"
            size="sm"
            className="text-muted-foreground"
            nativeButton={false}
            render={
              <TrackedLink href={`${docsUrl}/troubleshooting.md`} target="docs" location="header" />
            }
          >
            Docs
          </Button>
        </nav>
        <Button
          size="sm"
          className="ml-auto"
          nativeButton={false}
          render={<TrackedLink href={repoUrl} target="github" location="header" />}
        >
          <GitHubIcon data-icon="inline-start" />
          GitHub
        </Button>
      </Container>
    </header>
  );
}
