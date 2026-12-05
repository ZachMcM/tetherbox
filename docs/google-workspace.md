# Connect Google Workspace

Tetherbox ships MCP starters for Gmail (`gmail`), Google Calendar (`gcal`), and Google Drive (`gdrive`). They connect to Google's hosted remote MCP servers using a Google Cloud OAuth 2.0 client that you create in your own project.

## Set up Google Cloud

Google's Workspace MCP servers do not support Dynamic Client Registration, so you need a Web application OAuth client in Google Cloud with **Use this client for an AI-powered agent** checked.

### Single Google Account (Personal mode)

For a single Google Account, use Google Cloud's [Personal mode onboarding](https://developers.google.com/workspace/guides/configure-mcp-servers#quick-setup-for-personal-use). It enables the core Workspace APIs and MCP services and creates an agent OAuth client without separate consent-screen setup:

1. Open **Personal mode onboarding** in the Google Cloud console and select or create a project.
2. Keep **Application type** set to **Web application** and give the client a name.
3. Under **Authorized redirect URIs**, add your Tetherbox callback URL: `https://<your-tetherbox-host>/api/oauth/callback`. Use the exact URL shown on Tetherbox's setup screen, such as `http://localhost:5173/api/oauth/callback` in local dev.
4. Confirm **Use this client for an AI-powered agent** is checked.
5. Accept the Google API Services User Data Policy, create the client, and copy the **Client ID** and **Client secret**.

### Workspace organization or manual setup

If multiple users will sign in, or if you want to enable only specific services, configure the project manually:

1. In your Google Cloud project, enable both the MCP service and the underlying product API for each service you plan to use:
   - **Gmail.** `gmailmcp.googleapis.com` and `gmail.googleapis.com`
   - **Google Calendar.** `calendarmcp.googleapis.com` and `calendar-json.googleapis.com`
   - **Google Drive.** `drivemcp.googleapis.com` and `drive.googleapis.com`
2. Open **Google Auth Platform > Branding**, **Audience**, and **Data Access** to configure the OAuth consent screen. Choose **Internal** for a Google Workspace organization, or **External** and add your Google Account under **Audience > Test users**. Add the scopes listed below under **Data Access**.
3. Open **Google Auth Platform > Clients > Create Client**, choose **Web application**, add `https://<your-tetherbox-host>/api/oauth/callback` under **Authorized redirect URIs**, and check **Use this client for an AI-powered agent**.
4. Create the client and copy the **Client ID** and **Client secret**.

See Google's [Configure the Google Workspace MCP servers](https://developers.google.com/workspace/guides/configure-mcp-servers) guide for `gcloud` commands and other products (Docs, Sheets, Slides, Chat, Tasks, and People).

## Connect in Tetherbox

1. Open **Integrations** in the Tetherbox web app and install the `gmail`, `gcal`, or `gdrive` starter.
2. Enable the integration for the bots that need it.
3. Confirm the **Authorized redirect URI** on the integration page matches what you added in Google Cloud.
4. Paste your **Client ID** and **Client secret** and click **Save app credentials**. You can reuse the same OAuth client across Gmail, Google Calendar, and Google Drive when the same Google Cloud project enables all of their APIs and MCP services.
5. Click **Sign in with this OAuth app**, approve the requested scopes, and confirm the status changes to **Connected**.

Tetherbox sends `access_type=offline` and `prompt=consent` for all three Google starters so Google issues a refresh token and the daemon refreshes access tokens automatically.

### Default starter endpoints and scopes

| Starter  | Endpoint                                    | Scopes                                                                                                      |
| -------- | ------------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| `gmail`  | `https://gmailmcp.googleapis.com/mcp/v1`    | `gmail.readonly`, `gmail.compose`, `gmail.modify`                                                           |
| `gcal`   | `https://calendarmcp.googleapis.com/mcp/v1` | `calendar.calendarlist.readonly`, `calendar.events.freebusy`, `calendar.events.readonly`, `calendar.events` |
| `gdrive` | `https://drivemcp.googleapis.com/mcp/v1`    | `drive.readonly`, `drive.file`                                                                              |

All scope URLs are under `https://www.googleapis.com/auth/`.

## User approvals

Google Workspace MCP servers request user approval at tool execution time using [MCP form elicitation](https://developers.google.com/workspace/guides/mcp-elicitation) over stateless MCP `2026-07-28`. Gmail, Calendar, and Drive also answer legacy `initialize` requests. Tetherbox uses stateless discovery by default on their `/mcp/v1` and `/mcp/v1self` endpoints so it can handle the approval flow. On rc.11, or if your configuration explicitly sets `"protocol": "auto"`, set `"protocol": "2026-07-28"` in the integration file (for example `mcp/gmail.json`).

**Granting every permission during OAuth sign-in does not disable these approvals.** Checking all scope boxes on Google's OAuth consent screen only grants OAuth 2.0 scopes to your token. Google evaluates user-review policies on each `tools/call` request separately from OAuth scopes.

When Google returns an `input_required` result with an `elicitation/create` request, Tetherbox pauses the tool call and opens an approval tray above the session composer. The client echoes Google's opaque `requestState` with the answer when it resumes the call. Unanswered prompts cancel after 10 minutes. See the [MCP multi round-trip request specification](https://modelcontextprotocol.io/specification/2026-07-28/basic/patterns/mrtr).

Under Google's default [User review for external agents](https://developers.google.com/workspace/guides/mcp-elicitation#administrator-user-review-policies) policies:

- **Internal data access** defaults to **Allow**, and self-scoped private actions (reading your own calendar, creating a private calendar event with no external guests, or creating a Gmail draft) run without approval.
- **External data access** (reading emails, files, or events owned or shared by external accounts), **External collaboration** (sending external emails or inviting external guests), and **Internal collaboration** default to **Require user approval**.
- Trashing items (`trash_message`, `trash_thread`, `trash_file`) always requires per-call approval, and permanent deletion stays blocked for third-party agents.

### Background turns

Cron jobs, webhooks, reminders, and poll jobs run unattended. When a Google tool call requests approval during a background turn, no one is watching the composer, so the prompt waits until it cancels after 10 minutes.

To run Google Workspace tools in background turns without waiting on prompts:

- **Switch to the `/mcp/v1self` endpoint.** Edit the server file in your integrations directory (for example `mcp/gmail.json`) and change the URL path from `/mcp/v1` to `/mcp/v1self` (for example `https://gmailmcp.googleapis.com/mcp/v1self`). The hostname stays the same, so Tetherbox keeps your saved OAuth client and login. On `/mcp/v1self`, Google omits tools that always require approval under default policy: Gmail `send_message`, `reply`, `forward`, and sensitive-label tools; Calendar `delete_event`; and Drive `share_file`, `add_comment_reply`, `resolve_comment_thread`, `request_access`, `list_shared_drives`, and `upload_file_revision`. List and search methods such as `search_threads` return only results accessible without approval. Specific calls on `/mcp/v1self` can still ask for approval if policy requires confirmation for that action or resource, such as trashing a message or creating a Gmail filter.
- **Adjust Workspace Admin policies (Google Workspace accounts only).** A Google Workspace Security administrator can change **Agents > Agent access management > Settings > User review for external agents** in the Google Admin console (for example setting **External data access** to **Allow** for an organizational unit or group). Even with relaxed admin policies, trashing still requires per-call approval and permanent deletion stays blocked.

## Troubleshooting

### Gmail search returns `DATA_PROTECTION_POLICY` in `omittedContent`

`omittedContent` is part of the completed `search_threads` result. Google uses `DATA_PROTECTION_POLICY` for items filtered by data loss prevention or an administrator data-access policy. The response reports counts and supplies no approval form or continuation state for those items. Form elicitation only handles approval requests that Google issues for the call. Google also tracks [reports of this omission on personal accounts](https://issuetracker.google.com/issues/590238273), so the reason alone does not identify the specific rule or cause. See the [Gmail search tool reference](https://developers.google.com/workspace/gmail/api/reference/mcp/tools_list/search_threads).

If the response includes a `nextPageToken`, there may be more permitted results on a later page, even if the current page is empty. Report the omission counts alongside the results. Google documents that retrying, broadening the query, or fetching individual messages cannot recover the omitted items.

### Generic invalid token error or rejected requests

Confirm **Use this client for an AI-powered agent** is checked on your OAuth 2.0 client in **Google Auth Platform > Clients**. Google returns a generic invalid token error when this flag is off. If you cannot toggle it on an existing client, create a new Web application OAuth client with the flag checked and update the credentials in Tetherbox.

### HTTP 403 Forbidden (or a 403 response containing a `tools/list` schema dump)

Check two things in the Google Cloud project that owns your OAuth client:

1. Both the MCP service (such as `gmailmcp.googleapis.com`) and the underlying product API (such as `gmail.googleapis.com`) are enabled. Google returns HTTP 403 with a full `tools/list` schema payload when the MCP service is off.
2. Your token includes the scope required by the tool you called. For example, Gmail's `create_filter` requires `https://www.googleapis.com/auth/gmail.settings.basic`, which is not in the default `gmail` starter. Add the scope in `mcp/gmail.json` and your Google OAuth consent screen, then sign in again.

### HTTP 401 Unauthorized or hourly sign-in prompts

The built-in Google starters send `access_type=offline` and `prompt=consent`. If you added a custom Google MCP server file without them, add `"authorizationParams": { "access_type": "offline", "prompt": "consent" }` under `auth`, disconnect the server in Tetherbox, and sign in again. If Google still does not issue a refresh token, remove the app from your [Google Account connections](https://myaccount.google.com/connections) and sign in again.

### Redirect URI mismatch during sign-in

Copy the exact **Authorized redirect URI** from the integration's setup screen in Tetherbox into your Google Cloud Web application OAuth client. The scheme, host, port, and `/api/oauth/callback` path must match the origin you use to open Tetherbox.

### Access blocked (`403: access_denied`) on an unverified app

If you configured an **External** OAuth consent screen manually, add your Google Account under **Google Auth Platform > Audience > Test users**, or switch to Personal mode onboarding.

### Background turns timing out on Google tool calls

Google requested interactive approval during an unattended turn and the prompt timed out after 10 minutes. Switch the integration URL to `/mcp/v1self`, use self-scoped tools such as `create_draft` instead of `send_message`, or relax Workspace Admin user-review policies if you manage a Workspace domain.
