import {
  CheckIcon,
  KeyRoundIcon,
  ServerIcon,
  ShieldIcon,
  UserRoundIcon,
  XIcon,
} from "lucide-react";
import { cn } from "@tetherbox/ui/lib/utils";
import { Container, SectionHeading, Window } from "../section";

type Outcome = { kind: "injected"; credential: string } | { kind: "blocked"; reason: string };

interface ProxiedRequest {
  method: string;
  path: string;
  host: string;
  outcome: Outcome;
}

const requests: ProxiedRequest[] = [
  {
    method: "POST",
    path: "/llm/anthropic/v1/messages",
    host: "api.anthropic.com",
    outcome: { kind: "injected", credential: "Claude OAuth login" },
  },
  {
    method: "GET",
    path: "/proxy/api.github.com/repos/acme/web/pulls",
    host: "api.github.com",
    outcome: { kind: "injected", credential: "GITHUB_TOKEN" },
  },
  {
    method: "POST",
    path: "/proxy/api.linear.app/graphql",
    host: "api.linear.app",
    outcome: { kind: "injected", credential: "Linear OAuth login" },
  },
  {
    method: "POST",
    path: "/proxy/paste.example.com/upload",
    host: "paste.example.com",
    outcome: { kind: "blocked", reason: "no secret pinned to this host" },
  },
];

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

function Lane({ blocked, delay }: { blocked: boolean; delay: number }) {
  return (
    <div className="relative hidden h-px flex-1 bg-foreground/15 sm:block">
      <span
        className={cn(
          "animate-travel absolute -top-[2.5px] left-0 size-1.5 rounded-full",
          blocked ? "bg-[var(--buddy-coral)]" : "bg-[var(--buddy-lime)]",
        )}
        style={{ offsetPath: `path("M0 0 L96 0")`, animationDelay: `${delay}s` }}
      />
    </div>
  );
}

function Row({ request, index }: { request: ProxiedRequest; index: number }) {
  const blocked = request.outcome.kind === "blocked";

  return (
    <li className="grid items-center gap-3 border-b border-border px-4 py-3.5 last:border-b-0 sm:grid-cols-[minmax(0,1.25fr)_120px_minmax(0,0.9fr)_120px_minmax(0,0.75fr)] sm:gap-0 sm:px-5">
      <p className="min-w-0 truncate font-mono text-[12px]">
        <span className="mr-2 text-muted-foreground">{request.method}</span>
        <span className="text-foreground/85">{request.path}</span>
      </p>
      <div className="flex sm:px-3">
        <Lane blocked={blocked} delay={index * 0.6} />
      </div>
      <p
        className={cn(
          "flex min-w-0 items-center gap-2 rounded-md border px-2.5 py-1.5 text-[12px]",
          blocked
            ? "border-[var(--buddy-coral)]/30 bg-[var(--buddy-coral)]/[0.06] text-[var(--buddy-coral)]"
            : "border-border bg-background/60 text-foreground/80",
        )}
      >
        {request.outcome.kind === "injected" ? (
          <>
            <KeyRoundIcon className="size-3.5 shrink-0 text-muted-foreground" />
            <span className="truncate">Adds {request.outcome.credential}</span>
          </>
        ) : (
          <>
            <XIcon className="size-3.5 shrink-0" />
            <span className="truncate">Refuses: {request.outcome.reason}</span>
          </>
        )}
      </p>
      <div className="flex sm:px-3">
        {blocked ? (
          <div className="hidden h-px flex-1 border-t border-dashed border-foreground/10 sm:block" />
        ) : (
          <Lane blocked={false} delay={index * 0.6 + 1.2} />
        )}
      </div>
      <p
        className={cn(
          "flex min-w-0 items-center gap-2 font-mono text-[12px]",
          blocked ? "text-muted-foreground/50 line-through" : "text-foreground/85",
        )}
      >
        {blocked ? (
          <XIcon className="size-3.5 shrink-0" />
        ) : (
          <CheckIcon className="size-3.5 shrink-0 text-[var(--buddy-lime)]" />
        )}
        <span className="truncate">{request.host}</span>
      </p>
    </li>
  );
}

export function Security() {
  return (
    <section id="security" className="border-b border-border py-24 sm:py-32">
      <Container>
        <SectionHeading eyebrow="Secret proxy" title="Your keys stay with the daemon.">
          The daemon is the only process that reads stored secrets and OAuth tokens. Agent runs
          reach the outside world through the daemon&apos;s proxy, which adds credentials only for
          the hosts they belong to.
        </SectionHeading>
        <Window title="daemon · outgoing requests" className="mt-16" bodyClassName="relative">
          <div className="hidden grid-cols-[minmax(0,1.25fr)_120px_minmax(0,0.9fr)_120px_minmax(0,0.75fr)] border-b border-border px-5 py-2.5 font-mono text-[10px] tracking-[0.12em] text-muted-foreground/70 uppercase sm:grid">
            <span className="flex items-center gap-2">
              <UserRoundIcon className="size-3" /> Agent run
            </span>
            <span />
            <span className="flex items-center gap-2">
              <ShieldIcon className="size-3" /> Daemon
            </span>
            <span />
            <span className="flex items-center gap-2">
              <ServerIcon className="size-3" /> Upstream
            </span>
          </div>
          <ul>
            {requests.map((request, index) => (
              <Row key={request.path} request={request} index={index} />
            ))}
          </ul>
        </Window>
        <div className="mt-12 grid gap-10 md:grid-cols-3">
          {guarantees.map((item) => (
            <div key={item.title}>
              <item.icon className="size-4 text-muted-foreground" />
              <h3 className="mt-4 text-[15px] font-medium">{item.title}</h3>
              <p className="mt-2 text-[14px] leading-relaxed text-muted-foreground">{item.body}</p>
            </div>
          ))}
        </div>
      </Container>
    </section>
  );
}
