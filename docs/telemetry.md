# Telemetry

The daemon sends anonymous usage events to PostHog (`https://us.i.posthog.com/capture/`) by default. Local development via `pnpm dev` sets `TETHERBOX_TELEMETRY=0` by default.

## What gets sent

On first send, the daemon generates two random UUIDs and stores them in SQLite (`app_settings`). One (`telemetry_install_id`) is sent as `distinct_id` on every event. The other (`telemetry_bot_salt`) stays on the VM and salts a SHA-256 hash of each bot ID. Every event also sets `$ip: null` and `$process_person_profile: false`. Events do not include prompts, messages, transcripts, memory, secrets, bot names, custom integration names, usernames, hostnames, or VM identifiers.

The daemon sends two events:

- **`instance_heartbeat`** runs on daemon startup and every 24 hours. Properties: `version`, `bot_count`, `installed_starters` (sorted built-in starter IDs), `custom_integration_count`, `cron_job_count`, `webhook_count`, `poll_job_count`, and `reminder_count`.
- **`turn_completed`** runs after each started turn finishes. Properties: `bot_hash` (first 16 hex characters of `SHA-256("<salt>:<botId>")`), `provider`, `model_id`, `trigger_kind` (`user`, `cron`, `webhook`, `poll`, `reminder`, or `agent`), `status` (`completed`, `failed`, `aborted`, or `timed_out`), `enabled_starters` (sorted built-in starter IDs enabled for that turn), and `custom_enabled_count`.

## Turn it off

- In the web app, turn off **Anonymous usage data** under **Settings > General > Privacy**.
- Set `TETHERBOX_TELEMETRY=false` (or `0`) in the daemon environment.
- Set `DO_NOT_TRACK` to any non-empty value other than `0` or `false` (case-insensitive, for example `DO_NOT_TRACK=1`).

Environment variables override the Settings toggle. On a VM running systemd, `tetherbox update` overwrites `/etc/systemd/system/tetherbox.service`, so set environment variables in a drop-in override:

```sh
sudo systemctl edit tetherbox.service
```

Add:

```ini
[Service]
Environment=TETHERBOX_TELEMETRY=false
```

Then restart the service:

```sh
sudo systemctl restart tetherbox.service
```
