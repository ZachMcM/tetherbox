import { useEffect, useState } from "react";

const BACKLOG_SHARE_PER_FRAME = 0.08;

export function useSmoothText(text: string, animateFromStart: boolean): string {
  const [revealed, setRevealed] = useState(animateFromStart ? 0 : text.length);
  const caughtUp = revealed >= text.length;

  useEffect(() => {
    if (caughtUp) {
      return;
    }

    const frame = requestAnimationFrame(() => {
      setRevealed((previous) => {
        const backlog = text.length - previous;

        return previous + Math.max(1, Math.ceil(backlog * BACKLOG_SHARE_PER_FRAME));
      });
    });

    return () => cancelAnimationFrame(frame);
  }, [caughtUp, revealed, text.length]);

  return caughtUp ? text : text.slice(0, revealed);
}
