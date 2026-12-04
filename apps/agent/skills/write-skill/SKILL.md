---
name: write-skill
description: Save a reusable workflow or prompt as a skill in the integrations directory.
---

# Writing a workflow skill

## Stay within the 1 GB RAM VM budget

Tetherbox runs on a 1 GB RAM VPS. Design workflow skills to coordinate external services or the user's workstation through remote MCP servers, zero-install TypeScript modules, or small one-shot CLIs that exit when done, rather than local servers, browsers, or coding tools on the VM. If a workflow needs heavier local compute, a persistent background daemon, a large dependency tree, or more than 1 GB RAM, stop, explain the resource impact to the user, and confirm before building or installing it.

## Write the skill

Choose a name of at most 63 characters using lowercase letters and digits separated by single hyphens, such as `weekly-update`. Write `skills/<name>/SKILL.md` in the integrations directory with YAML frontmatter. Match `name` to the directory and use `description` to say when to use the skill.

```markdown
---
name: weekly-update
description: Draft a weekly project update from recent activity, blockers, and upcoming work.
---

# Weekly update

Find the project and its work tracker in memory. Review the past week in the tracker, then draft sections for completed work, blockers, and next steps.
```

Keep bot-specific facts such as team names and project links in `memory/`. Tell the skill which context to look up in memory.

## Add the manifest

Write `skills/<name>/integration.json` next to `SKILL.md`. Declare any `secrets`, `configFields`, or `connectionCheck` the workflow needs. `check_secret` and `fetch_with_secret` only reach secrets that an enabled integration declares, so list every key the workflow uses. The `write-module` skill shows the secret kinds and the `connectionCheck` kinds. Omit `cli` for a workflow without a CLI. Tetherbox derives `id` and `kind` from the directory path.

```json
{
  "name": "Weekly update"
}
```

Check the frontmatter, run `validate_bot`, and fix any issues. Call `request_setup` with `ref: { kind: "skill", id: "<name>" }` and a one-sentence `reason`. End your turn. After the user confirms setup, verify any proxy-backed credentials with `check_secret` and a read-only `fetch_with_secret` request.
