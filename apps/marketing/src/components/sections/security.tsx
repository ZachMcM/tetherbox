import { PinnedHostFigure, PlaceholderTokenFigure, UnprivilegedRunFigure } from "../figures";
import { Container, FeatureCard, SectionHeading } from "../section";

const guarantees = [
  {
    title: "Unprivileged runs",
    body: "Each turn is its own process, running as the tetherbox-agent user. No secret is in its environment, stdin, or files.",
    figure: <UnprivilegedRunFigure />,
  },
  {
    title: "Pinned hosts",
    body: "A secret travels only to the hosts it is pinned to. The daemon adds the header on the way out.",
    figure: <PinnedHostFigure />,
  },
  {
    title: "Placeholder tokens",
    body: "For an LLM OAuth login, the agent gets a placeholder shaped like the real token. Leaking it gets nobody anything.",
    figure: <PlaceholderTokenFigure />,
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
        <div className="mt-16 grid gap-4 md:grid-cols-3">
          {guarantees.map((item) => (
            <FeatureCard
              key={item.title}
              title={item.title}
              description={item.body}
              figure={item.figure}
            />
          ))}
        </div>
      </Container>
    </section>
  );
}
