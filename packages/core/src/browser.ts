import { z } from "zod";
import type { ProfileId, RunId } from "./ids.ts";

export type BrowserSession = `run-${string}` | `sign-in-${string}`;

/** Selects which profile's Chromium the `agent-browser` wrapper in `apps/agent/bin` uses. */
export function browserProfileEnv(profileId: ProfileId): Readonly<Record<string, string>> {
  return { TETHERBOX_BROWSER_PROFILE: profileId };
}

/** Selects the profile's Chromium and the session whose tab the wrapper drives. */
export function browserSessionEnv({
  profileId,
  session,
}: {
  profileId: ProfileId;
  session: BrowserSession;
}): Readonly<Record<string, string>> {
  return { ...browserProfileEnv(profileId), TETHERBOX_BROWSER_SESSION: session };
}

export function browserSessionForRun(runId: RunId): BrowserSession {
  return `run-${runId}`;
}

export const browserLoginUrlSchema = z.url({ protocol: /^https?$/ }).max(2048);

/** Page size in CSS pixels. The sign-in page is laid out to fit the viewer that shows it. */
export const browserViewportSchema = z.object({
  width: z.int().min(320).max(1920),
  height: z.int().min(320).max(1920),
});
export type BrowserViewport = z.infer<typeof browserViewportSchema>;

const pagePointFields = { x: z.number(), y: z.number() };
const keyFields = {
  key: z.string().min(1).max(32),
  code: z.string().max(32),
  modifiers: z.int().min(0).max(15),
};
const mouseButtonFields = {
  ...pagePointFields,
  button: z.enum(["left", "middle", "right"]),
  clickCount: z.int().min(1).max(3),
};

export const BROWSER_KEY_MODIFIERS = { alt: 1, ctrl: 2, meta: 4, shift: 8 } as const;
export const BROWSER_TEXT_MAX_CHARS = 4096;

/** What the sign-in viewer in the web app sends to the daemon. Coordinates are page CSS pixels. */
export const browserViewerMessageSchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("mouse_move"),
    ...pagePointFields,
    /** The button held down during the move, which is what makes it a drag. */
    held: z.enum(["none", "left", "middle", "right"]),
  }),
  z.object({ kind: z.literal("mouse_down"), ...mouseButtonFields }),
  z.object({ kind: z.literal("mouse_up"), ...mouseButtonFields }),
  z.object({
    kind: z.literal("wheel"),
    ...pagePointFields,
    deltaX: z.number(),
    deltaY: z.number(),
  }),
  z.object({ kind: z.literal("key_down"), ...keyFields }),
  z.object({ kind: z.literal("key_up"), ...keyFields }),
  z.object({ kind: z.literal("text"), text: z.string().min(1).max(BROWSER_TEXT_MAX_CHARS) }),
  z.object({ kind: z.literal("frame_shown"), seq: z.int().min(0) }),
]);
export type BrowserViewerMessage = z.infer<typeof browserViewerMessageSchema>;

/**
 * What the daemon sends to the sign-in viewer. The stream holds each frame after the first until
 * the viewer reports the previous one with `frame_shown`, so a slow link shows the current page
 * instead of a backlog.
 */
export const browserStreamMessageSchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("frame"),
    seq: z.int().min(0),
    jpegBase64: z.string(),
    width: z.number().positive(),
    height: z.number().positive(),
  }),
  z.object({ kind: z.literal("url"), url: z.string() }),
]);
export type BrowserStreamMessage = z.infer<typeof browserStreamMessageSchema>;

/** WebSocket close codes the daemon uses on a sign-in stream. */
export const BROWSER_STREAM_CLOSE = { ended: 4000, failed: 4011 } as const;
