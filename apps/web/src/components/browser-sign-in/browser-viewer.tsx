import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type MouseEvent,
  type TouchEvent,
} from "react";
import {
  BROWSER_KEY_MODIFIERS,
  BROWSER_STREAM_CLOSE,
  BROWSER_TEXT_MAX_CHARS,
  browserStreamMessageSchema,
  type BrowserSignInId,
  type BrowserStreamMessage,
  type BrowserViewerMessage,
  type BrowserViewport,
} from "@tetherbox/core/app";
import { LockIcon, LockOpenIcon } from "lucide-react";
import { Spinner } from "@tetherbox/ui/components/spinner";
import { cn } from "@tetherbox/ui/lib/utils";
import { textEdit } from "./text-sync.ts";

export type BrowserStreamEnd = "ended" | "failed";

// A character can take two UTF-16 units, and a message must not split one.
const TEXT_MESSAGE_CHARACTERS = BROWSER_TEXT_MAX_CHARS / 2;
const MOUSE_BUTTONS = ["left", "middle", "right"] as const;
const FORWARDED_KEYS = new Set([
  "Enter",
  "Tab",
  "Escape",
  "Backspace",
  "Delete",
  "ArrowUp",
  "ArrowDown",
  "ArrowLeft",
  "ArrowRight",
  "Home",
  "End",
  "PageUp",
  "PageDown",
]);

type MouseMoveMessage = Extract<BrowserViewerMessage, { kind: "mouse_move" }>;

interface PagePoint {
  x: number;
  y: number;
}

function streamUrl(signInId: BrowserSignInId): string {
  const protocol = window.location.protocol === "https:" ? "wss:" : "ws:";

  return `${protocol}//${window.location.host}/api/browser/sign-ins/${signInId}/stream`;
}

function parseStreamMessage(data: unknown): BrowserStreamMessage | undefined {
  if (typeof data !== "string") {
    return undefined;
  }

  try {
    return browserStreamMessageSchema.safeParse(JSON.parse(data)).data;
  } catch {
    return undefined;
  }
}

function heldButton(event: MouseEvent): MouseMoveMessage["held"] {
  if ((event.buttons & 1) !== 0) {
    return "left";
  }

  if ((event.buttons & 2) !== 0) {
    return "right";
  }

  return (event.buttons & 4) !== 0 ? "middle" : "none";
}

function keyModifiers(event: KeyboardEvent): number {
  return (
    (event.altKey ? BROWSER_KEY_MODIFIERS.alt : 0) |
    (event.ctrlKey ? BROWSER_KEY_MODIFIERS.ctrl : 0) |
    (event.metaKey ? BROWSER_KEY_MODIFIERS.meta : 0) |
    (event.shiftKey ? BROWSER_KEY_MODIFIERS.shift : 0)
  );
}

function AddressBar({ url }: { url: string | null }) {
  const parsed = url !== null ? URL.parse(url) : null;
  const secure = parsed?.protocol === "https:";

  return (
    <div className="flex items-center gap-1.5 border-b border-border bg-muted/50 px-2.5 py-1.5 text-xs">
      {secure ? (
        <LockIcon className="size-3 shrink-0 text-muted-foreground" />
      ) : (
        <LockOpenIcon className="size-3 shrink-0 text-muted-foreground" />
      )}
      <span className="truncate font-mono">
        {parsed === null ? (
          <span className="text-muted-foreground">{url ?? "Loading…"}</span>
        ) : (
          <>
            <span className="font-semibold">{parsed.host}</span>
            <span className="text-muted-foreground">{parsed.pathname}</span>
          </>
        )}
      </span>
    </div>
  );
}

/**
 * Shows a live view of a browser sign-in tab on the daemon's machine and sends the user's
 * pointer and keyboard input to it. A transparent textarea over the image takes focus, so
 * phones open their keyboard and paste works.
 */
export function BrowserViewer({
  signInId,
  viewport,
  onEnd,
}: {
  signInId: BrowserSignInId;
  viewport: BrowserViewport;
  onEnd: (end: BrowserStreamEnd) => void;
}) {
  const socketRef = useRef<WebSocket | null>(null);
  const imageRef = useRef<HTMLImageElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const sentTextRef = useRef("");
  const pendingMoveRef = useRef<MouseMoveMessage | null>(null);
  const lastTouchRef = useRef<PagePoint | null>(null);
  const frameSizeRef = useRef(viewport);
  const [live, setLive] = useState(false);
  const [focused, setFocused] = useState(false);
  const [url, setUrl] = useState<string | null>(null);

  const send = useCallback((message: BrowserViewerMessage) => {
    const socket = socketRef.current;

    if (socket?.readyState === WebSocket.OPEN) {
      socket.send(JSON.stringify(message));
    }
  }, []);

  /** A popup can be a different size than the page, so the frame is fitted inside the box. */
  const pagePoint = useCallback((clientX: number, clientY: number): PagePoint | undefined => {
    const box = imageRef.current?.getBoundingClientRect();

    if (box === undefined || box.width === 0 || box.height === 0) {
      return undefined;
    }

    const frame = frameSizeRef.current;
    const scale = Math.min(box.width / frame.width, box.height / frame.height);
    const left = box.left + (box.width - frame.width * scale) / 2;
    const top = box.top + (box.height - frame.height * scale) / 2;

    return { x: (clientX - left) / scale, y: (clientY - top) / scale };
  }, []);

  useEffect(() => {
    const socket = new WebSocket(streamUrl(signInId));
    let disposed = false;

    socketRef.current = socket;

    socket.addEventListener("message", (event) => {
      const message = parseStreamMessage(event.data);

      if (message === undefined) {
        return;
      }

      if (message.kind === "url") {
        setUrl(message.url);

        return;
      }

      const image = imageRef.current;

      if (image === null) {
        return;
      }

      image.src = `data:image/jpeg;base64,${message.jpegBase64}`;
      void image
        .decode()
        .catch(() => undefined)
        .then(() => {
          if (disposed) {
            return;
          }

          frameSizeRef.current = { width: message.width, height: message.height };
          setLive(true);
          send({ kind: "frame_shown", seq: message.seq });
        });
    });
    socket.addEventListener("close", (event) => {
      if (!disposed) {
        onEnd(event.code === BROWSER_STREAM_CLOSE.ended ? "ended" : "failed");
      }
    });

    return () => {
      disposed = true;
      socket.close();
    };
  }, [signInId, onEnd, send]);

  useEffect(() => {
    const input = inputRef.current;

    if (input === null) {
      return;
    }

    const onWheel = (event: WheelEvent) => {
      event.preventDefault();

      const point = pagePoint(event.clientX, event.clientY);

      if (point !== undefined) {
        send({ kind: "wheel", ...point, deltaX: event.deltaX, deltaY: event.deltaY });
      }
    };

    input.addEventListener("wheel", onWheel, { passive: false });

    return () => input.removeEventListener("wheel", onWheel);
  }, [send, pagePoint]);

  function resetSyncedText() {
    sentTextRef.current = "";

    if (inputRef.current !== null) {
      inputRef.current.value = "";
    }
  }

  function pressKey(key: string, code: string, modifiers: number) {
    send({ kind: "key_down", key, code, modifiers });
    send({ kind: "key_up", key, code, modifiers });
  }

  function handleMouseButton(kind: "mouse_down" | "mouse_up", event: MouseEvent) {
    const point = pagePoint(event.clientX, event.clientY);
    const button = MOUSE_BUTTONS[event.button];

    if (point === undefined || button === undefined) {
      return;
    }

    if (kind === "mouse_down") {
      resetSyncedText();
    }

    send({ kind, ...point, button, clickCount: Math.min(Math.max(event.detail, 1), 3) });
  }

  function handleMouseMove(event: MouseEvent) {
    const point = pagePoint(event.clientX, event.clientY);

    if (point === undefined) {
      return;
    }

    if (pendingMoveRef.current === null) {
      requestAnimationFrame(() => {
        const latest = pendingMoveRef.current;

        pendingMoveRef.current = null;

        if (latest !== null) {
          send(latest);
        }
      });
    }

    pendingMoveRef.current = { kind: "mouse_move", ...point, held: heldButton(event) };
  }

  function handleTouchMove(event: TouchEvent) {
    const touch = event.touches[0];
    const point = touch !== undefined ? pagePoint(touch.clientX, touch.clientY) : undefined;

    if (point === undefined) {
      return;
    }

    const last = lastTouchRef.current;

    if (last !== null) {
      send({ kind: "wheel", ...point, deltaX: last.x - point.x, deltaY: last.y - point.y });
    }

    lastTouchRef.current = point;
  }

  function handleKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    // Safari reports the Enter that commits an IME composition after the composition has ended,
    // marked only by key code 229.
    const composing = event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229;

    if (composing || !FORWARDED_KEYS.has(event.key)) {
      return;
    }

    // While the input still holds text, let it delete a character so the sync below sends the
    // backspace. An empty input would swallow the key.
    if (event.key === "Backspace" && event.currentTarget.value !== "") {
      return;
    }

    event.preventDefault();
    resetSyncedText();
    pressKey(event.key, event.code, keyModifiers(event));
  }

  function syncText(input: HTMLTextAreaElement) {
    const edit = textEdit(sentTextRef.current, input.value);
    const inserted = Array.from(edit.insert);

    for (let count = 0; count < edit.backspaces; count += 1) {
      pressKey("Backspace", "Backspace", 0);
    }

    for (let start = 0; start < inserted.length; start += TEXT_MESSAGE_CHARACTERS) {
      send({
        kind: "text",
        text: inserted.slice(start, start + TEXT_MESSAGE_CHARACTERS).join(""),
      });
    }

    sentTextRef.current = input.value;
  }

  return (
    <div
      className={cn(
        "max-w-full overflow-hidden rounded-lg border bg-background transition-shadow",
        focused ? "border-ring ring-3 ring-ring/40" : "border-border",
      )}
      style={{ width: viewport.width }}
    >
      <AddressBar url={url} />
      <div
        className="relative w-full bg-muted"
        style={{ aspectRatio: `${viewport.width} / ${viewport.height}` }}
      >
        <img
          ref={imageRef}
          alt="Live view of the sign-in page"
          draggable={false}
          className={cn(
            "absolute inset-0 size-full object-contain select-none",
            !live && "invisible",
          )}
        />
        {!live && (
          <div className="absolute inset-0 flex items-center justify-center gap-2 text-xs text-muted-foreground">
            <Spinner className="size-3.5" />
            <span>Opening the page…</span>
          </div>
        )}
        <textarea
          ref={inputRef}
          aria-label="Sign-in page. Click to type into it."
          autoCapitalize="off"
          autoComplete="off"
          autoCorrect="off"
          spellCheck={false}
          className="absolute inset-0 size-full cursor-default touch-none resize-none overflow-hidden border-0 bg-transparent p-0 text-base text-transparent caret-transparent opacity-0 outline-none"
          onFocus={() => setFocused(true)}
          onBlur={() => {
            setFocused(false);
            resetSyncedText();
          }}
          onContextMenu={(event) => event.preventDefault()}
          // Capturing the pointer keeps the mouse-up coming here when a drag ends outside the view.
          onPointerDown={(event) => event.currentTarget.setPointerCapture(event.pointerId)}
          onMouseDown={(event) => handleMouseButton("mouse_down", event)}
          onMouseUp={(event) => handleMouseButton("mouse_up", event)}
          onMouseMove={handleMouseMove}
          onTouchStart={() => {
            lastTouchRef.current = null;
          }}
          onTouchMove={handleTouchMove}
          onKeyDown={handleKeyDown}
          onInput={(event) => syncText(event.currentTarget)}
        />
      </div>
    </div>
  );
}
