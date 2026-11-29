import { useSyncExternalStore } from "react";
import type { BrowserSignInId, BrowserViewport } from "@tetherbox/core/app";
import { createListenerSet } from "../../lib/live/listeners.ts";

export interface OpenSignIn {
  signInId: BrowserSignInId;
  viewport: BrowserViewport;
}

const openSignIns = new Map<string, OpenSignIn>();
const { subscribe, emit } = createListenerSet();

/**
 * Open sign-ins live outside the card that started them, because the transcript remounts a card
 * when its message is saved and the browser view has to survive that.
 */
export function setOpenSignIn(key: string, signIn: OpenSignIn | undefined): void {
  if (signIn === undefined) {
    openSignIns.delete(key);
  } else {
    openSignIns.set(key, signIn);
  }

  emit();
}

export function useOpenSignIn(key: string): OpenSignIn | undefined {
  return useSyncExternalStore(subscribe, () => openSignIns.get(key));
}
