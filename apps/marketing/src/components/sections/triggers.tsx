import { CronFigure, PollFigure, ReminderFigure, WebhookFigure } from "../figures";
import { Container, FeatureCard, SectionHeading } from "../section";

export function Triggers() {
  return (
    <section className="border-b border-border py-24 sm:py-32">
      <Container>
        <SectionHeading eyebrow="Always on" title="It keeps working after you close the tab.">
          Jobs are plain JSON files in a profile, and the agent writes them for you when you ask.
          Each one starts a turn on its own, and the result waits in a conversation.
        </SectionHeading>
        <div className="mt-16 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <FeatureCard
            title="Cron"
            description="A schedule and a prompt. A weekday brief at 9:00, a weekly review on Friday."
            figure={<CronFigure />}
          />
          <FeatureCard
            title="Webhooks"
            description="Signed endpoints for GitHub, Stripe, or anything else that can POST. Public only if you install with --funnel."
            figure={<WebhookFigure />}
          />
          <FeatureCard
            title="Reminders"
            description="Ask for a nudge in plain words. The agent schedules a one-off turn for that time."
            figure={<ReminderFigure />}
          />
          <FeatureCard
            title="Poll jobs"
            description="Hand work to a coding agent or CI, and the agent picks the conversation back up when it finishes."
            figure={<PollFigure />}
          />
        </div>
      </Container>
    </section>
  );
}
