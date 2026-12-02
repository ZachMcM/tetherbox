"use client";

import type { ComponentProps } from "react";
import { trackOutboundClick, type CtaLocation } from "@/lib/analytics";

export function TrackedLink({
  target,
  location,
  onClick,
  ...props
}: Omit<ComponentProps<"a">, "target"> & { target: string; location: CtaLocation }) {
  return (
    <a
      {...props}
      onClick={(event) => {
        trackOutboundClick({ target, location });
        onClick?.(event);
      }}
    />
  );
}
