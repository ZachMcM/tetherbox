export function openAuthWindow(url: string): void {
  window.open(url, "_blank", "noopener,noreferrer");
}

export function currentAppPath(): string {
  return `${window.location.pathname}${window.location.search}`;
}
