import { KeyRoundIcon, ShieldIcon, UserRoundIcon } from "lucide-react";
import { Card } from "@tetherbox/ui/components/card";
import { SecretProxyFigure } from "../figures";
import { Container, SectionHeading } from "../section";

const guarantees = [
  {
    icon: UserRoundIcon,
    title: "Unprivileged runs",
    body: "Each turn is its own process, running as the tetherbox-agent user. No secret is in its environment, stdin, or files.",
  },
  {
    icon: KeyRoundIcon,
    title: "Pinned hosts",
    body: "A secret travels only to the hosts it is pinned to. The daemon adds the header on the way out.",
  },
  {
    icon: ShieldIcon,
    title: "Placeholder tokens",
    body: "For an LLM OAuth login, the agent gets a placeholder shaped like the real token. Leaking it gets nobody anything.",
  },
];

export function Security() {
  return (
    <section id="security" className="border-b border-border py-24 sm:py-32">
      <Container>
        <SectionHeading eyebrow="Secret proxy" title="Your keys stay with the daemon.">
          The daemon is the only process that reads stored secrets and OAuth tokens. Agent runs
          reach the outside world through the daemon&apos;s proxy, which adds credentials only for
          the hosts they belong to.
        </SectionHeading>
        <Card className="mt-16 px-6 py-10 sm:px-10">
          <SecretProxyFigure />
        </Card>
        <div className="mt-12 grid gap-10 md:grid-cols-3">
          {guarantees.map((item) => (
            <div key={item.title}>
              <item.icon className="size-4 text-muted-foreground" />
              <h3 className="mt-4 text-base font-medium">{item.title}</h3>
              <p className="mt-2 text-sm leading-relaxed text-muted-foreground">{item.body}</p>
            </div>
          ))}
        </div>
      </Container>
    </section>
  );
}
