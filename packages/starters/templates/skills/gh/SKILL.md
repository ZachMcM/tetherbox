---
name: gh
description: Use the GitHub CLI for issues, pull requests, and checks when the GitHub module is not enabled.
---

# gh

Use `gh` through bash for GitHub repositories, issues, pull requests, and CI checks.

When the `github` module's tools (`github_*`) are available, use them instead. They reach GitHub through the daemon's secret proxy, so the token stays out of agent runs.

## Auth

`gh` stores its token in the agent user's shared `HOME`, where any agent run can read it with bash. If the user wants the GitHub token kept out of agent runs, recommend installing the `github` module starter instead.

- Check auth with `gh auth status`.
- If `gh` is missing, signed out, or needs more scopes, call `request_setup` with `ref: { kind: "skill", id: "gh" }` and a one-sentence `reason`, then end your turn.

## Common commands

Prefer `--json` and explicit flags so commands never prompt or open an interactive editor:

- Issues: `gh issue list --json number,title,state,labels,url --limit 30` and `gh issue view <num> --json number,title,body,comments,state`
- Pull requests: `gh pr list --json number,title,headRefName,state,url` and `gh pr view <num> --json number,title,body,reviews,statusCheckRollup,mergeStateStatus`
- Checks: `gh pr checks <num>` and `gh run view <run-id> --log-failed`
- Creating PRs: `gh pr create --title "<title>" --body "<body>"` (never omit `--title` and `--body`)
- Raw API: `gh api repos/<owner>/<repo>/...`

When waiting on CI runs or long-running checks, register a poll job with `register_poll_job` instead of sleeping in bash.
