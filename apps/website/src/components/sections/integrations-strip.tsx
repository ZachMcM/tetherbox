import { BrandIcon } from "../brand-icon";
import { Container, Eyebrow } from "../section";
import { integrationIcons } from "@/lib/brand-icons";

export function IntegrationsStrip() {
  return (
    <section className="border-b border-border py-14">
      <Container>
        <Eyebrow className="mb-8 text-center">Connects to the tools you already use</Eyebrow>
        <ul className="flex flex-wrap items-center justify-center gap-x-9 gap-y-6">
          {integrationIcons.map((icon) => (
            <li
              key={icon.name}
              className="flex items-center gap-2.5 text-[15px] font-medium text-foreground/55 grayscale transition hover:text-foreground hover:grayscale-0"
            >
              <BrandIcon icon={icon} className="size-5" />
              {icon.name}
            </li>
          ))}
        </ul>
      </Container>
    </section>
  );
}
