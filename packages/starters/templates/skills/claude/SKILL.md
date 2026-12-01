---
name: claude
description: Dispatch and monitor persistent Claude Code Cloud sessions.
---

# claude

Use the `claude` CLI with `--cloud` to dispatch persistent coding sessions to Anthropic's cloud infrastructure. Cloud sessions stay viewable and interactive at `claude.ai/code` and in the Claude desktop and mobile apps instead of running headlessly on the Tetherbox VM.

## Auth

Claude Code Cloud uses a subscription login in the agent user's shared `HOME`.

- Check auth with `claude auth status`.
- If `loggedIn` is `false` or a command fails with an auth error, call `show_setup_link` with `target: { kind: "integration", ref: { kind: "skill", id: "claude" } }` and a one-sentence `reason`, then end your turn.

## Dispatching cloud sessions

Check `claude --help` for the exact `--cloud` and session flags on the installed version:

```sh
claude --cloud "<prompt>"
```

Do not block a turn waiting on a cloud session to finish. After dispatching a session, call `register_poll_job` with a fast status check so a new turn wakes on completion, then share the session link or summary with `send_message`.
