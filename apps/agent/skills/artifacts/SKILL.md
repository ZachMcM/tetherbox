---
name: artifacts
description: Write and present an artifact, a standalone HTML page or React component the user opens in the side panel. Read before writing an artifact or deciding between an artifact, render_ui, and show_file.
---

# Artifacts

An artifact is a standalone page or app you build for the user, such as an interactive tool, a dashboard, a report with its own layout, a visualization, or a small game. It lives in `artifacts/` in the profile, opens in the web app's side panel, and is versioned with the profile like any other file.

## Choosing how to show something

| You want to                                                | Use                                  |
| ---------------------------------------------------------- | ------------------------------------ |
| Answer with tables, metrics, charts, tabs, or status cards | `render_ui`, inline in your reply    |
| Build a standalone page or app the user asked for          | An artifact, with `present_artifact` |
| Show an existing image, markdown file, or PDF              | `show_file`                          |
| Save notes, memory, skills, or other working files         | Write the file. Nothing is shown.    |

Default to `render_ui` for visual answers. Write an artifact only when the user asks for something standalone, or when the result needs its own layout, custom interaction, or code that the `render_ui` catalog cannot express.

## Writing an artifact

1. Pick a short kebab-case file name, such as `artifacts/setup-plan.tsx` or `artifacts/latency-report.html`.
2. Write the file. To revise an artifact, edit the same file instead of creating a new one.
3. Call `present_artifact` with the path and a title.
4. Commit the file with the profile's git skill.

Artifacts run in a sandboxed iframe with no access to the Tetherbox app, its components, its styles, the user's session, or the daemon. They cannot call `/api`, read secrets, or reach the profile directory. Put all the data the artifact needs into the file.

## React artifacts (`.tsx` or `.jsx`)

Export one React component as the default export. TypeScript is supported, and types are stripped without checking.

These imports are available. Anything else fails to load.

- `react`
- `react-dom`, `react-dom/client`
- `recharts`
- `lucide-react`

Style with Tailwind utility classes. The runtime compiles the classes the component uses. The page background is white, so pick colors that read well on it.

```tsx
import { useState } from "react";
import { CheckIcon } from "lucide-react";

const steps = ["Enable gh", "Add weekly digest cron", "Connect Linear"];

export default function SetupPlan() {
  const [done, setDone] = useState<string[]>([]);

  return (
    <main className="mx-auto max-w-2xl space-y-3 p-6">
      <h1 className="text-xl font-semibold">Setup plan</h1>
      {steps.map((step) => (
        <button
          key={step}
          onClick={() => setDone((prev) => [...prev, step])}
          className="flex w-full items-center gap-2 rounded-lg border p-3 text-left hover:bg-gray-50"
        >
          {done.includes(step) && <CheckIcon className="size-4 text-green-600" />}
          {step}
        </button>
      ))}
    </main>
  );
}
```

## HTML artifacts (`.html`)

Write one complete document with inline `<style>` and `<script>`. Scripts run, and the page may load libraries from a public CDN with `<script src>`. Prefer plain HTML, CSS, and JavaScript when the page needs no framework.
