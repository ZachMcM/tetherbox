---
name: write-skill
description: Save a reusable workflow or prompt as a skill in the integrations directory.
---

# Writing a workflow skill

## Write the skill

Pick a lowercase slug of at most 63 characters (`[a-z0-9-]`, e.g. `weekly-update`) and write `skills/<name>/SKILL.md` in the integrations directory with YAML frontmatter matching `name` to the directory and a one-line `description` saying when to use it.

Keep bot-specific facts (team names, project links) in `memory/` and tell the skill what to look up there.

## Add the manifest

Write `skills/<name>/integration.json` next to `SKILL.md` (omit `id`, `kind`, and `cli`). Declare any `secrets`, `configFields`, or `connectionCheck` the workflow needs (see `write-module` for kinds); `check_secret` and `fetch_with_secret` only reach secrets declared by an enabled integration.

```json
{
  "name": "Weekly update"
}
```

Run `validate_bot`, fix any issues, and call `request_setup` with `ref: { kind: "skill", id: "<name>" }` and a one-sentence `reason`. After setup, verify any proxy-backed credentials with `check_secret` and a read-only `fetch_with_secret` call.
