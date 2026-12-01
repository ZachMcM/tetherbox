type OAuthCallbackOutcome = "connected" | "failed";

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
  --background: oklch(1 0 0);
  --foreground: oklch(0.145 0 0);
  --muted-foreground: oklch(0.556 0 0);
  --primary: oklch(0.205 0 0);
  --primary-foreground: oklch(0.985 0 0);
  --connected: oklch(0.596 0.145 163.225);
  --failed: oklch(0.577 0.245 27.325);
}
@media (prefers-color-scheme: dark) {
  :root {
    --background: oklch(0.145 0 0);
    --foreground: oklch(0.985 0 0);
    --muted-foreground: oklch(0.708 0 0);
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
  display: flex;
  flex-direction: column;
  padding: 1.5rem;
  background: var(--background);
  color: var(--foreground);
  font-family: system-ui, sans-serif;
  -webkit-font-smoothing: antialiased;
}
@media (min-width: 768px) { body { padding: 2.5rem; } }
header { font-size: 0.875rem; font-weight: 600; letter-spacing: -0.01em; }
main {
  flex: 1;
  display: flex;
  flex-direction: column;
  justify-content: center;
  width: 100%;
  max-width: 36rem;
  margin: 0 auto;
  padding-bottom: 20svh;
}
.icon { width: 2.5rem; height: 2.5rem; color: var(--accent); }
h1 { margin: 1.25rem 0 0.75rem; font-size: 2.5rem; line-height: 1.1; font-weight: 600; letter-spacing: -0.025em; }
p { margin: 0; max-width: 32rem; font-size: 1.0625rem; line-height: 1.6; color: var(--muted-foreground); overflow-wrap: anywhere; }
.actions { display: flex; flex-wrap: wrap; align-items: center; gap: 0.75rem 1rem; margin-top: 2rem; }
.actions p { font-size: 0.875rem; }
a.button {
  display: inline-flex;
  align-items: center;
  gap: 0.375rem;
  padding: 0.625rem 1rem;
  border-radius: 0.625rem;
  background: var(--primary);
  color: var(--primary-foreground);
  font-size: 0.875rem;
  font-weight: 500;
  text-decoration: none;
}
a.button svg { width: 1rem; height: 1rem; }
a.button:hover { opacity: 0.9; }
a.button:focus-visible { outline: 3px solid color-mix(in oklch, var(--foreground) 30%, transparent); outline-offset: 2px; }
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
<header>Tetherbox</header>
<main style="--accent: var(--${outcome})">
<svg class="icon" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">${ICONS[outcome]}</svg>
<h1>${escapeHtml(title)}</h1>
<p>${escapeHtml(message)}</p>
<div class="actions">
<a class="button" href="${escapeHtml(returnTo)}">Return to Tetherbox<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12h14"/><path d="m12 5 7 7-7 7"/></svg></a>
<p>or close this tab and go back to the one you started from.</p>
</div>
</main>
</body>
</html>`;
}
