# Security policy

## Report a vulnerability

Report vulnerabilities privately through GitHub: open [a new security advisory](https://github.com/ZachMcM/tetherbox/security/advisories/new). Do not open a public issue or pull request for a security problem.

Include the affected version, steps to reproduce, and what an attacker gains. You'll get a reply on the advisory. The fix ships in a new release before the advisory is published.

## Supported versions

| Version | Supported |
| ------- | --------- |
| 0.1.x   | Yes       |
| < 0.1   | No        |

Security fixes go into the latest release. Run `tetherbox update` to install it.

## Threat model

Tetherbox runs an LLM agent on your VM with access to the services you connect. It assumes anything the agent reads, such as a web page, an email, or an API response, can carry a prompt injection. It protects stored credentials from that agent. See [Trust model](docs/architecture.md#trust-model) for the details.

- The daemon runs as the `tetherbox` user. It is the only process that reads stored API keys, OAuth tokens, channel credentials, and model provider credentials.
- Each turn runs as a separate process under the unprivileged `tetherbox-agent` user, which cannot read the daemon's data directory. A turn gets a run token that the daemon revokes when the turn ends. It never gets stored credentials in its environment, stdin, or files.
- Turns reach service APIs through the daemon's secret proxy. The proxy adds a secret only when an integration enabled for the turn's bot declares that key, and only for requests to the secret's pinned domains or their subdomains. It sends only to bare `https` hosts and does not follow redirects.
- Model requests go through the daemon's LLM proxy, which strips the agent's auth headers and adds the real credential. For an OAuth login, the agent holds only a placeholder token.
- The web app is reachable only on your tailnet through Tailscale Serve, and `/api/*` requires the app token. The public webhook server is reachable from the internet only after you turn on Funnel. Each webhook verifies an HMAC signature unless you mark it public.

## Known limits

- **The proxy guards keys, not data.** Turns can run shell commands with open outbound network access. A prompt-injected turn can use a connected API against its own host, for example to read a private repository, and send what it read to any host.
- **CLI logins are readable by agent runs.** A CLI wrapped as a skill keeps its login in the agent user's `HOME`, so any turn can read that token and send it anywhere. Use a module or MCP server behind the secret proxy when a credential must stay hidden from the agent.
- **Bots are not a security boundary.** Every turn runs as the same OS user with access to all bot and session directories. A prompt-injected turn can read other bots' files, change which integrations other bots enable, and enable another installed integration for itself and make proxied requests with its credentials.
- **Credentials are plaintext at rest.** Stored secrets and OAuth tokens are unencrypted files readable by the daemon account and by root.
- **Channel senders act as you.** Messages from allowed Telegram or Sendblue senders count as messages from you. Allow only people you trust with the bot's tools.
