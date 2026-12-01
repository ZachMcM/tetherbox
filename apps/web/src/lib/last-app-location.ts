let lastAppHref = "/";

export function rememberAppHref(href: string): void {
  const pathname = href.replace(/[?#].*/, "");

  if (pathname === "/" || pathname.startsWith("/sessions/")) {
    lastAppHref = href;
  }
}

export function lastAppLocation(): string {
  return lastAppHref;
}
