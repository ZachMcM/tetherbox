import { ArrowRightIcon } from "lucide-react";
import { Buddy } from "./buddy";
import { GitHubIcon } from "./github-icon";
import { InstallCommand } from "./install-command";
import { AppMockup } from "./mockups/app-mockup";
import { Container } from "./section";
import { TrackedLink } from "./tracked-link";
import { repoUrl } from "@/lib/site";

export function Hero() {
  return (
    <section id="top" className="relative">
      <div className="pointer-events-none absolute inset-x-0 top-0 h-[720px] dot-grid fade-b opacity-60" />
      <Container className="relative pt-20 sm:pt-28">
        <div className="grid items-center gap-10 lg:grid-cols-[1fr_auto]">
          <div className="animate-rise">
            <a
              href="#install"
              className="mb-8 inline-flex items-center gap-2 rounded-full border border-border bg-card/50 py-1 pr-3 pl-1 text-[12px] text-muted-foreground transition-colors hover:text-foreground"
            >
              <span className="rounded-full bg-[var(--buddy-lime)]/15 px-2 py-0.5 font-medium text-[var(--buddy-lime)]">
                Open source
              </span>
              <span>
                One command to install<span className="hidden sm:inline"> on your Linux VM</span>
              </span>
              <ArrowRightIcon className="size-3" />
            </a>
            <h1 className="max-w-[13ch] text-[2.9rem] leading-[1.02] font-medium tracking-[-0.045em] text-balance sm:text-[4.4rem]">
              Your own agent, on your own VM.
            </h1>
            <p className="mt-6 max-w-[54ch] text-[17px] leading-relaxed text-muted-foreground sm:text-lg">
              Tetherbox is a self-hosted personal assistant for engineers. Each turn runs as its own
              process on a Linux box you control. The agent writes code to call your tools, and your
              API keys never leave the daemon.
            </p>
            <div className="mt-9 flex flex-wrap items-center gap-3">
              <InstallCommand location="hero" className="w-full sm:w-auto" />
              <TrackedLink
                href={repoUrl}
                target="github"
                location="hero"
                className="inline-flex h-11 items-center gap-2 rounded-lg px-4 text-[14px] text-foreground/90 transition-colors hover:bg-foreground/5"
              >
                <GitHubIcon className="size-4" />
                Star on GitHub
              </TrackedLink>
            </div>
            <p className="mt-5 font-mono text-[11px] text-muted-foreground/80">
              x86-64 or ARM64 · glibc and systemd · Reached over Tailscale · MIT
            </p>
          </div>
          <div className="relative hidden size-[340px] place-items-center lg:grid">
            <div className="absolute inset-8 rounded-full bg-[radial-gradient(closest-side,oklch(0.75_0.01_260/0.10),transparent)]" />
            <Buddy shape="triangle" color="stone" gaze="up-right" size={300} />
          </div>
        </div>
      </Container>
      <Container className="relative mt-20 sm:mt-24">
        <div className="pointer-events-none absolute inset-x-[10%] -top-10 h-40 rounded-full bg-[radial-gradient(closest-side,oklch(1_0_0/0.06),transparent)] blur-2xl" />
        <div className="animate-rise [animation-delay:120ms]">
          <AppMockup />
        </div>
      </Container>
    </section>
  );
}
