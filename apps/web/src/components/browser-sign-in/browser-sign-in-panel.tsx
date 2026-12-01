import { useCallback, useEffect, useRef, useState } from "react";
import { useMutation } from "@tanstack/react-query";
import type { BrowserViewport } from "@tetherbox/core/app";
import { Button } from "@tetherbox/ui/components/button";
import { FieldError } from "@tetherbox/ui/components/field";
import { Spinner } from "@tetherbox/ui/components/spinner";
import { appClient, expectOk, unwrapJson } from "../../lib/api.ts";
import { BrowserViewer, type BrowserStreamEnd } from "./browser-viewer.tsx";
import { setOpenSignIn, useOpenSignIn, type OpenSignIn } from "./open-sign-ins.ts";

const MIN_VIEWPORT_WIDTH = 360;
const MAX_VIEWPORT_WIDTH = 1280;
const MIN_VIEWPORT_HEIGHT = 360;
const MAX_VIEWPORT_HEIGHT = 900;
const WINDOW_HEIGHT_SHARE = 0.65;

const END_NOTICES = {
  ended: "The browser view closed. Open it again to continue.",
  failed: "The connection to the browser dropped. Open it again to continue.",
} as const satisfies Record<BrowserStreamEnd, string>;

function clamp(value: number, min: number, max: number): number {
  return Math.round(Math.min(Math.max(value, min), max));
}

/** Sizes the remote page to the space the viewer has, so a phone gets a phone layout. */
function viewportFor(containerWidth: number): BrowserViewport {
  return {
    width: clamp(containerWidth, MIN_VIEWPORT_WIDTH, MAX_VIEWPORT_WIDTH),
    height: clamp(
      window.innerHeight * WINDOW_HEIGHT_SHARE,
      MIN_VIEWPORT_HEIGHT,
      MAX_VIEWPORT_HEIGHT,
    ),
  };
}

/**
 * Opens the sign-in page in the VM browser and shows it live until the user says they are
 * signed in. The login lands in that browser's cookies, so nothing is saved here. A view the user
 * walks away from is ended by the daemon.
 */
export function BrowserSignInPanel({
  url,
  onClose,
  onSignedIn,
  disabled,
}: {
  url: string;
  onClose: () => void;
  onSignedIn: () => Promise<void>;
  disabled: boolean;
}) {
  const containerRef = useRef<HTMLDivElement>(null);
  const finishingRef = useRef(false);
  const open = useOpenSignIn(url);
  const [notice, setNotice] = useState<string | null>(null);

  const startMutation = useMutation({
    mutationFn: async (): Promise<OpenSignIn> => {
      const viewport = viewportFor(containerRef.current?.clientWidth ?? MAX_VIEWPORT_WIDTH);
      const { signIn } = await unwrapJson(
        await appClient.browser["sign-ins"].$post({
          json: { url, viewport },
        }),
      );

      return { signInId: signIn.id, viewport };
    },
    onSuccess: (opened) => {
      setNotice(null);
      setOpenSignIn(url, opened);
    },
  });
  const attempted = useRef(false);
  const start = startMutation.mutate;

  useEffect(() => {
    if (attempted.current) {
      return;
    }

    attempted.current = true;

    if (open === undefined) {
      start();
    }
  }, [open, start]);

  const endMutation = useMutation({
    mutationFn: async ({ signInId }: { signInId: OpenSignIn["signInId"]; signedIn: boolean }) => {
      finishingRef.current = true;

      return expectOk(
        await appClient.browser["sign-ins"][":signInId"].$delete({ param: { signInId } }),
      );
    },
    onSuccess: async (_result, { signedIn }) => {
      setOpenSignIn(url, undefined);
      onClose();
      if (signedIn) {
        await onSignedIn();
      }
    },
    onSettled: () => {
      finishingRef.current = false;
    },
  });

  const handleEnd = useCallback(
    (end: BrowserStreamEnd) => {
      if (!finishingRef.current) {
        setOpenSignIn(url, undefined);
        setNotice(END_NOTICES[end]);
      }
    },
    [url],
  );

  return (
    <div ref={containerRef} className="space-y-2.5">
      {open === undefined ? (
        <>
          <p className="text-xs text-muted-foreground">
            This opens the page in the VM browser and shows it here. What you type goes to the site,
            not to the assistant.
          </p>
          {notice !== null && <p className="text-xs text-muted-foreground">{notice}</p>}
          <div className="flex flex-wrap gap-2">
            <Button
              size="sm"
              disabled={startMutation.isPending}
              onClick={() => startMutation.mutate()}
            >
              {startMutation.isPending && <Spinner data-icon="inline-start" className="size-3.5" />}
              <span>{startMutation.isPending ? "Opening browser…" : "Open browser"}</span>
            </Button>
            <Button size="sm" variant="ghost" disabled={startMutation.isPending} onClick={onClose}>
              Cancel
            </Button>
          </div>
          {startMutation.error !== null && <FieldError>{startMutation.error.message}</FieldError>}
        </>
      ) : (
        <>
          <BrowserViewer signInId={open.signInId} viewport={open.viewport} onEnd={handleEnd} />
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs text-muted-foreground">Click the page to type. Paste works.</p>
            <div className="flex gap-2">
              <Button
                variant="ghost"
                size="sm"
                disabled={endMutation.isPending}
                onClick={() => endMutation.mutate({ signInId: open.signInId, signedIn: false })}
              >
                Cancel
              </Button>
              <Button
                size="sm"
                disabled={disabled || endMutation.isPending}
                onClick={() => endMutation.mutate({ signInId: open.signInId, signedIn: true })}
              >
                I'm signed in
              </Button>
            </div>
          </div>
          {endMutation.error !== null && <FieldError>{endMutation.error.message}</FieldError>}
        </>
      )}
    </div>
  );
}
