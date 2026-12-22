# omarchy-plugin-vpn

An [Omarchy](https://omarchy.org/) bar widget that gives you a single icon
and popup panel to view and toggle both **Tailscale** and any
**NetworkManager VPN connection** (OpenVPN, WireGuard, etc.), including
inline credential prompts when a connection needs them.

> [!WARNING]
> **Not tested on a real Omarchy install.** This plugin was updated for the
> changes in Omarchy 4.5 and 4.6 (up to 4.6.1) by checking it against
> Omarchy's source code, but it hasn't been run on an actual Omarchy
> machine yet. If something doesn't work, please
> [open an issue](https://github.com/vinicgobbi/omarchy-plugin-vpn/issues).

## What it does

- One bar icon that lights up when anything is connected.
- **Tailscale**: toggle up/down, see connection status, your Tailscale IP,
  DNS name, and online/offline peers.
- **NetworkManager VPN profiles**: toggle any configured connection on/off,
  see live status (connected / connecting / disconnected).
- **Import `.ovpn` profiles**: pick a `.ovpn`/`.conf` file from the desktop
  file picker and import it straight into NetworkManager, no terminal
  needed. If the file has `dhcp-option DNS`/`DOMAIN` lines — which
  NetworkManager's OpenVPN import silently drops — you're asked whether to
  apply them to the new connection (recommended: yes).
- **Rename/delete profiles**: rename or remove any NetworkManager VPN
  connection right from its row, with an inline confirmation before
  deleting.
- Inline credential prompt (same style as the Omarchy Wi-Fi panel) when a
  VPN connection needs a username/password/private-key password that
  NetworkManager doesn't already have cached — only asks for what's
  actually missing.
- STATUS section for every active connection: IP, DNS and uptime, plus,
  for NetworkManager VPNs, the tunnel interface, the VPN server, which
  networks go through the VPN (or all traffic), and received/sent traffic.
- Detects when you're not set as the Tailscale operator and shows the
  `sudo tailscale set --operator=<user>` command to fix it.
- VPN changes made outside the widget show up right away: it follows
  NetworkManager's own events, and looks once a minute for what they
  leave out. Tailscale is polled, at a configurable
  interval.

## Preview

![VPN Manager popup](preview.png)

## Requirements

- `tailscale` CLI installed and on `PATH` (optional — the widget still
  works for NetworkManager VPNs if Tailscale isn't installed).
- `nmcli` (NetworkManager) for VPN connection management.
- `setpriv` (util-linux, part of the base system) to make sure the
  background `nmcli monitor` ends with the shell. Without it the widget
  polls NetworkManager instead.
- `NetworkManager-openvpn` (the nmcli/NM OpenVPN plugin) to import and
  connect `.ovpn` profiles.
- `omarchy file select` (bundled with Omarchy) for the import file picker.

## Usage

- Click the VPN icon in the bar to open the panel.
- **Tailscale** row: flip the switch to connect/disconnect (or log in, if
  you're logged out).
- **VPN (NetworkManager)** section: one row per connection NetworkManager
  knows about — flip a switch to connect/disconnect it.
- Click **Import .ovpn profile…** to pick a `.ovpn`/`.conf` file from the
  desktop file picker; it's imported into NetworkManager and shows up in the
  list right away. Opening the native file picker closes this popup (same as
  clicking outside it) — the widget reopens itself automatically once the
  import finishes, so you land back on the result instead of having to
  reopen it by hand. If the file carries its own DNS server(s) or search
  domain(s), a card appears asking whether to apply them to the imported
  connection — **Apply (recommended)** sets `ipv4.dns`/`ipv4.dns-search` on
  it, **Skip** leaves it as NetworkManager imported it.
- Each profile row has a pencil (rename) and trash (delete) icon next to its
  switch. Rename expands an inline field; delete expands an inline
  confirmation — both can be cancelled without effect.
- If a connection needs credentials, a form expands inline under that row
  asking only for what's missing (username, password, and/or private key
  password). Submit to connect, or cancel to back out.
- Press `r` while the panel is focused to force a refresh.
- The **STATUS** section (only shown when something is connected) lists IP,
  DNS, interface, server, routing, traffic, and uptime per connection.
  Traffic counts from when the tunnel interface was created.

## Install

```bash
omarchy plugin add https://github.com/vinicgobbi/omarchy-plugin-vpn.git --enable
```

## Update

```bash
omarchy plugin update vinicgobbi.vpn
omarchy restart shell
```

The restart is needed: until then the bar keeps running the old version,
even though the update reports success.

## Uninstall

```bash
omarchy plugin remove vinicgobbi.vpn
```

## Settings

Configurable from the bar widget's settings (or directly in
`~/.config/omarchy/shell.json`):

| Setting | Description | Default |
|---|---|---|
| `refreshIntervalSec` | How often (in seconds, 3–300) the widget polls Tailscale. NetworkManager is polled at the same interval only while the panel is open, a connection is being made, or its events can't be followed, and once a minute otherwise | `10` |

## Notes

- **"Tailscale: você não é o operator configurado"** — Tailscale commands
  need root or an operator user. Run the suggested
  `sudo tailscale set --operator=<you>` once in a terminal.
- **VPN toggle fails with a credentials error** — the inline form should
  open automatically; if it doesn't, check that the connection is properly
  configured in NetworkManager (`nmcli connection show <name>`).
- Nothing showing up under "VPN (NetworkManager)"? Confirm the connection
  exists via `nmcli connection show` — only entries of type `vpn` or
  `wireguard` are listed.
- **Importing a `.ovpn` profile fails** — make sure `NetworkManager-openvpn`
  is installed (`nmcli connection import type openvpn file <path>` needs
  it), and that the file is a valid OpenVPN client config.

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md) for local setup, the plugin's
file structure, and the commit/release process.

## License

[MIT](LICENSE)
