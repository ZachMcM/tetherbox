# Troubleshoot VM setup

## SSH or sudo fails

Test `ssh -t <alias> 'sudo -v'` from your workstation. Check the [SSH guide](ssh.md) for the alias, host key, and authentication setup.

## The VM fails its prerequisite check

Use a Linux VM with glibc, running systemd, and an x86-64 or ARM64 CPU. Setup tells you which tools are missing before it asks to change the VM.

Debian setup can install Chromium. On Ubuntu, provide a native Chromium executable named `chromium` or `chromium-browser` under `/usr/local/bin`, `/usr/bin`, or `/bin`. The Chromium Snap needs a login session and cannot be used by the system daemon. Other compatible systems need the VM prerequisites from the [quickstart](../README.md#install-on-a-vm).

## The service or Tailscale step fails

Run setup again with the same SSH alias after fixing the error shown in the terminal. The service step checks an installed release before restarting it. If a newly selected release fails to start, the installer attempts to restore the last healthy release.

Read the daemon logs or recover your app token over SSH:

```sh
ssh -t tetherbox-vm 'sudo journalctl -u tetherbox -n 50'
ssh -t tetherbox-vm 'sudo cat /var/lib/tetherbox/app-token'
```

If the service step succeeded and the Tailscale step failed, follow the [Tailscale guide](tailscale.md). Rerun setup to finish configuring access.
