# Set up on a 1 GB VPS

This guide runs Tetherbox on a DigitalOcean Droplet with 1 GB of RAM. Any provider works if the VM meets the requirements in the [README](../README.md#install-on-a-vm). For the current price of the 1 GB size, see [Droplet pricing](https://www.digitalocean.com/pricing/droplets).

## Before you start

On your workstation you need:

- Node.js 22.12 or later and OpenSSH.
- Tailscale, signed in to the tailnet you'll use for Tetherbox. See [Connect Tetherbox to your tailnet](tailscale.md).
- An SSH key. If you don't have one, run `ssh-keygen -t ed25519` and accept the defaults.

You also need a DigitalOcean account.

## Create the Droplet

1. In the DigitalOcean control panel, open **Create → Droplets**.
2. Pick the region closest to you.
3. Under **Choose an image**, pick **Ubuntu** with the latest LTS version, x64.
4. Under **Choose Size**, pick **Basic**, **Regular** CPU, and the **1 GB / 1 CPU** size.
5. Under **Choose Authentication Method**, pick **SSH Key** and add the contents of `~/.ssh/id_ed25519.pub`.
6. Click **Create Droplet** and copy its public IPv4 address when it's ready.

Tetherbox needs only inbound SSH. The app is reached over Tailscale, and Funnel webhooks arrive through Tailscale too. If you add a DigitalOcean Cloud Firewall, allowing inbound TCP 22 is enough.

## Add an SSH alias

Add this to `~/.ssh/config` on your workstation, with your Droplet's address:

```sshconfig
Host tetherbox-vm
    HostName 203.0.113.10
    User root
    IdentityFile ~/.ssh/id_ed25519
```

Check that it connects:

```sh
ssh -t tetherbox-vm 'sudo -v'
```

Accept the host key the first time. If the connection fails, see [Connect to your VM over SSH](ssh.md).

## Install Tetherbox

Run the installer with the alias:

```sh
curl -fsSL https://raw.githubusercontent.com/ZachMcM/tetherbox/main/install.sh | sh -s -- tetherbox-vm
```

The wizard installs `ca-certificates`, `curl`, `git`, and Tailscale on Ubuntu, then shows its plan and asks before applying it. When Tailscale prints a sign-in link, open it on your workstation and approve the Droplet in your tailnet. When it asks about public webhooks, say yes if you want webhooks or a Sendblue channel. You can also run `tetherbox funnel on` later.

When setup finishes, open the HTTPS URL it prints from a device on your tailnet and sign in with the app token. Then connect a model provider, create a bot, and start a session. [Using Tetherbox](usage.md) covers what to set up next.

If setup fails, see [Troubleshoot VM setup](troubleshooting.md).
