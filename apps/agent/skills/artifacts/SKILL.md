---
name: artifacts
description: Write and present a standalone HTML or React artifact in the side panel.
---

# Artifacts

An artifact is a standalone page or app in `artifacts/` that opens in the web app's side panel. Default to `render_ui` for inline visual answers; write an artifact when the user asks for something standalone or needs custom layout/interaction outside the `render_ui` catalog.

## Steps

1. Pick a short kebab-case file name under `artifacts/` (`.tsx`, `.jsx`, or `.html`).
2. Write the file. On revisions, edit the same file instead of creating a new one.
3. Call `present_artifact` with the path and a title.
4. Commit the file in the bot directory.

Artifacts run in a sandboxed iframe with no access to the Tetherbox app, styles, `/api`, secrets, or the bot directory. Inline all data the artifact needs.

## React artifacts (`.tsx` or `.jsx`)

Export one React component as the default export. TypeScript is supported (types are stripped without checking).

Allowed imports only (anything else fails to load):

- `react`
- `react-dom`, `react-dom/client`
- `recharts`
- `lucide-react`

Use Tailwind utility classes (compiled automatically). The page background is white.

## HTML artifacts (`.html`)

Write one complete document with inline `<style>` and `<script>`. Public CDN scripts are allowed. Prefer plain HTML/CSS/JS when no framework is needed.
