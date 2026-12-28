# Security

## Reporting

Report security issues as normal [GitHub issues](../../issues) on this repository (the bug report form, with "Security:" at the start of the title). Include what you found, how to reproduce it, and the app version. Never include stream links, addon addresses or sign-in tokens: with debrid, a link contains your account's key.

## What the app connects to

- **Stremio:** the app shows `web.stremio.com`, so Stremio sees what it sees in a browser. Your account, library and addons go through Stremio's page as usual.
- **Your addons, and the video sources you pick.** They see your IP address, as on any device.
- **GitHub:** the marketplace list, plugins and themes you install, their update checks, and the check for new versions of this app. If you pick an earlier version of Stremio, its files come from Stremio's repository there. Nothing about you is sent along.
- **Stremio's download server,** unless you turn the streaming server off: for the server and its updates. When it's first downloaded, and then once a day while it's in use, the app reads the current version number from Stremio's repository on GitHub. **Keep the server up to date** turns both the check and the updates off.
- **Plugins** connect to wherever they want. Their own pages say where.

There are no analytics and no server of our own.

## Plugins

A plugin runs inside Stremio's page with the same rights as the page: it can read your Stremio session and make requests to any address. That is how Stremio Enhanced works on desktop too. Only install plugins you trust. On Android they can't reach outside the app: no files, contacts or other apps. Two things work only within five seconds of you touching the screen: reading the clipboard, for paste buttons, and opening the share menu. Android 12 and newer tell you when the app reads something you copied elsewhere.

Stremio Enhanced's own limits on plugins apply here too: which commands the video player accepts, where plugin files can be saved and what they may be called. On desktop, the part of the app with access to files is kept in a separate space that plugins can't see. Android's WebView has no such separation, so instead the channel to the app is hidden before any plugin runs, and the app itself refuses player commands and file names that aren't allowed.

## The streaming server

- It's on by default. Stremio's server is closed source, so the app doesn't ship it: it's downloaded over HTTPS when the app first starts, from Stremio's own address only. Turn off **Use the streaming server** in Settings, Streaming Server, and it no longer runs.
- It updates by itself, to the version Stremio's desktop app uses. Stremio publishes no signatures or hashes, so for updates the app relies on that address and the encrypted connection. The version the app was made with is checked against its SHA-256. Turn off **Keep the server up to date** to stay on the version you have.
- It listens on `127.0.0.1` only, so other devices on your network can't reach it. Other apps on the same phone can.
- Torrents show your IP address to everyone sharing them, and you upload while you watch. This only happens when you play one: debrid and direct links don't use the server.

## On the phone

- Everything is in the app's private storage and left out of Android's backups.
- Unencrypted `http` is allowed, because streaming servers and streams on home networks often use it. Stremio itself is always loaded over HTTPS. An earlier version you picked gets no fixes from Stremio, so go back to **Newest** when you can.
- The log you can export has addresses, IPs and keys taken out. Still, look through it before you post it.

## Releases

Every release is signed with the same key, and Android refuses an update signed with another one. `SHA256SUMS` on the release lists the APKs' checksums.
