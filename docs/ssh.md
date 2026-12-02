# Connect to your VM over SSH

Start with a Linux VM and the SSH username, address, and authentication method provided by your VM host. The account needs permission to run commands with sudo.

On the workstation where you run Tetherbox, add an entry to `~/.ssh/config`. Replace the example address and username with your VM's details.

```sshconfig
Host tetherbox-vm
    HostName 203.0.113.10
    User debian
    IdentityFile ~/.ssh/id_ed25519
```

Use the key registered with your VM provider. Omit `IdentityFile` if your SSH agent or an existing config entry already supplies the key. Add `Port` if the VM uses a non-default SSH port. [OpenSSH config reference](https://man.openbsd.org/ssh_config)

Test the alias before starting setup:

```sh
ssh -t tetherbox-vm 'sudo -v'
```

If SSH asks you to trust the host key, compare the fingerprint with the one from your VM provider. If it times out, check the address, SSH port, and VM firewall. If it says `Permission denied`, check the username and which public key the VM has registered.

Use `tetherbox-vm` when the wizard asks for an alias. See the [quickstart](../README.md#install-on-a-vm) to run setup.
