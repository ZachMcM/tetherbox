import type { ReactNode } from "react";
import { AlertCircleIcon, BrainIcon, CheckCircle2Icon, Code2Icon, WrenchIcon } from "lucide-react";
import { Spinner } from "@tetherbox/ui/components/spinner";
import { cn } from "@tetherbox/ui/lib/utils";
import {
  Trace,
  TraceCollapsible,
  TraceCollapsibleContent,
  TraceCollapsibleTrigger,
  TraceDescription,
  TraceIcon,
  TraceLine,
  TraceTitle,
} from "@tetherbox/ui/components/trace";
import {
  CODEMODE_TOOL_NAME,
  codemodeCalledTools,
  codemodeOutput,
  codemodeScript,
} from "../lib/codemode.ts";
import { useTraceOpen } from "../lib/trace-expansion.ts";
import {
  formatToolPayload,
  type AssistantBlock,
  type DisplayToolBlock,
} from "../lib/transcript.ts";
import { HighlightedFence } from "./markdown.tsx";

type ThinkingBlock = Extract<AssistantBlock, { kind: "thinking" }>;
type ToolStatus = DisplayToolBlock["status"];

function ExpandableTrace({
  sessionId,
  traceId,
  defaultOpen,
  status,
  icon,
  title,
  description,
  done = false,
  children,
}: {
  sessionId: string;
  traceId: string;
  defaultOpen: boolean;
  status: "running" | "error" | undefined;
  icon: ReactNode;
  title: string;
  description?: string | undefined;
  done?: boolean;
  children: ReactNode;
}) {
  const [open, setOpen] = useTraceOpen({ sessionId, traceId, defaultOpen });

  return (
    <TraceCollapsible open={open} onOpenChange={setOpen}>
      <TraceCollapsibleTrigger>
        <TraceLine {...(status !== undefined ? { status } : {})}>
          <TraceIcon>{icon}</TraceIcon>
          <TraceTitle>{title}</TraceTitle>
          {description !== undefined && <TraceDescription>{description}</TraceDescription>}
          {done && (
            <TraceIcon>
              <CheckCircle2Icon className="size-3.5 text-muted-foreground/70" />
            </TraceIcon>
          )}
        </TraceLine>
      </TraceCollapsibleTrigger>
      <TraceCollapsibleContent>{children}</TraceCollapsibleContent>
    </TraceCollapsible>
  );
}

function ToolStatusIcon({ status, idle }: { status: ToolStatus; idle: ReactNode }) {
  switch (status) {
    case "running":
      return <Spinner className="size-3.5" />;
    case "error":
      return <AlertCircleIcon className="size-3.5" />;
    case "done":
      return idle;
    default: {
      const exhaustive: never = status;

      return exhaustive;
    }
  }
}

function PayloadSection({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div>
      <div className="mb-1 font-medium text-foreground/80">{label}</div>
      {children}
    </div>
  );
}

function Payload({ text, className }: { text: string; className: string }) {
  return (
    <pre
      className={cn(
        "overflow-auto rounded-lg bg-muted p-2.5 font-mono text-xs text-foreground",
        className,
      )}
    >
      {text}
    </pre>
  );
}

function formatDuration(durationMs: number | undefined): string | undefined {
  return durationMs === undefined ? undefined : `${(durationMs / 1000).toFixed(1)}s`;
}

function codemodeTitle(tool: DisplayToolBlock): string {
  const calls = codemodeCalledTools(tool.result);
  const summary = calls.length > 0 ? `: ${calls.join(", ")}` : "";

  switch (tool.status) {
    case "running":
      return `Running script${summary}`;
    case "error":
      return `Script failed${summary}`;
    case "done":
      return `Ran script${summary}`;
    default: {
      const exhaustive: never = tool.status;

      return exhaustive;
    }
  }
}

function ToolDetails({ tool }: { tool: DisplayToolBlock }) {
  const script = tool.toolName === CODEMODE_TOOL_NAME ? codemodeScript(tool.args) : undefined;

  if (script !== undefined) {
    const output = tool.status === "running" ? "" : codemodeOutput(tool.result);

    return (
      <div className="space-y-2 text-xs">
        <HighlightedFence code={script} language="javascript" className="my-0 max-h-72" />
        {output !== "" && (
          <PayloadSection label="Output">
            <Payload text={output} className="max-h-64" />
          </PayloadSection>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-2 text-xs">
      <PayloadSection label="Input">
        <Payload text={formatToolPayload(tool.args)} className="max-h-48" />
      </PayloadSection>
      {tool.result !== undefined && (
        <PayloadSection label="Output">
          <Payload text={formatToolPayload(tool.result)} className="max-h-64" />
        </PayloadSection>
      )}
    </div>
  );
}

function ToolTraceItem({
  sessionId,
  tool,
  defaultOpen,
}: {
  sessionId: string;
  tool: DisplayToolBlock;
  defaultOpen: boolean;
}) {
  const isScript = tool.toolName === CODEMODE_TOOL_NAME;

  return (
    <ExpandableTrace
      sessionId={sessionId}
      traceId={tool.toolCallId}
      defaultOpen={defaultOpen}
      status={tool.status === "done" ? undefined : tool.status}
      icon={
        <ToolStatusIcon
          status={tool.status}
          idle={isScript ? <Code2Icon className="size-3.5" /> : <WrenchIcon className="size-3.5" />}
        />
      }
      title={isScript ? codemodeTitle(tool) : tool.toolName}
      description={formatDuration(tool.durationMs)}
      done={tool.status === "done"}
    >
      <ToolDetails tool={tool} />
    </ExpandableTrace>
  );
}

export function ToolTrace(props: {
  sessionId: string;
  tool: DisplayToolBlock;
  defaultOpen: boolean;
}) {
  return (
    <Trace>
      <ToolTraceItem {...props} />
    </Trace>
  );
}

function runStatus(tools: readonly DisplayToolBlock[]): ToolStatus {
  if (tools.some((tool) => tool.status === "running")) {
    return "running";
  }

  return tools.some((tool) => tool.status === "error") ? "error" : "done";
}

export function ToolRunTrace({
  sessionId,
  tools,
  defaultOpen,
}: {
  sessionId: string;
  tools: readonly DisplayToolBlock[];
  defaultOpen: boolean;
}) {
  const [first] = tools;
  const status = runStatus(tools);

  if (first === undefined) {
    return null;
  }

  return (
    <Trace>
      <ExpandableTrace
        sessionId={sessionId}
        traceId={`run-${first.toolCallId}`}
        defaultOpen={defaultOpen}
        status={status === "done" ? undefined : status}
        icon={<ToolStatusIcon status={status} idle={<WrenchIcon className="size-3.5" />} />}
        title={`${status === "running" ? "Using" : "Used"} ${tools.length} tools`}
        done={status === "done"}
      >
        <Trace>
          {tools.map((tool) => (
            <ToolTraceItem
              key={tool.toolCallId}
              sessionId={sessionId}
              tool={tool}
              defaultOpen={defaultOpen}
            />
          ))}
        </Trace>
      </ExpandableTrace>
    </Trace>
  );
}

export function ThinkingTrace({
  sessionId,
  block,
  defaultOpen,
}: {
  sessionId: string;
  block: ThinkingBlock;
  defaultOpen: boolean;
}) {
  return (
    <Trace>
      <ExpandableTrace
        sessionId={sessionId}
        traceId={block.id}
        defaultOpen={defaultOpen}
        status={block.streaming === true ? "running" : undefined}
        icon={<BrainIcon className="size-3.5" />}
        title={block.streaming === true ? "Thinking…" : "Thought process"}
      >
        <div className="text-xs whitespace-pre-wrap">{block.text}</div>
      </ExpandableTrace>
    </Trace>
  );
}
