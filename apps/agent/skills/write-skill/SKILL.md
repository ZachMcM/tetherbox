---
name: write-skill
description: Save a reusable workflow or prompt as a skill that can be copied between Tetherbox profiles.
---

# Writing a workflow skill

Use this skill when saving a workflow the agent can repeat, such as drafting a weekly update. Use `wrap-cli` when the skill's purpose is to teach the agent how to use a specific CLI.

## Write the skill

Choose a lowercase slug of letters, digits, and hyphens. Write `skills/<name>/SKILL.md` with YAML frontmatter. Match `name` to the directory and use `description` to say when the agent should load the skill.

```markdown
---
name: weekly-update
description: Draft a weekly project update from recent activity, blockers, and upcoming work.
---

# Weekly update

Gather changes from the past week. Draft the update with sections for completed work, blockers, and next steps.
```

Include the workflow's inputs, steps, and expected output where they affect how the work gets done. Keep profile-specific facts such as team names, project links, and preferred destinations in `memory/`. Tell the agent what context to look up through `MEMORY.md` or ask for if it is missing. Copying a skill to another profile copies the skill directory alone.

## Add the manifest

Write `skills/<name>/integration.json` next to `SKILL.md`. Use category `skill` and omit the `cli` block. Tetherbox derives `id` and `kind` from the directory path.

```json
{
  "name": "Weekly update",
  "category": "skill"
}
```

Call `validate_profile` and fix any issues it reports for the skill. Commit `SKILL.md` and `integration.json` in the profile repository.
