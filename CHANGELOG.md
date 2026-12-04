# Changelog

## Unreleased

- The command is now `wtree-cloud`. `w3panel` stays as a link to it, so existing servers and scripts keep working.
- Running the install command on a server that already runs wtree Cloud now only updates the command, and says to run `wtree-cloud update`. Before, it stopped with "already installed".
- Releases attach `wtree-cloud-linux-*` binaries, plus copies under the old `w3panel-linux-*` names.

## 0.2.3

- Installs panel v0.2.3 by default through `latest`, the first image published as wtree Cloud.
- Renamed the product to wtree Cloud, a TechNewWings product, in the installer's output, help, README and logo. The npm package is now `@wtree/cloud-installer` and the docs link is cloud.technewwings.com.
- Nothing on existing servers changes: the `w3panel` command, the `w3panel` Docker service, `/etc/w3panel`, the `W3PANEL_*` variables and the `ghcr.io/w3panel/w3panel` image keep their names.

## 0.2.2

- README: new logo, and a section on what to do after installing (Servers, Integrations, docs).
- The installer still installs the `latest` panel image unless you pass `--version` or `W3PANEL_VERSION`. The default is not pinned, so this release works with panel v0.2.0 and its new navigation without changes.
