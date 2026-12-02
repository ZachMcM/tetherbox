---
name: write-skill
description: Save a reusable workflow or prompt as a skill in the integrations directory.
---

# Writing a workflow skill

## Write the skill

Choose a name of at most 63 characters using lowercase letters and digits separated by single hyphens, such as `weekly-update`. Write `skills/<name>/SKILL.md` in the integrations directory with YAML frontmatter. Match `name` to the directory and use `description` to say when to use the skill.

```markdown
---
name: weekly-update
description: Draft a weekly project update from recent activity, blockers, and upcoming work.
---

# Weekly update

Find the project and its work tracker through `MEMORY.md`. Review the past week in the tracker, then draft sections for completed work, blockers, and next steps.
```

Keep profile-specific facts such as team names and project links in `memory/`. Tell the skill which context to look up through `MEMORY.md`.

## Add the manifest

Write `skills/<name>/integration.json` next to `SKILL.md`. Declare any `secrets`, `configFields`, or `connectionCheck` the workflow needs. `check_secret` and `fetch_with_secret` only reach secrets that an enabled integration declares, so list every key the workflow uses. The `write-module` skill shows the secret kinds. Omit `cli` for a workflow without a CLI. Tetherbox derives `id` and `kind` from the directory path.

```json
{
  "name": "Weekly update"
}
```

Check the frontmatter, run `validate_profile`, and fix any issues. Call `request_setup` with `target: { kind: "integration", ref: { kind: "skill", id: "<name>" } }` and a one-sentence `reason`. End your turn. After the user confirms setup, verify any proxy-backed credentials with `check_secret` and a read-only `fetch_with_secret` request.
