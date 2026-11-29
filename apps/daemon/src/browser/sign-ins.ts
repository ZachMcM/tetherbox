import { randomUUID } from "node:crypto";
import {
  BROWSER_STREAM_CLOSE,
  browserSignInIdSchema,
  browserViewerMessageSchema,
  type BrowserSignIn,
  type BrowserSignInId,
  type BrowserStreamMessage,
  type BrowserViewerMessage,
  type BrowserViewport,
  type ProfileId,
} from "@tetherbox/core";
import { z } from "zod";
import type { BrowserSessionRef, BrowserSessions } from "./sessions.ts";

const UNATTENDED_MS = 60_000;
const MAX_LIFETIME_MS = 30 * 60_000;
// The profile's Chromium exits after 15 minutes without a command. Viewer input goes over the
// stream and does not count as one.
const KEEPALIVE_MS = 5 * 60_000;
const STREAM_MAX_FPS = 15;

const streamStatusSchema = z.object({ data: z.object({ port: z.int().min(1).max(65_535) }) });
const tabListSchema = z.object({
  data: z.object({ tabs: z.array(z.object({ active: z.boolean(), targetId: z.string().min(1) })) }),
});

/** The messages of agent-browser's stream server that a viewer needs. */
const upstreamMessageSchema = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("frame"),
    seq: z.int().min(0),
    data: z.string(),
    metadata: z.object({ deviceWidth: z.number().positive(), deviceHeight: z.number().positive() }),
  }),
  z.object({ type: z.literal("url"), url: z.string() }),
  z.object({
    type: z.literal("tabs"),
    tabs: z.array(z.object({ active: z.boolean(), url: z.string() })),
  }),
]);

const targetEventSchema = z.discriminatedUnion("method", [
  z.object({
    method: z.literal("Target.targetCreated"),
    params: z.object({
      targetInfo: z.object({ targetId: z.string().min(1), openerId: z.string().optional() }),
    }),
  }),
  z.object({
    method: z.literal("Target.targetDestroyed"),
    params: z.object({ targetId: z.string().min(1) }),
  }),
]);

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

/** The agent user reports this URL, so refuse one that points anywhere but its own Chromium. */
function loopbackWebSocketUrl(raw: string): string {
  const url = URL.parse(raw.trim());

  if (url === null || url.protocol !== "ws:" || url.hostname !== "127.0.0.1") {
    throw new Error(`unexpected browser debugging address "${raw.trim()}"`);
  }

  return url.href;
}

function toStreamMessage(text: string): BrowserStreamMessage | undefined {
  const parsed = upstreamMessageSchema.safeParse(parseJson(text));

  if (!parsed.success) {
    return undefined;
  }

  const message = parsed.data;

  switch (message.type) {
    case "frame":
      return {
        kind: "frame",
        seq: message.seq,
        jpegBase64: message.data,
        width: message.metadata.deviceWidth,
        height: message.metadata.deviceHeight,
      };
    case "url":
      return { kind: "url", url: message.url };
    case "tabs": {
      const shown = message.tabs.find((tab) => tab.active);

      return shown !== undefined ? { kind: "url", url: shown.url } : undefined;
    }
    default: {
      const exhaustive: never = message;

      return exhaustive;
    }
  }
}

function toUpstreamMessages(message: BrowserViewerMessage): object[] {
  switch (message.kind) {
    case "mouse_move":
      return [
        {
          type: "input_mouse",
          eventType: "mouseMoved",
          x: message.x,
          y: message.y,
          ...(message.held !== "none" && { button: message.held }),
        },
      ];
    case "mouse_down":
    case "mouse_up":
      return [
        {
          type: "input_mouse",
          eventType: message.kind === "mouse_down" ? "mousePressed" : "mouseReleased",
          x: message.x,
          y: message.y,
          button: message.button,
          clickCount: message.clickCount,
        },
      ];
    case "wheel":
      return [
        {
          type: "input_mouse",
          eventType: "mouseWheel",
          x: message.x,
          y: message.y,
          deltaX: message.deltaX,
          deltaY: message.deltaY,
        },
      ];
    case "key_down":
    case "key_up": {
      const keyEvent = {
        type: "input_keyboard",
        eventType: message.kind === "key_down" ? "keyDown" : "keyUp",
        key: message.key,
        code: message.code,
        modifiers: message.modifiers,
      };

      // Chromium submits a form or activates a button on the character event that follows
      // Enter's key down, which the stream server does not send by itself.
      return message.kind === "key_down" && message.key === "Enter"
        ? [keyEvent, { type: "input_keyboard", eventType: "char", text: "\r" }]
        : [keyEvent];
    }
    case "text":
      return Array.from(message.text, (character) => ({
        type: "input_keyboard",
        eventType: "char",
        text: character,
      }));
    case "frame_shown":
      return [{ type: "ack", seq: message.seq }];
    default: {
      const exhaustive: never = message;

      return exhaustive;
    }
  }
}

export interface ViewerSocket {
  send(message: BrowserStreamMessage): void;
  close(code: number, reason: string): void;
}

export interface ViewerConnection {
  receive(text: string): void;
  detach(): void;
}

interface Viewer {
  socket: ViewerSocket;
  upstream: WebSocket;
}

interface ActiveSignIn {
  id: BrowserSignInId;
  ref: BrowserSessionRef;
  streamPort: number;
  /** Tabs the sign-in opened, oldest first. The viewer shows the last one. */
  tabs: string[];
  shownTab: string;
  targets: WebSocket;
  tabSwitches: Promise<void>;
  viewers: Set<Viewer>;
  unattendedTimer: NodeJS.Timeout | undefined;
  lifetimeTimer: NodeJS.Timeout;
  keepalive: NodeJS.Timeout;
}

/** A sign-in that is still running the commands that open its tab. */
interface StartingSignIn {
  profileId: ProfileId;
  cancelled: boolean;
}

/**
 * Lets the user sign in to a site in a profile's Chromium from the web app. Each sign-in opens
 * the page in its own tab and relays agent-browser's live view of that tab to viewers, which send
 * back pointer and keyboard input. Credentials go from the user's browser to the page and never
 * through a model.
 */
export class BrowserSignIns {
  readonly #sessions: BrowserSessions;
  readonly #active = new Map<BrowserSignInId, ActiveSignIn>();
  /** Each value settles once that start has registered its sign-in or cleaned up after itself. */
  readonly #starting = new Map<StartingSignIn, Promise<void>>();
  #stopped = false;

  constructor({ browserSessions }: { browserSessions: BrowserSessions }) {
    this.#sessions = browserSessions;
  }

  async start(input: {
    profileId: ProfileId;
    url: string;
    viewport: BrowserViewport;
  }): Promise<BrowserSignIn> {
    if (this.#stopped) {
      throw new Error("The daemon is shutting down.");
    }

    const starting: StartingSignIn = { profileId: input.profileId, cancelled: false };
    const opened = this.#open(input, starting);

    this.#starting.set(
      starting,
      opened.then(
        () => undefined,
        () => undefined,
      ),
    );

    try {
      return await opened;
    } finally {
      this.#starting.delete(starting);
    }
  }

  async #open(
    {
      profileId,
      url,
      viewport,
    }: {
      profileId: ProfileId;
      url: string;
      viewport: BrowserViewport;
    },
    starting: StartingSignIn,
  ): Promise<BrowserSignIn> {
    await this.endForProfile(profileId);

    const id = browserSignInIdSchema.parse(randomUUID());
    const ref: BrowserSessionRef = { profileId, session: `sign-in-${id}` };
    const command = async (args: readonly string[]): Promise<string> => {
      if (starting.cancelled) {
        throw new Error("the sign-in was cancelled");
      }

      const result = await this.#sessions.run(ref, args);

      if (result.code !== 0) {
        throw new Error(result.stderr.trim() || result.stdout.trim() || `exit code ${result.code}`);
      }

      return result.stdout;
    };

    try {
      await command(["set", "viewport", String(viewport.width), String(viewport.height)]);
      await command(["open", url]);

      const { port } = streamStatusSchema.parse(
        parseJson(await command(["stream", "status", "--json"])),
      ).data;
      const { tabs } = tabListSchema.parse(
        parseJson(await command(["tab", "list", "--json"])),
      ).data;
      const tab = tabs.find((entry) => entry.active)?.targetId;

      if (tab === undefined) {
        throw new Error("the sign-in tab did not open");
      }

      const debuggingUrl = loopbackWebSocketUrl(await command(["get", "cdp-url"]));

      if (starting.cancelled) {
        throw new Error("the sign-in was cancelled");
      }

      const targets = new WebSocket(debuggingUrl);
      const signIn: ActiveSignIn = {
        id,
        ref,
        streamPort: port,
        tabs: [tab],
        shownTab: tab,
        targets,
        tabSwitches: Promise.resolve(),
        viewers: new Set(),
        unattendedTimer: undefined,
        lifetimeTimer: setTimeout(() => void this.end(id), MAX_LIFETIME_MS),
        keepalive: setInterval(() => void this.#sessions.run(ref, ["get", "url"]), KEEPALIVE_MS),
      };

      this.#active.set(id, signIn);
      this.#followPopups(signIn);
      this.#expectViewer(signIn);

      return { id };
    } catch (error) {
      await this.#sessions.close(ref);

      throw new Error(
        `Could not open the browser: ${error instanceof Error ? error.message : String(error)}`,
        { cause: error },
      );
    }
  }

  attach(id: BrowserSignInId, socket: ViewerSocket): ViewerConnection | undefined {
    const signIn = this.#active.get(id);

    if (signIn === undefined) {
      return undefined;
    }

    const upstream = new WebSocket(
      `ws://127.0.0.1:${signIn.streamPort}/?pacing=ack&maxFps=${STREAM_MAX_FPS}`,
    );
    const viewer: Viewer = { socket, upstream };

    upstream.addEventListener("message", (event) => {
      const message = typeof event.data === "string" ? toStreamMessage(event.data) : undefined;

      if (message !== undefined) {
        socket.send(message);
      }
    });
    upstream.addEventListener("close", () => {
      if (signIn.viewers.has(viewer)) {
        socket.close(BROWSER_STREAM_CLOSE.failed, "the browser stream stopped");
      }
    });

    signIn.viewers.add(viewer);
    clearTimeout(signIn.unattendedTimer);

    return {
      receive: (text) => {
        const parsed = browserViewerMessageSchema.safeParse(parseJson(text));

        if (!parsed.success || upstream.readyState !== WebSocket.OPEN) {
          return;
        }

        for (const message of toUpstreamMessages(parsed.data)) {
          upstream.send(JSON.stringify(message));
        }
      },
      detach: () => {
        if (!signIn.viewers.delete(viewer)) {
          return;
        }

        upstream.close();

        if (signIn.viewers.size === 0 && this.#active.has(id)) {
          this.#expectViewer(signIn);
        }
      },
    };
  }

  async end(id: BrowserSignInId): Promise<void> {
    const signIn = this.#active.get(id);

    if (signIn === undefined) {
      return;
    }

    // Its tabs went with Chromium if the debugging socket already dropped, and a tab command
    // would start Chromium again.
    const chromiumRunning = signIn.targets.readyState === WebSocket.OPEN;
    const viewers = [...signIn.viewers];

    this.#active.delete(id);
    clearTimeout(signIn.unattendedTimer);
    clearTimeout(signIn.lifetimeTimer);
    clearInterval(signIn.keepalive);
    signIn.targets.close();
    signIn.viewers.clear();

    for (const viewer of viewers) {
      viewer.upstream.close();
      viewer.socket.close(BROWSER_STREAM_CLOSE.ended, "sign-in ended");
    }

    await signIn.tabSwitches;

    if (chromiumRunning) {
      for (const tab of signIn.tabs) {
        if (tab !== signIn.shownTab) {
          await this.#sessions.run(signIn.ref, ["tab", "close", tab]);
        }
      }
    }

    await this.#sessions.close(signIn.ref);
  }

  /** Ends the profile's sign-ins and waits for any that were still starting to clean up. */
  async endForProfile(profileId: ProfileId): Promise<void> {
    const cancelledStarts = [...this.#starting]
      .filter(([starting]) => starting.profileId === profileId)
      .map(([starting, settled]) => {
        starting.cancelled = true;

        return settled;
      });

    await Promise.all([
      ...cancelledStarts,
      ...[...this.#active.values()]
        .filter((signIn) => signIn.ref.profileId === profileId)
        .map((signIn) => this.end(signIn.id)),
    ]);
  }

  stop(): void {
    this.#stopped = true;

    for (const starting of this.#starting.keys()) {
      starting.cancelled = true;
    }

    for (const id of this.#active.keys()) {
      void this.end(id);
    }
  }

  #expectViewer(signIn: ActiveSignIn): void {
    clearTimeout(signIn.unattendedTimer);
    signIn.unattendedTimer = setTimeout(() => void this.end(signIn.id), UNATTENDED_MS);
  }

  /**
   * A pinned agent-browser session stays on its tab when the page opens a popup, which is how
   * many sites show "Sign in with Google". Chromium reports which tab opened each new one, so
   * the sign-in moves to its own popups and back when they close.
   */
  #followPopups(signIn: ActiveSignIn): void {
    const { targets, tabs } = signIn;

    targets.addEventListener("open", () => {
      targets.send(
        JSON.stringify({
          id: 1,
          method: "Target.setDiscoverTargets",
          params: { discover: true, filter: [{ type: "page" }] },
        }),
      );
    });
    targets.addEventListener("message", (event) => {
      const parsed =
        typeof event.data === "string"
          ? targetEventSchema.safeParse(parseJson(event.data))
          : undefined;

      if (parsed?.success !== true) {
        return;
      }

      if (parsed.data.method === "Target.targetCreated") {
        const { targetId, openerId } = parsed.data.params.targetInfo;

        if (openerId !== undefined && tabs.includes(openerId) && !tabs.includes(targetId)) {
          tabs.push(targetId);
          this.#showLastTab(signIn);
        }

        return;
      }

      const index = tabs.indexOf(parsed.data.params.targetId);

      if (index === -1) {
        return;
      }

      tabs.splice(index, 1);

      if (tabs.length === 0) {
        void this.end(signIn.id);
      } else {
        this.#showLastTab(signIn);
      }
    });
    targets.addEventListener("close", () => void this.end(signIn.id));
  }

  #showLastTab(signIn: ActiveSignIn): void {
    signIn.tabSwitches = signIn.tabSwitches.then(async () => {
      const tab = signIn.tabs.at(-1);

      if (tab === undefined || tab === signIn.shownTab || !this.#active.has(signIn.id)) {
        return;
      }

      const result = await this.#sessions.run(signIn.ref, ["tab", tab]);

      if (result.code === 0) {
        signIn.shownTab = tab;
      }
    });
  }
}
