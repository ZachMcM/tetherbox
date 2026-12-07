import { GitHubIcon } from "./github-icon";
import { InstallCommand } from "./install-command";
import { AppMockup } from "./mockups/app-mockup";
import { Container } from "./section";
import { TrackedLink } from "./tracked-link";
import { Buddy, Button } from "./ui";
import { repoUrl } from "@/lib/site";

export function Hero() {
  return (
    <section id="top" className="relative">
      <div className="pointer-events-none absolute inset-x-0 top-0 h-[720px] dot-grid fade-b opacity-60" />
      <Container className="relative pt-20 sm:pt-28">
        <div className="grid items-center gap-10 lg:grid-cols-[1fr_auto]">
          <div className="min-w-0 animate-rise">
            <h1 className="max-w-[13ch] text-[2.9rem] leading-[1.02] font-medium tracking-[-0.045em] text-balance sm:text-[4.4rem]">
              An <span className="whitespace-nowrap">always-on</span> agent for engineers.
            </h1>
            <p className="mt-6 max-w-[54ch] text-[17px] leading-relaxed text-muted-foreground sm:text-lg">
              Tetherbox runs on a VPS you own. It watches your repos, CI, and inbox, hands coding
              work to Cursor, OpenCode, or Rex, and texts you when something needs you. API keys and
              OAuth tokens you store in Tetherbox stay in a separate daemon the agent can&apos;t
              read.
            </p>
            <div className="mt-9 flex flex-wrap items-center gap-2">
              <InstallCommand location="hero" className="w-full sm:w-auto" />
              <Button
                variant="ghost"
                size="lg"
                nativeButton={false}
                render={<TrackedLink href={repoUrl} target="github" location="hero" />}
              >
                <GitHubIcon data-icon="inline-start" />
                Star on GitHub
              </Button>
            </div>
            <p className="mt-5 font-mono text-[11px] text-muted-foreground">
              1 GB RAM Linux VM · x86-64 or ARM64 · Reached over Tailscale · MIT
            </p>
          </div>
          <div className="relative hidden size-[340px] place-items-center lg:grid">
            <Buddy shape="triangle" color="stone" gaze="up-right" size={300} />
          </div>
        </div>
      </Container>
      <Container className="relative mt-20 sm:mt-24">
        <div className="animate-rise [animation-delay:120ms]">
          <AppMockup />
        </div>
      </Container>
    </section>
  );
}
