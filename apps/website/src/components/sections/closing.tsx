import type { ComponentProps } from "react";
import { Buddy } from "../buddy";
import { GitHubIcon } from "../github-icon";
import { InstallCommand } from "../install-command";
import { Container } from "../section";
import { TrackedLink } from "../tracked-link";
import { repoUrl } from "@/lib/site";

type Look = Pick<ComponentProps<typeof Buddy>, "shape" | "color" | "gaze">;

const crowd: Look[] = [
  { shape: "circle", color: "coral", gaze: "right" },
  { shape: "squircle", color: "amber", gaze: "up" },
  { shape: "triangle", color: "lime", gaze: "up-right" },
  { shape: "circle", color: "mint", gaze: "ahead" },
  { shape: "triangle", color: "sky", gaze: "up" },
  { shape: "squircle", color: "iris", gaze: "left" },
  { shape: "circle", color: "rose", gaze: "up-right" },
  { shape: "triangle", color: "stone", gaze: "left" },
];

export function Closing() {
  return (
    <section className="relative overflow-hidden py-28 sm:py-36">
      <div className="pointer-events-none absolute inset-0 dot-grid fade-b opacity-50" />
      <Container className="relative flex flex-col items-center text-center">
        <ul className="mb-12 flex flex-wrap justify-center gap-2 sm:gap-4">
          {crowd.map((look) => (
            <li key={`${look.shape}-${look.color}`}>
              <Buddy {...look} size={64} />
            </li>
          ))}
        </ul>
        <h2 className="max-w-[18ch] text-[2.4rem] leading-[1.05] font-medium tracking-[-0.04em] text-balance sm:text-[3.6rem]">
          Give your agent a box of its own.
        </h2>
        <p className="mt-5 max-w-[46ch] text-[17px] leading-relaxed text-muted-foreground">
          Free and open source under MIT. Your VM, your models, your files.
        </p>
        <div className="mt-9 flex flex-wrap items-center justify-center gap-3">
          <InstallCommand location="footer-cta" />
          <TrackedLink
            href={repoUrl}
            target="github"
            location="footer-cta"
            className="inline-flex h-11 items-center gap-2 rounded-lg border border-border px-4 text-[14px] text-foreground/90 transition-colors hover:bg-foreground/5"
          >
            <GitHubIcon className="size-4" />
            View the source
          </TrackedLink>
        </div>
      </Container>
    </section>
  );
}
