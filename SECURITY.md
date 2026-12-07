# Security policy

## Reporting a vulnerability

Report vulnerabilities privately through GitHub Security Advisories: open [a new advisory](https://github.com/ZachMcM/tetherbox/security/advisories/new) on ZachMcM/tetherbox. Do not open a public issue or pull request for a security problem.

Include the affected version, how to reproduce the problem, and what an attacker gains. You will get a reply on the advisory, and the fix ships in a new release before the advisory is published.

## Supported versions

| Version | Supported |
| ------- | --------- |
| 0.1.x   | Yes       |
| < 0.1   | No        |

Security fixes go into the latest release. Run `tetherbox update` to install it.

## Threat model

Tetherbox runs an LLM agent on your VM with access to your services. It assumes the agent can be prompt-injected by anything it reads, and protects stored credentials from that agent. See [Trust model](docs/architecture.md#trust-model) for the full description.

- The daemon runs as the `tetherbox` user and is the only process that reads stored API keys, OAuth tokens, and model provider credentials.
- Each turn runs as a separate process under the unprivileged `tetherbox-agent` user. It never gets credentials in its environment, stdin, or files.
- Turns reach service APIs through the daemon's secret proxy. The proxy adds a secret only when an integration enabled in the bot declares that key, and only to the secret's pinned domains or their subdomains, over https. It does not follow redirects.
- Model requests go through the daemon's LLM proxy, which adds the real credential. For an OAuth login, the agent holds only a placeholder token.
- The web app is served only on your tailnet through Tailscale Serve and requires the app token. The public webhook server is reachable from the internet only when you turn on Funnel.

## Known limits

- **Bots are not a security boundary.** Every turn runs as the same OS user with access to all bot and session directories. A prompt-injected turn can read other bots' files, change which integrations other bots enable, and make proxied requests with any installed integration's credentials.
- **CLI logins are readable by agent runs.** A CLI wrapped as a skill keeps its login in the agent user's `HOME`, so any turn can read that token. Use a module behind the secret proxy when a credential must stay hidden from the agent.
- **Credentials are plaintext at rest.** Stored secrets and OAuth tokens are unencrypted files readable by the daemon account, and by root.
- **No egress filtering.** Agent runs can make direct network requests to any host. The secret proxy controls where stored credentials go, not where the agent can send data it has already read.
