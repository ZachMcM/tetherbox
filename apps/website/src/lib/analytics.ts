import { track } from "@vercel/analytics";

export type CtaLocation = "header" | "hero" | "install" | "footer-cta" | "footer";

export function trackInstallCopied(location: CtaLocation) {
  track("install_command_copied", { location });
}

export function trackOutboundClick({
  target,
  location,
}: {
  target: string;
  location: CtaLocation;
}) {
  track("outbound_click", { target, location });
}
