---
name: browser
description: Use this profile's Chromium to read JavaScript-rendered or login-gated pages, take screenshots, fill forms, and act on sites as the signed-in user when no integration or API covers the task.
---

# Browser

`agent-browser` drives a real Chromium that belongs to this profile. Reach for it when `web_fetch` returns `blocked`, when a page needs JavaScript or a login, or when the task means clicking through a site that has no API or integration.

## How this browser behaves

- Cookies and site storage persist across turns and browser restarts. A site the user signed in to stays signed in.
- Each turn gets its own tab. Other turns in this profile may be using other tabs in the same browser at the same time, so leave tabs you did not open alone.
- Your tab closes when the turn ends. Nothing on the page carries over to the next turn except the login.
- Do not pass `--session`, `--profile`, `--cdp`, or `--headed`. They are set for you.
- Ignore the warning about the Chromium version on the first command of a turn. Do not run `agent-browser install`.

## Typical flow

```sh
agent-browser open "https://example.com"
agent-browser snapshot -i
agent-browser click @e1
agent-browser fill @e2 "query"
agent-browser screenshot shot.png
```

Run `agent-browser --help` for the full command list. Refs such as `@e1` come from the latest `snapshot` and go stale after the page changes, so take a new snapshot before acting again.

A click that opens a new tab leaves you on the old one. Run `agent-browser tab` to list tabs and `agent-browser tab <id>` to switch.

## Signing in

Never ask for a password or one-time code in chat, and never type credentials yourself. When a site shows a login page, a consent screen, or a CAPTCHA:

1. Call `request_auth` with `kind: "browser-login"` and the `url` of the page where the user should sign in.
2. End your turn. The user signs in through a live view of this browser in the chat, and their next message says when they are done.
3. Open the page again and continue.

Check whether the site is already signed in before asking. Open the page and look at the snapshot first.

## Showing what you saw

Save screenshots inside the profile directory and display them with `show_file`.
