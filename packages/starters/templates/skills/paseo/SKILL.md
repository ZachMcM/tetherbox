---
name: paseo
description: Dispatch and monitor persistent coding agent sessions on a remote Paseo daemon.
---

# paseo

Run `paseo` over Tailscale. The user can watch persistent sessions in the Paseo clients.

## Auth and connection

- Use the prompt's `paseo.host` config with `--host` or `PASEO_HOST`.
- Paseo Hub credentials live in the agent user's `HOME`. If Hub auth is missing or expired, call `show_setup_link` with `target: { kind: "integration", ref: { kind: "skill", id: "paseo" } }` and a one-sentence `reason`, then end your turn.
- Never ask for passwords or API keys in chat.

## Dispatching and monitoring sessions

Check `paseo --help` and `paseo run --help` for the exact flags on the installed version.

```sh
paseo --host <host> run --provider <provider/model> "<prompt>"
paseo --host <host> ls
paseo --host <host> send <agent-id> "<follow-up>"
```

Do not block a turn waiting on a long run. Right after dispatching a session, call `register_poll_job` with a fast `paseo --host <host> ls` status check so a new turn wakes on completion or stall.
