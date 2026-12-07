import { randomBytes, randomUUID } from "node:crypto";
import { mkdir } from "node:fs/promises";
import { dirname } from "node:path";
import {
  CHANNEL_PROVIDER_LABELS,
  formatRunError,
  RpcError,
  runIdSchema,
  sessionIdSchema,
  type IntegrationRef,
  type ModelSelection,
  type BotId,
  type BotIssue,
  type RunContext,
  type RunError,
  type RunId,
  type RunOutcome,
  type RunRecord,
  type SessionId,
  type SessionLeaf,
  type SessionTriggerKind,
  type TurnAttachment,
  type TurnModelAuth,
  type TurnStreamEvent,
  type TurnSurface,
  type TurnTrigger,
} from "@tetherbox/core";
import type { LlmProxyFailure } from "../proxy/llm-proxy.ts";
import { runAgent, TurnTimeoutError } from "./agent-spawner.ts";
import { classifyRunFailure } from "./run-error-classifier.ts";
import type { DaemonConfig } from "../config.ts";
import type { RunTable } from "../db/runs.ts";
import type { SessionTable } from "../db/sessions.ts";
import type { AppSettingsTable } from "../db/settings.ts";
import type { BotTable } from "../db/bots.ts";
import type { DaemonEvent, DaemonEventBus } from "../events.ts";
import type { McpElicitationStore } from "./elicitations.ts";
import type { LlmOAuth } from "../credentials/llm-oauth.ts";
import type { IntegrationRegistry, LoadedIntegrations } from "../bots/integrations.ts";
import type { LoadedBot, BotRegistry } from "../bots/registry.ts";
import type { Telemetry, TurnTelemetryStatus } from "../telemetry.ts";
import { readSessionTranscript, sessionTranscriptPath } from "./transcript.ts";

const MAX_SESSION_TITLE_CHARS = 80;

export const DEFAULT_SESSION_TITLE = "New session";

function sessionTitleFromText(text: string): string {
  const compact = text.trim().replace(/\s+/g, " ");

  if (compact.length <= MAX_SESSION_TITLE_CHARS) {
    return compact;
  }

  return `${compact.slice(0, MAX_SESSION_TITLE_CHARS - 1).trimEnd()}…`;
}

function sessionTitleFromUserMessage(text: string, attachments: readonly TurnAttachment[]): string {
  if (text.trim() !== "") {
    return sessionTitleFromText(text);
  }

  const [first, ...rest] = attachments;

  if (first === undefined) {
    return DEFAULT_SESSION_TITLE;
  }

  return sessionTitleFromText(
    rest.length === 0 ? first.name : `${first.name} (+${rest.length} more)`,
  );
}

type LiveRunEvent = Extract<
  DaemonEvent,
  { kind: "turn_started" | "turn_event" | "mcp_elicitation_requested" }
>;
type TurnEventMessage = Extract<DaemonEvent, { kind: "turn_event" }>;

function mergeDeltas(
  previous: TurnStreamEvent,
  next: TurnStreamEvent,
): TurnStreamEvent | undefined {
  if (previous.kind === "text_delta" && next.kind === "text_delta") {
    return { kind: "text_delta", delta: previous.delta + next.delta };
  }

  if (previous.kind === "thinking_delta" && next.kind === "thinking_delta") {
    return { kind: "thinking_delta", delta: previous.delta + next.delta };
  }

  return undefined;
}

type TurnPriority = "interactive" | "background";

function turnPriority(trigger: TurnTrigger): TurnPriority {
  switch (trigger.kind) {
    case "user":
    case "agent":
    case "channel":
    case "run_finished":
      return "interactive";
    case "cron":
    case "webhook":
    case "poll":
    case "reminder":
      return "background";
    default: {
      const exhaustive: never = trigger;

      return exhaustive;
    }
  }
}

interface ActiveRun {
  context: RunContext;
  runToken: string;
  controller: AbortController;
  model: ModelSelection;
  lastProxyFailure?: LlmProxyFailure;
}

interface QueuedTurn {
  botId: BotId;
  sessionId: SessionId;
  runId: RunId;
  trigger: TurnTrigger;
  model: ModelSelection | undefined;
  priority: TurnPriority;
  seq: number;
  resolveDone: () => void;
}

interface ActiveExecution {
  runId: RunId;
  botId: BotId;
  controller: AbortController;
  abortable: boolean;
  done: Promise<void>;
}

export interface SettledTurn {
  botId: BotId;
  sessionId: SessionId;
  trigger: TurnTrigger;
  run: RunRecord;
}

const APP_SURFACE: TurnSurface = { kind: "app" };

export interface TurnRunnerDeps {
  config: DaemonConfig;
  registry: BotRegistry;
  llmOAuth: LlmOAuth;
  sessions: SessionTable;
  runs: RunTable;
  bots: BotTable;
  settings: AppSettingsTable;
  events: DaemonEventBus;
  elicitations: McpElicitationStore;
  integrations: IntegrationRegistry;
  telemetry: Telemetry;
  runAgent?: typeof runAgent;
  surfaceFor?(sessionId: SessionId): TurnSurface | undefined;
  onTurnSettled?(turn: SettledTurn): void;
  onIntegrationsReloaded(loaded: LoadedIntegrations): Promise<void>;
  onBotReloaded(bot: LoadedBot): Promise<BotIssue[]>;
}

function deriveSessionTitle(trigger: Extract<TurnTrigger, { kind: SessionTriggerKind }>): string {
  switch (trigger.kind) {
    case "user":
      return sessionTitleFromUserMessage(trigger.text, trigger.attachments);
    case "cron":
      return `Cron: ${trigger.job}`;
    case "webhook":
      return `Webhook: ${trigger.hook}`;
    case "agent":
      return sessionTitleFromText(trigger.text);
    case "channel":
      return `${CHANNEL_PROVIDER_LABELS[trigger.provider]}: ${trigger.peerName}`;
    default: {
      const exhaustive: never = trigger;

      return exhaustive;
    }
  }
}

/**
 * Runs agent turns sequentially within each session while capping global concurrency across
 * sessions and bots. Live Pi events stream over `events`, and session state is persisted in SQLite.
 */
export class TurnRunner {
  readonly #deps: TurnRunnerDeps;
  readonly #runAgent: typeof runAgent;
  readonly #runsByToken = new Map<string, ActiveRun>();
  readonly #runsById = new Map<RunId, ActiveRun>();
  readonly #activeBySession = new Map<SessionId, ActiveRun>();
  readonly #activeExecutions = new Map<SessionId, ActiveExecution>();
  readonly #sessionQueues = new Map<SessionId, QueuedTurn[]>();
  readonly #deletedSessions = new Set<SessionId>();
  readonly #deletingBots = new Set<BotId>();
  readonly #liveEvents = new Map<RunId, LiveRunEvent[]>();
  #runningCount = 0;
  #nextSeq = 0;
  #closing = false;

  constructor(deps: TurnRunnerDeps) {
    this.#deps = deps;
    this.#runAgent = deps.runAgent ?? runAgent;
  }

  liveRunEvents(): LiveRunEvent[] {
    const turnEvents = [...this.#liveEvents.values()]
      .flat()
      .filter((event) =>
        event.kind === "mcp_elicitation_requested"
          ? !this.#deletedSessions.has(event.elicitation.sessionId)
          : !this.#deletedSessions.has(event.sessionId),
      );
    const elicitationEvents = this.#deps.elicitations
      .pendingEvents()
      .filter((event) => !this.#deletedSessions.has(event.elicitation.sessionId));

    return [...turnEvents, ...elicitationEvents];
  }

  enqueue(
    botId: BotId,
    trigger: TurnTrigger,
    options: { sessionId?: SessionId | undefined; model?: ModelSelection | undefined } = {},
  ): { sessionId: SessionId; run: RunRecord; done: Promise<void> } {
    const { sessionId: existingSessionId, model } = options;

    if (this.#closing || this.#deletingBots.has(botId)) {
      throw new RpcError(409, `bot "${botId}" is not accepting turns`);
    }

    if (existingSessionId !== undefined && this.#deletedSessions.has(existingSessionId)) {
      throw new RpcError(404, `session "${existingSessionId}" was deleted`);
    }

    const sessionId = existingSessionId ?? sessionIdSchema.parse(randomUUID());
    const existing = this.#deps.sessions.get(sessionId);

    if (existing !== undefined && existing.botId !== botId) {
      throw new RpcError(
        409,
        `session "${sessionId}" belongs to bot "${existing.botId}", not "${botId}"`,
      );
    }

    if (existing === undefined) {
      if (
        trigger.kind === "poll" ||
        trigger.kind === "reminder" ||
        trigger.kind === "run_finished"
      ) {
        throw new RpcError(404, `session "${sessionId}" not found`);
      }

      const created = this.#deps.sessions.create({
        id: sessionId,
        botId,
        title: deriveSessionTitle(trigger),
        triggerKind: trigger.kind,
        model: model ?? null,
      });

      this.#deps.events.emit({ kind: "session_updated", session: created });
    } else {
      if (
        existing.title === DEFAULT_SESSION_TITLE &&
        (trigger.kind === "user" || trigger.kind === "agent")
      ) {
        const renamed = this.#deps.sessions.rename(sessionId, deriveSessionTitle(trigger));

        if (renamed !== undefined) {
          this.#deps.events.emit({ kind: "session_updated", session: renamed });
        }
      }

      if (existing.archivedAt !== null) {
        const unarchived = this.#deps.sessions.setArchived(sessionId, false);

        if (unarchived !== undefined) {
          this.#deps.events.emit({ kind: "session_updated", session: unarchived });
        }
      }

      if (model !== undefined) {
        const updated = this.#deps.sessions.setModelIfUnset(sessionId, model);

        if (updated !== undefined) {
          this.#deps.events.emit({ kind: "session_updated", session: updated });
        }
      }
    }

    const run = this.#deps.runs.create(runIdSchema.parse(randomUUID()), sessionId);
    let resolveDone!: () => void;
    const done = new Promise<void>((resolve) => {
      resolveDone = resolve;
    });
    const turn: QueuedTurn = {
      botId,
      sessionId,
      runId: run.id,
      trigger,
      model,
      priority: turnPriority(trigger),
      seq: this.#nextSeq++,
      resolveDone,
    };
    const queue = this.#sessionQueues.get(sessionId);

    if (queue !== undefined) {
      queue.push(turn);
    } else {
      this.#sessionQueues.set(sessionId, [turn]);
    }

    this.#drain();

    return { sessionId, run, done };
  }

  isRunning(sessionId: SessionId): boolean {
    return this.#activeBySession.has(sessionId);
  }

  abort(sessionId: SessionId): boolean {
    let aborted = false;
    const execution = this.#activeExecutions.get(sessionId);

    if (execution !== undefined && execution.abortable) {
      const run = this.#activeBySession.get(sessionId);

      if (run !== undefined) {
        this.#revokeRun(run);
        this.#deps.elicitations.cancelRun(run.context.runId);
      }

      execution.controller.abort();
      aborted = true;
    }

    if (this.#abortQueued(sessionId)) {
      aborted = true;
    }

    return aborted;
  }

  async cancelSession(sessionId: SessionId): Promise<void> {
    this.#deletedSessions.add(sessionId);
    this.#deps.elicitations.cancelSession(sessionId);
    this.abort(sessionId);

    const execution = this.#activeExecutions.get(sessionId);

    if (execution !== undefined) {
      await execution.done;
    }
  }

  async cancelBot(botId: BotId, sessionIds: readonly SessionId[]): Promise<void> {
    this.#deletingBots.add(botId);

    const targets = new Set<SessionId>(sessionIds);

    for (const [sessionId, queue] of this.#sessionQueues) {
      if (queue.some((turn) => turn.botId === botId)) {
        targets.add(sessionId);
      }
    }

    for (const [sessionId, execution] of this.#activeExecutions) {
      if (execution.botId === botId) {
        targets.add(sessionId);
      }
    }

    for (const [sessionId, run] of this.#activeBySession) {
      if (run.context.botId === botId) {
        targets.add(sessionId);
      }
    }

    await Promise.all([...targets].map((sessionId) => this.cancelSession(sessionId)));
  }

  finishBotDeletion(botId: BotId): void {
    this.#deletingBots.delete(botId);
  }

  async shutdown(): Promise<void> {
    this.#closing = true;

    for (const sessionId of this.#sessionQueues.keys()) {
      this.#abortQueued(sessionId);
    }

    for (const sessionId of this.#activeExecutions.keys()) {
      this.abort(sessionId);
    }

    await Promise.allSettled(
      [...this.#activeExecutions.values()].map((execution) => execution.done),
    );
  }

  #abortQueued(sessionId: SessionId): boolean {
    const queued = this.#sessionQueues.get(sessionId);

    if (queued === undefined || queued.length === 0) {
      return false;
    }

    this.#sessionQueues.delete(sessionId);

    for (const turn of queued) {
      this.#abortUnstarted(turn);
    }

    return true;
  }

  #pickNextTurn(): QueuedTurn | undefined {
    let best: QueuedTurn | undefined;

    for (const [sessionId, queue] of this.#sessionQueues) {
      if (this.#activeExecutions.has(sessionId)) {
        continue;
      }

      const candidate = queue[0];

      if (candidate === undefined) {
        continue;
      }

      if (best === undefined || this.#hasHigherPriority(candidate, best)) {
        best = candidate;
      }
    }

    return best;
  }

  #hasHigherPriority(candidate: QueuedTurn, current: QueuedTurn): boolean {
    if (candidate.priority !== current.priority) {
      return candidate.priority === "interactive";
    }

    return candidate.seq < current.seq;
  }

  #shiftSessionQueue(sessionId: SessionId): void {
    const queue = this.#sessionQueues.get(sessionId);

    if (queue === undefined) {
      return;
    }

    queue.shift();

    if (queue.length === 0) {
      this.#sessionQueues.delete(sessionId);
    }
  }

  drainQueue(): void {
    this.#drain();
  }

  #drain(): void {
    const maxConcurrentTurns = this.#deps.settings.get().maxConcurrentTurns;

    while (this.#runningCount < maxConcurrentTurns) {
      const next = this.#pickNextTurn();

      if (next === undefined) {
        return;
      }

      this.#shiftSessionQueue(next.sessionId);

      if (this.#isCancelled(next.botId, next.sessionId)) {
        this.#abortUnstarted(next);
        continue;
      }

      this.#startTurn(next);
    }
  }

  #startTurn(turn: QueuedTurn): void {
    this.#runningCount += 1;
    const controller = new AbortController();
    const execution: ActiveExecution = {
      runId: turn.runId,
      botId: turn.botId,
      controller,
      abortable: true,
      done: Promise.resolve(),
    };

    const done = (async () => {
      await Promise.resolve();

      try {
        if (controller.signal.aborted || this.#isCancelled(turn.botId, turn.sessionId)) {
          this.#deps.runs.finish(turn.runId, { status: "aborted" });

          return;
        }

        await this.#run(
          turn.botId,
          turn.sessionId,
          turn.runId,
          turn.trigger,
          turn.model,
          execution,
        );
      } catch (error: unknown) {
        console.error(`turn for bot ${turn.botId} session ${turn.sessionId} failed`, error);
        const runError: RunError = { kind: "unknown" };
        const errorMessage = formatRunError(runError);

        this.#deps.runs.finish(turn.runId, {
          status: "failed",
          errorMessage,
          error: runError,
        });
        this.#setSessionStatus(turn.sessionId, "error", errorMessage, runError);
      } finally {
        execution.abortable = false;
        this.#runningCount -= 1;

        if (this.#activeExecutions.get(turn.sessionId) === execution) {
          this.#activeExecutions.delete(turn.sessionId);
        }

        turn.resolveDone();
        this.#notifySettled(turn);
        this.#drain();
      }
    })();

    execution.done = done;
    this.#activeExecutions.set(turn.sessionId, execution);
  }

  #abortUnstarted(turn: QueuedTurn): void {
    this.#deps.runs.finish(turn.runId, { status: "aborted" });
    turn.resolveDone();
    this.#notifySettled(turn);
  }

  #notifySettled(turn: QueuedTurn): void {
    const run = this.#deps.runs.get(turn.runId);

    if (run === undefined || this.#deps.onTurnSettled === undefined) {
      return;
    }

    try {
      this.#deps.onTurnSettled({
        botId: turn.botId,
        sessionId: turn.sessionId,
        trigger: turn.trigger,
        run,
      });
    } catch (error) {
      console.error(`turn settled handler failed for run ${turn.runId}`, error);
    }
  }

  resolveRun(token: string): RunContext | undefined {
    return this.#runsByToken.get(token)?.context;
  }

  resolveRunModel(runId: RunId): ModelSelection | undefined {
    return this.#runsById.get(runId)?.model;
  }

  recordLlmProxyFailure(runId: RunId, failure: LlmProxyFailure): void {
    const run = this.#runsById.get(runId);

    if (run !== undefined) {
      run.lastProxyFailure = failure;
    }
  }

  clearLlmProxyFailure(runId: RunId): void {
    const run = this.#runsById.get(runId);

    if (run !== undefined) {
      delete run.lastProxyFailure;
    }
  }

  #isCancelled(botId: BotId, sessionId: SessionId): boolean {
    return this.#closing || this.#deletedSessions.has(sessionId) || this.#deletingBots.has(botId);
  }

  #revokeRun(run: ActiveRun): void {
    this.#runsByToken.delete(run.runToken);
    this.#runsById.delete(run.context.runId);
  }

  async #modelAuth(model: ModelSelection): Promise<TurnModelAuth | undefined> {
    switch (model.auth) {
      case "api-key":
        return { kind: "run-token-key" };
      case "oauth":
        return this.#deps.llmOAuth.agentAuth(model.provider);
      default: {
        const exhaustive: never = model.auth;

        return exhaustive;
      }
    }
  }

  #failBeforeStart(sessionId: SessionId, runId: RunId, error: RunError): void {
    const errorMessage = formatRunError(error);

    this.#deps.runs.finish(runId, { status: "failed", errorMessage, error });
    this.#setSessionStatus(sessionId, "error", errorMessage, error);
  }

  #setSessionStatus(
    sessionId: SessionId,
    status: "idle" | "running" | "error",
    errorMessage: string | null,
    error: RunError | null,
  ): void {
    if (this.#deletedSessions.has(sessionId)) {
      return;
    }

    const updated = this.#deps.sessions.updateStatus(sessionId, { status, errorMessage, error });

    if (updated !== undefined) {
      this.#deps.events.emit({ kind: "session_updated", session: updated });
    }
  }

  #markUnreadAlert(sessionId: SessionId): void {
    if (this.#deletedSessions.has(sessionId)) {
      return;
    }

    const updated = this.#deps.sessions.markUnreadAlert(sessionId);

    if (updated !== undefined) {
      this.#deps.events.emit({ kind: "session_updated", session: updated });
    }
  }

  #botModel(botId: BotId): ModelSelection | undefined {
    return this.#deps.bots.get(botId).model ?? this.#deps.settings.get().defaultModel ?? undefined;
  }

  #resolveModel(sessionId: SessionId, botId: BotId): ModelSelection | undefined {
    return this.#deps.sessions.get(sessionId)?.model ?? this.#botModel(botId);
  }

  async #run(
    botId: BotId,
    sessionId: SessionId,
    runId: RunId,
    trigger: TurnTrigger,
    requestedModel: ModelSelection | undefined,
    execution: ActiveExecution,
  ): Promise<void> {
    const { config, registry, events } = this.#deps;
    const bot = registry.get(botId);

    if (bot === undefined) {
      this.#failBeforeStart(sessionId, runId, { kind: "bot_not_loaded", botId });

      return;
    }

    let model: ModelSelection | undefined;

    try {
      model = requestedModel ?? this.#resolveModel(sessionId, botId);
    } catch (error) {
      console.error(`could not resolve the model for session ${sessionId}`, error);
      this.#failBeforeStart(sessionId, runId, { kind: "unknown" });

      return;
    }

    if (model === undefined) {
      this.#failBeforeStart(sessionId, runId, { kind: "model_not_configured" });

      return;
    }

    const runToken = randomBytes(32).toString("base64url");
    const { controller } = execution;
    const run: ActiveRun = {
      context: { runId, botId, sessionId },
      runToken,
      controller,
      model,
    };

    // Register before any await so abort/cancelSession sees the run during auth and mkdir.
    this.#activeBySession.set(sessionId, run);

    let started = false;
    let timedOut = false;
    let integrationTurnStarted = false;
    let enabledIntegrations: IntegrationRef[] = [];
    let producedText = false;
    let finishStatus: "idle" | "error" = "idle";
    let finishError: RunError | null = null;
    let turnErrorMessage: string | undefined;
    let finalText: string | null = null;
    let baselineEntryCount = 0;
    let leaf: SessionLeaf | null = null;

    try {
      let modelAuth: TurnModelAuth | undefined;

      try {
        modelAuth = await this.#modelAuth(model);
      } catch (error) {
        console.error(`could not resolve model auth for bot ${botId}`, error);
        finishStatus = "error";
        finishError = { kind: "provider_auth_expired", provider: model.provider };

        return;
      }

      if (controller.signal.aborted || this.#isCancelled(botId, sessionId)) {
        return;
      }

      if (modelAuth === undefined) {
        finishStatus = "error";
        finishError = {
          kind: "provider_auth_missing",
          provider: model.provider,
          auth: "oauth",
        };

        return;
      }

      const sessionFile = sessionTranscriptPath(config.sessionsDir, botId, sessionId);

      await mkdir(dirname(sessionFile), { recursive: true });

      baselineEntryCount = (await readSessionTranscript(config.sessionsDir, botId, sessionId))
        .length;

      if (controller.signal.aborted || this.#isCancelled(botId, sessionId)) {
        return;
      }

      enabledIntegrations = await this.#deps.integrations.beginTurn(runId, botId);

      integrationTurnStarted = true;
      if (controller.signal.aborted || this.#isCancelled(botId, sessionId)) {
        return;
      }

      leaf = this.#deps.sessions.get(sessionId)?.leaf ?? null;
      this.#runsByToken.set(runToken, run);
      this.#runsById.set(runId, run);
      started = true;
      this.#deps.runs.markRunning(runId);
      this.#setSessionStatus(sessionId, "running", null, null);
      const turnStarted: LiveRunEvent = {
        kind: "turn_started",
        botId,
        sessionId,
        runId,
        trigger,
        baselineEntryCount,
        leaf,
      };

      this.#liveEvents.set(runId, [turnStarted]);
      events.emit(turnStarted);

      const record = this.#deps.bots.get(botId);

      await this.#runAgent(
        config.agent,
        {
          runId,
          runToken,
          botId,
          botName: record.name,
          botDescription: record.description,
          sessionId,
          botDir: bot.dir,
          integrationsDir: this.#deps.integrations.dir,
          enabledIntegrations,
          sessionFile,
          socketPath: config.socketPath,
          model,
          modelAuth,
          trigger,
          surface: this.#deps.surfaceFor?.(sessionId) ?? APP_SURFACE,
          leaf,
          timezone: this.#deps.settings.userTimezone(),
        },
        {
          signal: controller.signal,
          onEvent: (event) => {
            if (event.kind === "turn_error") {
              turnErrorMessage = event.message;

              return;
            }

            if (event.kind === "module_issues") {
              const enabledModuleIds = enabledIntegrations.flatMap((ref) =>
                ref.kind === "module" ? [ref.id] : [],
              );

              this.#deps.integrations.recordModuleIssues(enabledModuleIds, event.issues);

              return;
            }

            if (event.kind === "turn_end") {
              finalText = event.finalText;
            }

            if (event.kind === "text_delta" && event.delta.trim() !== "") {
              producedText = true;
            }

            if (!this.#deletedSessions.has(sessionId)) {
              this.#emitTurnEvent({ kind: "turn_event", botId, sessionId, runId, event });
            }
          },
        },
      );
    } catch (error) {
      if (!controller.signal.aborted) {
        console.error(`run ${runId} for bot ${botId} session ${sessionId} failed`, error);
        timedOut = error instanceof TurnTimeoutError;
        finishStatus = "error";
        finishError = classifyRunFailure({
          error,
          model,
          proxyFailure: run.lastProxyFailure,
          turnErrorMessage,
        });
      }
    } finally {
      this.#deps.elicitations.cancelRun(runId);
      this.#liveEvents.delete(runId);
      this.#revokeRun(run);

      if (integrationTurnStarted) {
        try {
          const loaded = await this.#deps.integrations.finishTurn(runId, botId);

          for (const issue of loaded.issues) {
            console.warn(`${issue.file}: ${issue.message}`);
          }

          await this.#deps.onIntegrationsReloaded(loaded);
        } catch (error) {
          console.error(`Could not reload integrations after turn ${runId}`, error);
        }
      }

      execution.abortable = false;

      if (this.#activeBySession.get(sessionId) === run) {
        this.#activeBySession.delete(sessionId);
      }

      if (started && leaf !== null && !this.#deletedSessions.has(sessionId)) {
        try {
          const afterEntries = await readSessionTranscript(config.sessionsDir, botId, sessionId);

          if (afterEntries.length > baselineEntryCount) {
            const cleared = this.#deps.sessions.updateLeaf(sessionId, null);

            if (cleared !== undefined) {
              events.emit({ kind: "session_updated", session: cleared });
            }
          }
        } catch (error) {
          console.error(`could not inspect transcript after run ${runId}`, error);
        }
      }

      const finishErrorMessage = finishError === null ? null : formatRunError(finishError);
      const outcome: RunOutcome =
        finishError !== null && finishErrorMessage !== null
          ? { status: "failed", errorMessage: finishErrorMessage, error: finishError }
          : started && !controller.signal.aborted
            ? { status: "completed", finalText }
            : { status: "aborted" };

      this.#deps.runs.finish(runId, outcome);

      if (started || finishStatus === "error") {
        this.#setSessionStatus(sessionId, finishStatus, finishErrorMessage, finishError);
      }

      if (producedText && trigger.kind !== "user" && !controller.signal.aborted) {
        this.#markUnreadAlert(sessionId);
      }

      if (started) {
        const turnStatus: TurnTelemetryStatus = controller.signal.aborted
          ? "aborted"
          : timedOut
            ? "timed_out"
            : finishStatus === "error"
              ? "failed"
              : "completed";

        this.#deps.telemetry.captureTurnCompleted({
          botId,
          model,
          triggerKind: trigger.kind,
          status: turnStatus,
          enabledIntegrations,
        });
      }

      if (started && !this.#deletedSessions.has(sessionId)) {
        events.emit({
          kind: "turn_finished",
          botId,
          sessionId,
          runId,
          status: finishStatus,
          errorMessage: finishErrorMessage,
          error: finishError,
        });
      }
    }

    if (!this.#closing && !this.#deletingBots.has(botId)) {
      await this.#reloadAfterRun(botId);
    }
  }

  #emitTurnEvent(event: TurnEventMessage): void {
    const buffered = this.#liveEvents.get(event.runId);

    if (buffered === undefined) {
      return;
    }

    const last = buffered.at(-1);
    const merged = last?.kind === "turn_event" ? mergeDeltas(last.event, event.event) : undefined;

    if (last?.kind === "turn_event" && merged !== undefined) {
      buffered[buffered.length - 1] = { ...last, event: merged };
    } else {
      const update = event.event;

      if (update.kind === "tool_update") {
        const superseded = buffered.findIndex(
          (entry) =>
            entry.kind === "turn_event" &&
            entry.event.kind === "tool_update" &&
            entry.event.toolCallId === update.toolCallId,
        );

        if (superseded !== -1) {
          buffered.splice(superseded, 1);
        }
      }

      buffered.push(event);
    }

    this.#deps.events.emit(event);
  }

  async #reloadAfterRun(botId: BotId): Promise<void> {
    if (this.#deletingBots.has(botId)) {
      return;
    }

    const load = await this.#deps.registry.reload(botId);

    if (this.#deletingBots.has(botId)) {
      return;
    }

    const issues =
      load.kind === "loaded"
        ? [...load.issues, ...(await this.#deps.onBotReloaded(load.bot))]
        : load.issues;

    for (const issue of issues) {
      console.warn(`bot ${botId} config issue: ${issue.file}: ${issue.message}`);
    }
  }
}
