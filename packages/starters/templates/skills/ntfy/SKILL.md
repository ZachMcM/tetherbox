---
name: ntfy
description: Send push notifications to the user's phone through an ntfy topic.
---

# ntfy

Send the user a push notification by POSTing to their ntfy topic with `curl`. Use the prompt's `ntfy.topicUrl` config as the URL.

## When to notify

- The user asked to be told when something happens.
- A long task, poll job, or scheduled run finished or failed and the user is likely away.
- You are blocked on a decision only the user can make.

Send one notification per event. Don't notify about work the user is watching live in the chat.

## Sending

The request body is the message. Headers set everything else.

```sh
curl -fsS "<topicUrl>" \
  -H "Title: PR #42 is green" \
  -H "Priority: 3" \
  -H "Tags: white_check_mark" \
  -H "Click: https://github.com/acme/api/pull/42" \
  -d "All checks passed. Ready to merge."
```

- `Title` is optional. Keep it under about 60 characters.
- `Priority` runs from 1 (min) to 5 (max). Use 3 by default, 4 for failures, and 5 only when the user said to wake them.
- `Tags` takes comma-separated emoji shortcodes such as `white_check_mark`, `x`, `warning`, or `hourglass`. The first matching shortcode shows as the notification's icon.
- `Click` opens a URL when the user taps the notification.

Keep the body under 4,000 bytes. ntfy turns longer bodies into attachments.

## Privacy

Anyone who knows the topic name can read the topic, and the ntfy server operator can read every message. Never put secrets, tokens, credentials, or private source code in a notification. Link to the details instead.

## Errors

If `curl` fails with a 4xx, the topic is protected or the URL is wrong. If `ntfy.topicUrl` is missing from the prompt, call `request_setup` with `ref: { kind: "skill", id: "ntfy" }` and a one-sentence `reason`, then end your turn.
