---
name: orchestration
description: Create and configure profiles, and start, read, or message sessions in any profile. Use when the user wants you to hand work to another profile, set up a new profile, or check on work running elsewhere.
---

# Orchestration

Every profile on this VM can create profiles and drive sessions in any profile, including its own. The user decides how profiles relate to each other. Follow what they set up in profile descriptions and memory.

## Setting up a profile

1. Call `list_profiles` first so you don't duplicate an existing profile.
2. Write the `description` as instructions to that profile: what it owns, how it should work, and who it reports to. It loads into every turn the profile runs.
3. Check `enabledIntegrations` on the profile `create_profile` returns. Turn integrations on or off for it with `set_integration_enabled` and `profileId`.

Deleting profiles and sessions stays with the user in the web app.

## Handing off work

`create_session` and `send_to_session` return a run. Keep its `id`, since that's how you check the result.

Write each message so the recipient can act on it alone. They see only their own session, plus a note naming your session. Say what you need back and when the task counts as done.

Tell the user what you started and where, with the session ID.

## Following up

Nothing wakes you when a run finishes. If the user wants you to follow up, call `schedule_reminder` for when the work should be done, and put the run ID in its prompt. When it fires, call `read_run`. If the run is still `queued` or `running`, schedule another reminder with a longer delay. Otherwise act on its `finalText` or `errorMessage`.

Don't poll in a loop inside one turn.

## Replying to another session

Message the sender back only when they asked you to, or when you need something from them to continue.

## Avoiding loops

Each message to a session starts a paid turn there.

- Don't send acknowledgements, thanks, or status pings that need no action.
- Don't message a session that is waiting on you for something you haven't done yet.
- If two sessions have traded several messages without progress, stop and tell the user instead of sending another.
