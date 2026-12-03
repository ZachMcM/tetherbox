import { useEffect, useState, type CSSProperties, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link, useNavigate } from "@tanstack/react-router";
import { ArrowRightIcon, BlocksIcon, KeyRoundIcon } from "lucide-react";
import { Buddy } from "@tetherbox/ui/components/buddy";
import { Button } from "@tetherbox/ui/components/button";
import {
  ResponsiveDialog,
  ResponsiveDialogContent,
  ResponsiveDialogDescription,
  ResponsiveDialogTitle,
} from "@tetherbox/ui/components/responsive-dialog";
import { usePreferences } from "../lib/preferences.ts";
import { profilesQueryOptions } from "../lib/queries.ts";
import { BrandSvg, McpIcon } from "./integration-icons.tsx";
import { INTEGRATION_ICON_SVGS } from "./integration-icon-svgs.ts";

const STAGE_WIDTH = 480;
const STAGE_HEIGHT = 200;
const HUB = { x: STAGE_WIDTH / 2, y: STAGE_HEIGHT / 2 };
const OPEN_DELAY_MS = 400;

interface Satellite {
  id: string;
  x: number;
  y: number;
}

const SATELLITES: readonly Satellite[] = [
  { id: "gh", x: 150, y: 40 },
  { id: "linear", x: 68, y: 66 },
  { id: "gmail", x: 52, y: 142 },
  { id: "slack", x: 146, y: 164 },
  { id: "notion", x: 330, y: 40 },
  { id: "sentry", x: 412, y: 66 },
  { id: "mcp", x: 428, y: 142 },
  { id: "gcal", x: 334, y: 164 },
];

function tetherPath({ x, y }: Satellite): string {
  const bend = (x + HUB.x) / 2;

  return `M${x} ${y} C${bend} ${y} ${bend} ${HUB.y} ${HUB.x} ${HUB.y}`;
}

function stagePosition({ x, y }: { x: number; y: number }): CSSProperties {
  return { left: `${(x / STAGE_WIDTH) * 100}%`, top: `${(y / STAGE_HEIGHT) * 100}%` };
}

function SatelliteIcon({ id }: { id: string }) {
  const svg = INTEGRATION_ICON_SVGS[id];

  if (svg === undefined) {
    return <McpIcon className="size-5 text-foreground" />;
  }

  return <BrandSvg svg={svg} className="size-5" />;
}

function TetherStage() {
  return (
    <div className="relative overflow-hidden border-b bg-muted/40">
      <div className="absolute inset-0 [background-image:radial-gradient(color-mix(in_oklch,var(--foreground)_9%,transparent)_1px,transparent_1px)] [background-size:16px_16px] [mask-image:radial-gradient(ellipse_at_center,black_35%,transparent_80%)]" />
      <div className="relative mx-auto aspect-[12/5] max-w-[480px]">
        <svg
          viewBox={`0 0 ${STAGE_WIDTH} ${STAGE_HEIGHT}`}
          className="absolute inset-0 size-full"
          aria-hidden="true"
        >
          {SATELLITES.map((satellite) => (
            <path
              key={satellite.id}
              d={tetherPath(satellite)}
              className="fill-none stroke-foreground/15"
              strokeDasharray="3 4"
            />
          ))}
          {SATELLITES.map((satellite, index) => (
            <circle
              key={`pulse-${satellite.id}`}
              r="2.5"
              className="animate-tether fill-foreground/60"
              style={{
                offsetPath: `path("${tetherPath(satellite)}")`,
                animationDelay: `${index * 0.55}s`,
              }}
            />
          ))}
        </svg>
        {SATELLITES.map((satellite, index) => (
          <span
            key={satellite.id}
            className="absolute -translate-x-1/2 -translate-y-1/2"
            style={stagePosition(satellite)}
          >
            <span
              className="animate-bob grid size-10 place-items-center rounded-xl border bg-background shadow-sm dark:bg-card"
              style={{ animationDelay: `${index * -0.7}s` }}
            >
              <SatelliteIcon id={satellite.id} />
            </span>
          </span>
        ))}
        <span
          className="absolute grid size-[76px] -translate-x-1/2 -translate-y-1/2 place-items-center rounded-[22px] border bg-background shadow-md ring-4 ring-background/60 dark:bg-card"
          style={stagePosition(HUB)}
        >
          <Buddy shape="triangle" color="stone" gaze="up" size={56} />
        </span>
      </div>
    </div>
  );
}

function Highlight({
  icon,
  title,
  children,
}: {
  icon: ReactNode;
  title: string;
  children: ReactNode;
}) {
  return (
    <li className="flex gap-3">
      <span className="grid size-8 shrink-0 place-items-center rounded-lg border bg-muted/40 text-muted-foreground [&>svg]:size-4">
        {icon}
      </span>
      <div className="min-w-0 space-y-0.5">
        <p className="text-sm font-medium">{title}</p>
        <p className="text-xs leading-relaxed text-muted-foreground">{children}</p>
      </div>
    </li>
  );
}

export function IntegrationsIntroDialog() {
  const navigate = useNavigate();
  const { preferences, updatePreferences } = usePreferences();
  const hasProfile = (useQuery(profilesQueryOptions).data?.profiles.length ?? 0) > 0;
  const [delayElapsed, setDelayElapsed] = useState(false);
  const pending = hasProfile && !preferences.integrationsVisited;

  useEffect(() => {
    if (!pending) {
      return;
    }

    const timer = window.setTimeout(() => setDelayElapsed(true), OPEN_DELAY_MS);

    return () => window.clearTimeout(timer);
  }, [pending]);

  const dismiss = () => updatePreferences({ integrationsVisited: true });

  const addMcpServer = () => {
    dismiss();
    void navigate({ to: "/integrations/starters", search: { add: "mcp" } });
  };

  return (
    <ResponsiveDialog
      open={pending && delayElapsed}
      onOpenChange={(open) => {
        if (!open) {
          dismiss();
        }
      }}
    >
      <ResponsiveDialogContent
        className="gap-0 p-0"
        dialogClassName="overflow-hidden sm:max-w-[34rem]"
      >
        <TetherStage />
        <div className="space-y-5 px-5 pt-5 pb-1 sm:px-6 sm:pt-6">
          <div className="space-y-2">
            <p className="font-mono text-[11px] tracking-wide text-muted-foreground uppercase">
              Integrations
            </p>
            <ResponsiveDialogTitle className="text-xl font-semibold tracking-tight text-balance">
              Connect the tools you already use
            </ResponsiveDialogTitle>
            <ResponsiveDialogDescription className="text-sm leading-relaxed text-pretty">
              Your agent can work in GitHub, Linear, Slack, Gmail, and more. Install a starter in
              one click, or point it at any remote MCP server.
            </ResponsiveDialogDescription>
          </div>
          <ul className="space-y-3.5">
            <Highlight icon={<BlocksIcon />} title="Starters, ready to install">
              One click for gh, Sentry, Notion, Google Calendar, Cursor, and more.
            </Highlight>
            <Highlight icon={<McpIcon />} title="Any remote MCP server">
              Paste a URL. The daemon runs the OAuth sign-in and keeps the login.
            </Highlight>
            <Highlight icon={<KeyRoundIcon />} title="Keys stay on the daemon">
              Agent runs call APIs through the secret proxy and never see your tokens.
            </Highlight>
          </ul>
        </div>
        <div className="flex flex-col gap-2 p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] sm:flex-row-reverse sm:items-center sm:px-6 sm:pb-6">
          <Button
            nativeButton={false}
            render={<Link to="/integrations/starters" onClick={dismiss} />}
          >
            Browse integrations
            <ArrowRightIcon data-icon="inline-end" />
          </Button>
          <Button variant="outline" onClick={addMcpServer}>
            <McpIcon data-icon="inline-start" />
            Add MCP server
          </Button>
          <Button variant="ghost" className="sm:mr-auto" onClick={dismiss}>
            Not now
          </Button>
        </div>
      </ResponsiveDialogContent>
    </ResponsiveDialog>
  );
}
