export type OAuthCallbackOutcome = "connected" | "failed";

function escapeHtml(text: string): string {
  return text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

const ICONS: Record<OAuthCallbackOutcome, string> = {
  connected: '<path d="M20 6 9 17l-5-5"/>',
  failed: '<path d="M18 6 6 18"/><path d="m6 6 12 12"/>',
};

const STYLES = `
:root {
  color-scheme: light dark;
  --background: oklch(0.985 0 0);
  --card: oklch(1 0 0);
  --foreground: oklch(0.145 0 0);
  --muted-foreground: oklch(0.556 0 0);
  --border: oklch(0.922 0 0);
  --primary: oklch(0.205 0 0);
  --primary-foreground: oklch(0.985 0 0);
  --connected: oklch(0.596 0.145 163.225);
  --failed: oklch(0.577 0.245 27.325);
}
@media (prefers-color-scheme: dark) {
  :root {
    --background: oklch(0.145 0 0);
    --card: oklch(0.205 0 0);
    --foreground: oklch(0.985 0 0);
    --muted-foreground: oklch(0.708 0 0);
    --border: oklch(1 0 0 / 10%);
    --primary: oklch(0.922 0 0);
    --primary-foreground: oklch(0.205 0 0);
    --connected: oklch(0.765 0.177 163.223);
    --failed: oklch(0.704 0.191 22.216);
  }
}
* { box-sizing: border-box; }
body {
  margin: 0;
  min-height: 100svh;
  display: grid;
  place-items: center;
  padding: 1rem;
  background: var(--background);
  color: var(--foreground);
  font-family: system-ui, sans-serif;
  -webkit-font-smoothing: antialiased;
}
main {
  width: 100%;
  max-width: 26rem;
  padding: 2rem 1.75rem 1.75rem;
  border: 1px solid var(--border);
  border-radius: 0.875rem;
  background: var(--card);
  text-align: center;
}
.icon {
  display: inline-grid;
  place-items: center;
  width: 2.75rem;
  height: 2.75rem;
  border-radius: 999px;
  color: var(--accent);
  background: color-mix(in oklch, var(--accent) 14%, transparent);
}
.icon svg { width: 1.25rem; height: 1.25rem; }
h1 { margin: 1rem 0 0.5rem; font-size: 1.25rem; font-weight: 600; letter-spacing: -0.01em; }
p { margin: 0; font-size: 0.875rem; line-height: 1.5; color: var(--muted-foreground); overflow-wrap: anywhere; }
a.button {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 100%;
  margin-top: 1.5rem;
  padding: 0.625rem 1rem;
  border-radius: 0.625rem;
  background: var(--primary);
  color: var(--primary-foreground);
  font-size: 0.875rem;
  font-weight: 500;
  text-decoration: none;
}
a.button:hover { opacity: 0.9; }
a.button:focus-visible { outline: 3px solid color-mix(in oklch, var(--foreground) 30%, transparent); outline-offset: 2px; }
.hint { margin-top: 0.75rem; font-size: 0.75rem; }
`;

export function renderOAuthCallbackPage({
  outcome,
  title,
  message,
  returnTo,
}: {
  outcome: OAuthCallbackOutcome;
  title: string;
  message: string;
  returnTo: string;
}): string {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(title)} · Tetherbox</title>
<style>${STYLES}</style>
</head>
<body>
<main style="--accent: var(--${outcome})">
<span class="icon" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">${ICONS[outcome]}</svg></span>
<h1>${escapeHtml(title)}</h1>
<p>${escapeHtml(message)}</p>
<a class="button" href="${escapeHtml(returnTo)}">Return to Tetherbox</a>
<p class="hint">Or close this tab and go back to the one you started from.</p>
</main>
</body>
</html>`;
}
