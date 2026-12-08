import { randomUUID } from "node:crypto";
import {
  DEFAULT_MCP_ELICITATION_POLICY,
  resolveAutoApprovedElicitation,
  RpcError,
  validateMcpElicitationContent,
  type BotId,
  type DaemonEvent,
  type EntryName,
  type McpElicitationCreateInput,
  type McpElicitationPolicy,
  type McpElicitationResponse,
  type PendingMcpElicitation,
  type RunContext,
  type RunId,
  type SessionId,
} from "@tetherbox/core";
import type { DaemonEventBus } from "../events.ts";

const DEFAULT_ELICITATION_TIMEOUT_MS = 10 * 60_000;

interface PendingEntry {
  elicitation: PendingMcpElicitation;
  settle(response: McpElicitationResponse): void;
}

export type McpElicitationPolicyResolver = (
  botId: BotId,
  serverName: EntryName,
) => McpElicitationPolicy;

export class McpElicitationStore {
  readonly #events: DaemonEventBus;
  readonly #timeoutMs: number;
  readonly #getPolicy: McpElicitationPolicyResolver;
  readonly #pending = new Map<string, PendingEntry>();

  constructor({
    events,
    timeoutMs = DEFAULT_ELICITATION_TIMEOUT_MS,
    getPolicy = () => DEFAULT_MCP_ELICITATION_POLICY,
  }: {
    events: DaemonEventBus;
    timeoutMs?: number;
    getPolicy?: McpElicitationPolicyResolver;
  }) {
    this.#events = events;
    this.#timeoutMs = timeoutMs;
    this.#getPolicy = getPolicy;
  }

  request(
    run: RunContext,
    input: McpElicitationCreateInput,
    signal?: AbortSignal,
  ): Promise<McpElicitationResponse> {
    if (signal?.aborted) {
      return Promise.resolve({ action: "cancel" });
    }

    if (this.#getPolicy(run.botId, input.serverName) === "always_allow") {
      const autoApproved = resolveAutoApprovedElicitation(input.requestedSchema);

      if (autoApproved !== null) {
        console.info(
          `auto-approved MCP elicitation for server=${input.serverName} bot=${run.botId} session=${run.sessionId} run=${run.runId}`,
        );

        return Promise.resolve(autoApproved);
      }
    }

    const id = randomUUID();
    const elicitation: PendingMcpElicitation = {
      id,
      botId: run.botId,
      sessionId: run.sessionId,
      runId: run.runId,
      serverName: input.serverName,
      message: input.message,
      requestedSchema: input.requestedSchema,
      createdAt: new Date().toISOString(),
    };

    const { promise, resolve } = Promise.withResolvers<McpElicitationResponse>();
    let settled = false;

    const cleanup = () => {
      clearTimeout(timer);
      signal?.removeEventListener("abort", onAbort);
    };

    const settle = (response: McpElicitationResponse) => {
      if (settled) {
        return;
      }

      settled = true;
      cleanup();
      this.#pending.delete(id);
      this.#events.emit({
        kind: "mcp_elicitation_resolved",
        botId: elicitation.botId,
        sessionId: elicitation.sessionId,
        runId: elicitation.runId,
        elicitationId: id,
      });
      resolve(response);
    };

    const onAbort = () => {
      settle({ action: "cancel" });
    };

    const timer = setTimeout(() => {
      settle({ action: "cancel" });
    }, this.#timeoutMs);

    timer.unref();
    signal?.addEventListener("abort", onAbort, { once: true });

    this.#pending.set(id, { elicitation, settle });
    this.#events.emit({ kind: "mcp_elicitation_requested", elicitation });

    return promise;
  }

  respond(
    sessionId: SessionId,
    elicitationId: string,
    response: McpElicitationResponse,
  ): { resolved: true } {
    const entry = this.#pending.get(elicitationId);

    if (entry === undefined || entry.elicitation.sessionId !== sessionId) {
      throw new RpcError(404, `pending elicitation "${elicitationId}" not found`);
    }

    if (response.action === "accept") {
      const error = validateMcpElicitationContent(
        entry.elicitation.requestedSchema,
        response.content,
      );

      if (error !== null) {
        throw new RpcError(400, error);
      }
    }

    entry.settle(response);

    return { resolved: true };
  }

  pendingEvents(): Extract<DaemonEvent, { kind: "mcp_elicitation_requested" }>[] {
    return [...this.#pending.values()].map(({ elicitation }) => ({
      kind: "mcp_elicitation_requested",
      elicitation,
    }));
  }

  cancelRun(runId: RunId): void {
    for (const entry of Array.from(this.#pending.values())) {
      if (entry.elicitation.runId === runId) {
        entry.settle({ action: "cancel" });
      }
    }
  }

  cancelSession(sessionId: SessionId): void {
    for (const entry of Array.from(this.#pending.values())) {
      if (entry.elicitation.sessionId === sessionId) {
        entry.settle({ action: "cancel" });
      }
    }
  }

  stopAll(): void {
    for (const entry of Array.from(this.#pending.values())) {
      entry.settle({ action: "cancel" });
    }
  }
}
