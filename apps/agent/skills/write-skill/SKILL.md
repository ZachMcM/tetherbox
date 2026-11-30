---
name: write-skill
description: Save a reusable workflow or prompt as a skill in this profile.
---

# Writing a workflow skill

Use this for workflows and prompts. To connect a service, use `add_starter`, the `mcp-servers` skill, `wrap-cli`, or `write-module` instead.

## Write the skill

Choose a name of at most 63 characters using lowercase letters and digits separated by single hyphens, such as `weekly-update`. Write `skills/<name>/SKILL.md` with YAML frontmatter. Match `name` to the directory and use `description` to say when to use the skill.

```markdown
---
name: weekly-update
description: Draft a weekly project update from recent activity, blockers, and upcoming work.
---

# Weekly update

Find the project and its work tracker through `MEMORY.md`. Review the past week in the tracker, then draft sections for completed work, blockers, and next steps.
```

Keep profile-specific facts such as team names and project links in `memory/`. When a step needs those facts, name the context to look up through `MEMORY.md` or ask for if it is missing. Only the skill directory goes along when it is copied to another profile.

## Add the manifest

Write `skills/<name>/integration.json` next to `SKILL.md` and omit the `cli` block. Tetherbox derives `id` and `kind` from the directory path.

```json
{
  "name": "Weekly update"
}
```

Call `validate_profile` to check the manifest and fix any issues it reports for the skill. Review the `SKILL.md` frontmatter separately, then commit both files in the profile repository.
