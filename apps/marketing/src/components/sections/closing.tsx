import type { ComponentProps } from "react";
import { GitHubIcon } from "../github-icon";
import { InstallCommand } from "../install-command";
import { Container } from "../section";
import { TrackedLink } from "../tracked-link";
import { Buddy, Button } from "../ui";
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
        <div className="mt-9 flex max-w-full flex-wrap items-center justify-center gap-2">
          <InstallCommand location="footer-cta" />
          <Button
            variant="outline"
            size="lg"
            nativeButton={false}
            render={<TrackedLink href={repoUrl} target="github" location="footer-cta" />}
          >
            <GitHubIcon data-icon="inline-start" />
            View the source
          </Button>
        </div>
      </Container>
    </section>
  );
}
