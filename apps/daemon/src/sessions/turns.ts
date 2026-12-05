import { randomBytes, randomUUID } from "node:crypto";
import { mkdir } from "node:fs/promises";
import { dirname } from "node:path";
import {
  RpcError,
  runIdSchema,
  sessionIdSchema,
  type IntegrationRef,
  type ModelSelection,
  type BotId,
  type BotIssue,
  type RunContext,
  type RunId,
  type RunOutcome,
  type RunRecord,
  type SessionId,
  type SessionLeaf,
  type SessionTriggerKind,
  type TurnAttachment,
  type TurnModelAuth,
  type TurnStreamEvent,
  type TurnTrigger,
} from "@tetherbox/core";
import { runAgent, TurnTimeoutError } from "./agent-spawner.ts";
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

interface ActiveRun {
  context: RunContext;
  runToken: string;
  controller: AbortController;
  model: ModelSelection;
}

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
  onIntegrationsReloaded(loaded: LoadedIntegrations): Promise<void>;
  onBotReloaded(bot: LoadedBot): Promise<BotIssue[]>;
}

function deriveSessionTitle(trigger: Extract<TurnTrigger, { kind: SessionTriggerKind }>): string {
  switch (trigger.kind) {
    case "user":
      return sessionTitleFromUserMessage(trigger.text, trigger.attachments);
    case "welcome":
      return "Getting started";
    case "cron":
      return `Cron: ${trigger.job}`;
    case "webhook":
      return `Webhook: ${trigger.hook}`;
    case "agent":
      return sessionTitleFromText(trigger.text);
    default: {
      const exhaustive: never = trigger;

      return exhaustive;
    }
  }
}

/**
 * Runs agent turns sequentially within each session while allowing separate sessions to run in
 * parallel. Live Pi events stream over `events`, and session state is persisted in SQLite.
 */
export class TurnRunner {
  readonly #deps: TurnRunnerDeps;
  readonly #runsByToken = new Map<string, ActiveRun>();
  readonly #runsById = new Map<RunId, ActiveRun>();
  readonly #activeBySession = new Map<SessionId, ActiveRun>();
  readonly #queues = new Map<SessionId, Promise<void>>();
  readonly #queuedBot = new Map<SessionId, BotId>();
  readonly #deletedSessions = new Set<SessionId>();
  readonly #deletingBots = new Set<BotId>();
  readonly #liveEvents = new Map<RunId, LiveRunEvent[]>();
  #closing = false;

  constructor(deps: TurnRunnerDeps) {
    this.#deps = deps;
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
  ): { sessionId: SessionId; run: RunRecord } {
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
      if (trigger.kind === "poll" || trigger.kind === "reminder") {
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
    const previous = this.#queues.get(sessionId) ?? Promise.resolve();
    const next = previous
      .then(async () => {
        if (this.#isCancelled(botId, sessionId)) {
          this.#deps.runs.finish(run.id, { status: "aborted" });

          return;
        }

        await this.#run(botId, sessionId, run.id, trigger, model);
      })
      .catch((error: unknown) => {
        console.error(`turn for bot ${botId} session ${sessionId} failed`, error);
        this.#deps.runs.finish(run.id, {
          status: "failed",
          errorMessage: "This run failed before it finished. Check the daemon logs.",
        });
      })
      .finally(() => {
        if (this.#queues.get(sessionId) === next) {
          this.#queues.delete(sessionId);
          this.#queuedBot.delete(sessionId);
        }
      });

    this.#queues.set(sessionId, next);
    this.#queuedBot.set(sessionId, botId);

    return { sessionId, run };
  }

  startWelcome(botId: BotId): SessionId | null {
    try {
      const model = this.#botModel(botId);

      return model === undefined
        ? null
        : this.enqueue(botId, { kind: "welcome" }, { model }).sessionId;
    } catch (error) {
      console.error(`could not start the welcome session for bot ${botId}`, error);

      return null;
    }
  }

  isRunning(sessionId: SessionId): boolean {
    return this.#activeBySession.has(sessionId);
  }

  abort(sessionId: SessionId): boolean {
    const run = this.#activeBySession.get(sessionId);

    if (run === undefined) {
      return false;
    }

    this.#revokeRun(run);
    run.controller.abort();

    return true;
  }

  async cancelSession(sessionId: SessionId): Promise<void> {
    this.#deletedSessions.add(sessionId);
    this.#deps.elicitations.cancelSession(sessionId);
    this.abort(sessionId);

    const pending = this.#queues.get(sessionId);

    if (pending !== undefined) {
      await pending;
    }
  }

  async cancelBot(botId: BotId, sessionIds: readonly SessionId[]): Promise<void> {
    this.#deletingBots.add(botId);

    const targets = new Set<SessionId>(sessionIds);

    for (const [sessionId, queuedBotId] of this.#queuedBot) {
      if (queuedBotId === botId) {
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

    for (const sessionId of this.#activeBySession.keys()) {
      this.abort(sessionId);
    }

    await Promise.allSettled(this.#queues.values());
  }

  resolveRun(token: string): RunContext | undefined {
    return this.#runsByToken.get(token)?.context;
  }

  resolveRunModel(runId: RunId): ModelSelection | undefined {
    return this.#runsById.get(runId)?.model;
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

  #failBeforeStart(sessionId: SessionId, runId: RunId, errorMessage: string): void {
    this.#deps.runs.finish(runId, { status: "failed", errorMessage });
    this.#setSessionStatus(sessionId, "error", errorMessage);
  }

  #setSessionStatus(
    sessionId: SessionId,
    status: "idle" | "running" | "error",
    errorMessage: string | null,
  ): void {
    if (this.#deletedSessions.has(sessionId)) {
      return;
    }

    const updated = this.#deps.sessions.updateStatus(sessionId, { status, errorMessage });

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
  ): Promise<void> {
    const { config, registry, events } = this.#deps;
    const bot = registry.get(botId);

    if (bot === undefined) {
      this.#failBeforeStart(sessionId, runId, `Bot "${botId}" is not loaded.`);

      return;
    }

    let model: ModelSelection | undefined;

    try {
      model = requestedModel ?? this.#resolveModel(sessionId, botId);
    } catch (error) {
      console.error(`could not resolve the model for session ${sessionId}`, error);
      this.#failBeforeStart(
        sessionId,
        runId,
        "Could not read this session's model settings. Check the daemon logs.",
      );

      return;
    }

    if (model === undefined) {
      this.#failBeforeStart(
        sessionId,
        runId,
        "No model selected and no default model configured. Configure a provider and default model in Settings.",
      );

      return;
    }

    const runToken = randomBytes(32).toString("base64url");
    const controller = new AbortController();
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
    let finishError: string | null = null;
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
        finishError = `Could not load the ${model.provider} login for this bot. Check the daemon logs.`;

        return;
      }

      if (controller.signal.aborted || this.#isCancelled(botId, sessionId)) {
        return;
      }

      if (modelAuth === undefined) {
        finishStatus = "error";
        finishError = `This bot signs in to ${model.provider} with OAuth, but the daemon has no login for it.`;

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
      this.#setSessionStatus(sessionId, "running", null);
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

      await runAgent(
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
          leaf,
          timezone: this.#deps.settings.userTimezone(),
        },
        {
          signal: controller.signal,
          onEvent: (event) => {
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
        finishError = "This run failed before it finished. Check the daemon logs.";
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

      const outcome: RunOutcome =
        finishError !== null
          ? { status: "failed", errorMessage: finishError }
          : started && !controller.signal.aborted
            ? { status: "completed", finalText }
            : { status: "aborted" };

      this.#deps.runs.finish(runId, outcome);

      if (started || finishStatus === "error") {
        this.#setSessionStatus(sessionId, finishStatus, finishError);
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
          errorMessage: finishError,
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
