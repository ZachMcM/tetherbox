let lastAppHref = "/";

export function rememberAppHref(href: string): void {
  const [pathname] = href.split(/[?#]/, 1);

  if (pathname === "/" || pathname?.startsWith("/sessions/") === true) {
    lastAppHref = href;
  }
}

export function lastAppLocation(): string {
  return lastAppHref;
}
