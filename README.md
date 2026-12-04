<p align="center">
  <img src="https://raw.githubusercontent.com/w3panel/w3panel-installer/main/assets/logo-wide.png" alt="WTree Cloud" width="360">
</p>

# WTree Cloud installer

*WTree Cloud — a [TechNewWings](https://technewwings.com) product.*

One command to install **WTree Cloud**, a self-hosted platform for deploying apps, databases and Docker Compose stacks, on a Linux server.

```bash
curl -fsSL https://github.com/w3panel/w3panel-installer/releases/latest/download/install.sh | sudo sh
```

The WTree Cloud image (`ghcr.io/w3panel/w3panel`) is public, so no registry login is needed.

That downloads the `w3panel` command for your server (x86_64 or arm64), checks its SHA-256 checksum, puts it in `/usr/local/bin`, and runs `w3panel install`. When it finishes, open `http://<your-server-ip>:3000` and create your admin account.

## After installing

The dashboard opens on your projects. To get going:

1. Open **Servers** and add the servers you want to deploy to. Each server has its own page.
2. Open **Integrations** and connect your Git provider (GitHub, GitLab, Gitea or Bitbucket).
3. Create a project and deploy a service from a repository, an image or a Compose file.

Settings has the panel-wide options. The full guide is at <https://cloud.technewwings.com/docs>.

## Requirements

- A Linux server (Ubuntu, Debian, or another distribution Docker supports), x86_64 or arm64
- Root access
- Ports 80, 443 and 3000 free
- About 2 GB of RAM and 30 GB of disk

## What `w3panel install` does

1. Checks the system and the required ports.
2. Installs Docker if it's missing (Docker 28.5, or the newest your distribution offers) and makes sure its daemon is running.
3. Pulls the WTree Cloud image, logging in first if you passed a registry token (for a private registry or your own build). If the pull fails it uses a copy already on the server, or stops here before changing anything else.
4. Starts Docker Swarm, or reuses it if it's already active.
5. Creates the overlay network.
6. Generates the database password and auth secret and stores them as Docker secrets.
7. Starts PostgreSQL.
8. Starts the WTree Cloud service.
9. Starts Traefik on ports 80 and 443 once the panel has written its configuration.
10. Waits for the dashboard to answer and prints its address.

Running it again on a server that already has WTree Cloud stops before changing anything.

## Commands

| Command | What it does |
|---|---|
| `w3panel install` | Install WTree Cloud on this server |
| `w3panel update [--version <tag>]` | Pull an image tag (default `latest`) and switch the running panel to it |
| `w3panel status` | Show the services and whether the dashboard answers |
| `w3panel reset-password` | Reset the admin password |
| `w3panel uninstall [--purge]` | Remove the services and keep the data, so a later install picks it up. `--purge` also deletes the database, volumes, secrets and configuration |
| `w3panel version` | Print the installer version |

Options for installing a specific version, using a private image registry, or setting the Swarm address are listed in `w3panel --help`. Each has an environment variable too, for example:

```bash
curl -fsSL https://github.com/w3panel/w3panel-installer/releases/latest/download/install.sh \
  | sudo W3PANEL_VERSION=v0.1.0 sh
```

| Option | Environment variable | Default |
|---|---|---|
| `--version <tag>` | `W3PANEL_VERSION` | `latest` |
| `--image <repository>` | `W3PANEL_IMAGE` | `ghcr.io/w3panel/w3panel` |
| `--registry-user <name>` | `W3PANEL_REGISTRY_USER` | |
| `--registry-token <token>` | `W3PANEL_REGISTRY_TOKEN` | |
| `--advertise-addr <ip>` | `ADVERTISE_ADDR` | first private IP, else the public IP |
| `--swarm-init-args <args>` | `DOCKER_SWARM_INIT_ARGS` | |
| `--dnsrr` | `ENDPOINT_MODE=dnsrr` | on automatically in Proxmox LXC |

The install log is written to `/var/log/w3panel-install.log`.

## Building

The installer is TypeScript compiled ahead of time to native code with [Bun](https://bun.com/docs/compiler/aot) (`bun compile`), so the released file runs without Bun or Node.js installed. Ahead-of-time compilation is currently only in Bun's canary builds:

```bash
bun upgrade --canary
bun compile src/main.ts --outfile dist/w3panel   # also type checks
./dist/w3panel --help
```

`bun compile` builds for the machine it runs on, so the release workflow builds on native x86_64 and arm64 runners. To release, set `INSTALLER_VERSION` in `src/config.ts`, then push a matching tag (`v0.1.0`). The workflow attaches both binaries, `install.sh` and `SHA256SUMS` to the GitHub release.

## License

Apache License 2.0. See [LICENSE](LICENSE).
