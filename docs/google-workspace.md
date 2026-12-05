# Connect Google Workspace

Tetherbox ships MCP starters for Gmail (`gmail`), Google Calendar (`gcal`), and Google Drive (`gdrive`). They connect to Google's hosted remote MCP servers using a Google Cloud OAuth 2.0 client that you create in your own project.

## Set up Google Cloud

Google's Workspace MCP servers do not support Dynamic Client Registration, so you need a Web application OAuth client in Google Cloud with **Use this client for an AI-powered agent** enabled.

### Single Google Account (Personal mode)

For a single Google Account, use Google Cloud's [Personal mode onboarding](https://developers.google.com/workspace/guides/configure-mcp-servers#quick-setup-for-personal-use). It enables the core Workspace APIs and MCP services and creates an agent OAuth client without separate consent-screen setup:

1. Open **Personal mode onboarding** in the Google Cloud console and select or create a project.
2. Keep **Application type** set to **Web application** and give the client a name.
3. Under **Authorized redirect URIs**, add your Tetherbox callback URL: `https://<your-tetherbox-host>/api/oauth/callback` (use the exact URL shown in Tetherbox's setup screen, such as `http://localhost:5173/api/oauth/callback` in local dev).
4. Verify that **Use this client for an AI-powered agent** is checked.
5. Accept the Google API Services User Data Policy, finish creation, and copy the **Client ID** and **Client secret**.

### Workspace organization or manual setup

If multiple users will sign in, or if you want to enable only specific services, configure the project manually:

1. In your Google Cloud project, enable both the MCP service and the underlying product API for each service you plan to use:
   - **Gmail:** `gmailmcp.googleapis.com` and `gmail.googleapis.com`
   - **Google Calendar:** `calendarmcp.googleapis.com` and `calendar-json.googleapis.com`
   - **Google Drive:** `drivemcp.googleapis.com` and `drive.googleapis.com`
2. Open **Google Auth Platform > Branding**, **Audience**, and **Data Access** to configure the OAuth consent screen. Choose **Internal** for a Google Workspace organization, or **External** and add your Google Account under **Audience > Test users**. Add the scopes listed below under **Data Access**.
3. Open **Google Auth Platform > Clients > Create Client**, choose **Web application**, add `https://<your-tetherbox-host>/api/oauth/callback` under **Authorized redirect URIs**, and check **Use this client for an AI-powered agent**.
4. Create the client and copy the **Client ID** and **Client secret**.

See Google's [Configure the Google Workspace MCP servers](https://developers.google.com/workspace/guides/configure-mcp-servers) guide for full gcloud commands and additional products (Docs, Sheets, Slides, Chat, Tasks, and People).

## Connect in Tetherbox

1. Open **Integrations** in the Tetherbox web app and install the `gmail`, `gcal`, or `gdrive` starter.
2. Enable the integration for the bots that need it.
3. Confirm the **Authorized redirect URI** displayed on the integration page matches what you added in Google Cloud.
4. Paste your **Client ID** and **Client secret** and click **Save app credentials**. You can reuse the same OAuth client ID and secret across Gmail, Google Calendar, and Google Drive as long as the same Google Cloud project enables all of their APIs and MCP services.
5. Click **Sign in with this OAuth app**, approve the requested scopes, and confirm the status changes to **Connected**.

Tetherbox sends `access_type=offline` and `prompt=consent` for all three Google starters so Google issues a refresh token and the daemon can refresh access tokens automatically.

### Default starter endpoints and scopes

| Starter | Endpoint | Scopes |
| --- | --- | --- |
| `gmail` | `https://gmailmcp.googleapis.com/mcp/v1` | `gmail.readonly`, `gmail.compose`, `gmail.modify` |
| `gcal` | `https://calendarmcp.googleapis.com/mcp/v1` | `calendar.calendarlist.readonly`, `calendar.events.freebusy`, `calendar.events.readonly`, `calendar.events` |
| `gdrive` | `https://drivemcp.googleapis.com/mcp/v1` | `drive.readonly`, `drive.file` |

All scope URLs are under `https://www.googleapis.com/auth/`.

## User approvals and current limitations

Google Workspace MCP servers enforce server-side human-in-the-loop approvals at tool execution time using [MCP form elicitation](https://developers.google.com/workspace/guides/mcp-elicitation) (the MCP `2026-07-28` Stateless HTTP multi-round-trip flow).

**Granting every permission during OAuth sign-in does not disable these approvals.** Checking all scope boxes on Google's OAuth consent screen only grants OAuth 2.0 scopes to your token. Google evaluates user-review policies on every `tools/call` request separately from OAuth scopes.

**Tetherbox does not support MCP form elicitation yet.** Tetherbox's MCP client (`@earendil-works/pi-mcp` and `@earendil-works/pi-coding-agent`) speaks up to MCP `2025-11-25`, does not advertise `elicitation` capabilities, and cannot pause a tool call to render an interactive approval prompt. When a Google Workspace MCP server decides a tool call requires user confirmation, it rejects the call with JSON-RPC error `-32021` (`MissingRequiredClientCapability`):

> Action could not be completed. This action requires user confirmation, which this client does not support. Use a client that supports form elicitation to perform this action.

### Why Gmail hits this more often than Google Calendar

Under Google's default [User review for external agents](https://developers.google.com/workspace/guides/mcp-elicitation#administrator-user-review-policies) policies:

- **Internal data access** defaults to **Allow**, and self-scoped private actions (such as reading your own calendar, creating a private calendar event with no external guests, or creating a Gmail draft) run without approval.
- **External data access** (reading emails, files, or events owned or shared by external accounts), **External collaboration** (sending external emails or inviting external guests), and **Internal collaboration** all default to **Require user approval**.
- Trashing items (`trash_message`, `trash_thread`, `trash_file`) always requires per-call approval, and permanent deletion is blocked for third-party agents.

As a result, routine Calendar reads on your own or internal events usually succeed without triggering elicitation, while Gmail searches and reads frequently touch messages from external senders and Gmail send, reply, forward, filter, and trash calls require confirmation.

### Workarounds

- **Switch to the `/mcp/v1self` endpoint.** Edit the server file in your integrations directory (for example `mcp/gmail.json`) and change the URL path from `/mcp/v1` to `/mcp/v1self` (for example `https://gmailmcp.googleapis.com/mcp/v1self`). Because the hostname stays the same, Tetherbox keeps your saved OAuth client and login. On `/mcp/v1self`, Google omits tools that always require approval under default policy (such as Gmail `send_message`, `reply`, `forward`, and sensitive-label tools; Calendar `delete_event`; Drive `share_file`, `add_comment_reply`, `resolve_comment_thread`, `request_access`, `list_shared_drives`, and `upload_file_revision`), and list or search methods such as `search_threads` return only the subset of results accessible without approval instead of failing with `-32021`. Specific calls on `/mcp/v1self` can still fail with `-32021` if policy requires confirmation for that action or resource (such as trashing a message or creating a Gmail filter).
- **Adjust Workspace Admin policies (Google Workspace accounts only).** A Google Workspace Security administrator can change **Agents > Agent access management > Settings > User review for external agents** in the Google Admin console (for example setting **External data access** to **Allow** for an organizational unit or group). Even with relaxed admin policies, trashing still requires per-call approval and permanent deletion stays blocked.

## Troubleshooting

### Error `-32021`: "This action requires user confirmation, which this client does not support"

Google's MCP server required interactive form elicitation for that tool call, and Tetherbox's MCP client does not support form elicitation. Re-authenticating and checking every OAuth consent box will not fix this. Switch the server URL to `/mcp/v1self` for non-interactive subsets, use self-scoped tools such as `create_draft` instead of `send_message`, or adjust Workspace Admin user-review policies if you manage a Workspace domain.

### Generic invalid token error or rejected requests

Verify that **Use this client for an AI-powered agent** is checked on your OAuth 2.0 client in **Google Auth Platform > Clients**. Google currently returns a generic invalid token error when this flag is missing. If you cannot toggle it on an existing client, create a new Web application OAuth client with the flag enabled and update the credentials in Tetherbox.

### HTTP 403 Forbidden (or a 403 response containing a `tools/list` schema dump)

Check two things in the Google Cloud project that owns your OAuth client:

1. Both the MCP service (such as `gmailmcp.googleapis.com`) and the underlying product API (such as `gmail.googleapis.com`) are enabled. Google returns HTTP 403 with a full `tools/list` schema payload when the MCP service is not enabled on the project.
2. Your token includes the scope required by the tool you called. For example, Gmail's `create_filter` requires `https://www.googleapis.com/auth/gmail.settings.basic`, which is not included in the default `gmail` starter. Add the scope in `mcp/gmail.json` and your Google OAuth consent screen, then sign in again.

### HTTP 401 Unauthorized or hourly sign-in prompts

The built-in Google starters send `access_type=offline` and `prompt=consent`. If you added a custom Google MCP server file without them, add `"authorizationParams": { "access_type": "offline", "prompt": "consent" }` under `auth`, disconnect the server in Tetherbox, and sign in again. If Google still does not issue a refresh token, remove the app from your [Google Account connections](https://myaccount.google.com/connections) and sign in again.

### Redirect URI mismatch during sign-in

Copy the exact **Authorized redirect URI** from the integration's setup screen in Tetherbox into your Google Cloud Web application OAuth client. The scheme, host, port, and `/api/oauth/callback` path must match the origin you use to open Tetherbox.

### Access blocked (`403: access_denied`) on an unverified app

If you configured an **External** OAuth consent screen manually, add your Google Account under **Google Auth Platform > Audience > Test users**, or switch to Personal mode onboarding.
