---
name: render-ui
description: Spec shape and component catalog for the render_ui tool. Read before calling render_ui.
---

# Render UI

`render_ui` renders structured interactive UI inline in your reply from the fixed component catalog below.

## Spec shape

```json
{
  "root": "<rootKey>",
  "elements": {
    "<key>": { "type": "<Component>", "props": {}, "children": ["<childKey>"] }
  },
  "state": {}
}
```

Every element must include a `children` array (use `[]` for leaf components), and every child key must exist in `elements`. `state` is optional.

## Components

- `Stack`: `{ direction?: "vertical"|"horizontal", gap?: "sm"|"md"|"lg", align?: "start"|"center"|"end"|"stretch", wrap?: boolean }` (children)
- `Grid`: `{ columns?: 1|2|3|4, gap?: "sm"|"md"|"lg" }` (children)
- `Heading`: `{ text, level?: 1|2|3|4 }`
- `Text`: `{ text, tone?: "default"|"muted"|"destructive", size?: "xs"|"sm"|"base" }`
- `Separator`: `{ orientation?: "horizontal"|"vertical" }`
- `Metric`: `{ label, value, description?, trend?: "up"|"down"|"neutral" }`
- `Card`: `{ title?, description?, size?: "default"|"sm" }` (children)
- `Table`: `{ caption?, columns: [{ key, label, align?: "left"|"center"|"right" }], rows: [Record<string, string|number|boolean|null>] }`
- `Chart`: `{ kind: "bar"|"line"|"area"|"pie", title?, description?, xKey, series: [{ key, label, color? }], data: [Record<string, string|number>], height?: 140..600, showLegend?: boolean }`
- `Tabs`: `{ defaultValue?, variant?: "default"|"line", items: [{ value, label }] }` (children: `TabPanel`)
- `TabPanel`: `{ value }` (children)
- `Badge`: `{ label, variant?: "default"|"secondary"|"success"|"destructive"|"outline" }`
- `Alert`: `{ title, description?, variant?: "default"|"destructive" }` (optional children)
- `Accordion`: `{ multiple?: boolean, items: [{ value, title, content }] }`
- `Progress`: `{ label?, value, max?, showValue?: boolean }`
