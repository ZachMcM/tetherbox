# Connect Tetherbox to your tailnet

Install Tailscale on your workstation and sign in to the tailnet you want to use for Tetherbox. Your workstation needs access to that tailnet to open the private app URL. [Tailscale downloads](https://tailscale.com/download)

The setup wizard checks the VM's Tailscale state after starting the Tetherbox service. If the VM needs to sign in, Tailscale prints a link in the terminal. Open it on your workstation, select the same tailnet, and approve the VM if your tailnet requires device approval. Leave the wizard running while you do this. To join the VM separately, install Tailscale there and run `sudo tailscale up`. [Tailscale Linux setup](https://tailscale.com/docs/install/linux)

Tetherbox uses Tailscale Serve on port 443. If Tailscale asks you to enable HTTPS, follow the prompt or ask a tailnet admin to enable MagicDNS and HTTPS certificates. If Serve reports an existing listener, inspect it with `sudo tailscale serve status` on the VM. Free the port if you intend to use it for Tetherbox, then rerun setup. [Tailscale Serve](https://tailscale.com/docs/reference/tailscale-cli/serve) · [Enable HTTPS certificates](https://tailscale.com/docs/how-to/set-up-https-certificates)

When setup prints the HTTPS URL and app token, open the URL from a device on the tailnet and enter the token. Setup asks whether to turn on public webhooks with Tailscale Funnel. Webhooks and Sendblue channels need it, and Telegram channels use it when it's on. You can also run `tetherbox funnel on` later or pass `install --funnel`. The public webhook URL uses port 8443. To turn off that public endpoint, run `tetherbox funnel off`.
