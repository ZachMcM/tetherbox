let lastAppHref = "/";

export function rememberAppHref(href: string): void {
  if (!href.startsWith("/settings")) {
    lastAppHref = href;
  }
}

export function lastAppLocation(): string {
  return lastAppHref;
}
