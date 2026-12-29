# How it works

The app is one screen with two layers: mpv's picture at the bottom, and Stremio's web app on top of it, in Android's WebView. While a video plays, the page is transparent where the picture should show.

## Stremio Enhanced inside the page

On desktop, Stremio Enhanced is an Electron app: part of it runs inside Stremio's page, and part of it runs outside with access to files and to mpv. Here:

- **The part inside the page is Stremio Enhanced's own code,** unchanged, from the `vendor/stremio-enhanced` submodule. `web/build.mjs` bundles it into one script, and the WebView runs it before anything else on `web.stremio.com`, and only there.
- **What it expects from Electron and Node is replaced** by small stand-ins in `web/src/shims`: files, paths, messages between windows.
- **The part outside is the Android app** in `app/`. The page and the app talk over one message channel, which the WebView only opens for Stremio's address (`web/src/native.ts` and `WebBridge.kt`). Plugins don't get to see that channel, and the app checks what comes through it (`MpvRules.kt`, `AppFiles.kt`).

So plugins find the same `StremioEnhancedAPI`, the same settings page and the same marketplace. When a plugin asks for something Android can't do, it gets an empty answer instead of an error.

## Stremio's version

The page comes straight from `web.stremio.com`, so it's always the newest. Stremio also publishes each version's files on [GitHub](https://github.com/Stremio/stremio-web/releases). When you pick a version in Settings, Updates (under Stremio Enhanced), the app downloads those files, checks them against the SHA-256 GitHub lists, and answers the page's requests with them (`PageVersions.kt`). The address stays the same, so your sign-in, settings and plugins do too.

The app hooks into that page by the names in its code: parts of class names, and the pictures on the player's buttons. A Stremio update can change them. `npm run names` in `web/` looks up every one of them in the page Stremio serves now and lists what's missing, and a weekly check on GitHub does the same.

Versions before 6.1.3 aren't offered: they can't read what newer ones have saved. The same can happen again with a later Stremio update. If a version doesn't come up within half a minute, the app goes back to the newest and tells you.

## Playback

Stremio's page has a player for its desktop app, where the video is drawn by mpv outside the page. Stremio Enhanced makes the page use that player, and this app answers its mpv commands with libmpv. This is also why Stremio's page is given the address of a streaming server when there is none: its desktop player won't start without one. Direct and debrid links don't go through it.

mpv uses the device's hardware decoder and falls back to software by itself. Sound goes through Android's AAudio from Android 12L on. Samsung phones and tablets get the older AudioTrack instead (`olderSound` in `MpvPlayer.kt`): on them AAudio's clock can stop after a skip, and the picture with it. AudioTrack drops the sound it holds when the film pauses, so the app has mpv read that bit again. If a video looks wrong, pick software in Settings, Player (under Stremio Enhanced).

When the connection drops, mpv gives up on the file. The app then opens it again where it was, as soon as the phone has a network again. If the phone is online and the stream still can't be reached, it tries for about a minute. Switching between Wi-Fi and mobile data works the same way.

Stremio's player expects a mouse, where a click pauses and a double click goes full screen. On phones and tablets the app handles touches on the picture itself (`web/src/touch.ts`) and passes them on as what Stremio understands: its own play button, its arrow keys for skipping (also from the two buttons beside play), and a held mouse button for double speed. The large play button in the middle and the next episode in the top right corner press Stremio's own, which are hidden in the bottom bar. While the controls are hidden, a tap only brings them up, wherever it lands.

The rest of the page is made for a mouse too. The WebView gives no click after a long press and leaves tapped buttons looking hovered and focused, so on phones and tablets `web/src/taps.ts` clicks after a long press and changes the page's stylesheets to highlight only what is pressed. Stremio's menu on a poster gives the focus back to the poster when it closes, so that's undone after a touch.

Stremio's rows of posters snap to a poster, which in the WebView makes a flick shoot off and stop dead. While a finger drags a row, `web/src/rows.ts` turns the snapping off and moves the row itself: it starts from the finger's speed, slows down evenly and ends at a poster.

The keyboard makes Stremio's pages shorter, but not the player: there the film and the controls keep their size and the keyboard lies over them. Only the sheet or dialog you type in moves up, as far as its text field needs (`web/src/keyboard.ts`).

On a TV, the app moves the focus with the arrows itself (`web/src/tv.ts`). It turns a game controller into a remote before the page sees it (`MainActivity.kt`); on phones and tablets, controllers go to Stremio's own support for them. [Controllers](controllers.md) lists the buttons.

When the screen turns off or you leave the app, Android takes the film's surface away. The app keeps the last picture and shows it until mpv has drawn its own again. For that mpv reads the film again, so without a connection it can take a while; the app asks it again every second. Without a picture mpv goes by the sound, which is a little ahead, so the app takes a paused film back to where it stood.

In picture-in-picture, the page hides everything but the film and its subtitles, and Android puts its own buttons on the small window. From Android 15, the controls are gone before the film starts to shrink; older versions only say so afterwards.

Pausing from outside the page (lock screen, headset, picture-in-picture, unplugged headphones, a call) goes through Stremio's own controls, so plugins such as StremioSync see it.

## Torrents

Torrents need Stremio's streaming server, `server.js`. It's made for Node.js, so the app includes Stremio's build of Node for Android. When the app first starts, it downloads `server.js` from Stremio, and from then on runs it in a process of its own. A crash there doesn't take the app down. The server only listens on the phone itself.

The server keeps itself up to date. Once a day, the app looks up which version Stremio's desktop app uses ([server-url.txt](https://github.com/Stremio/stremio-shell/blob/master/server-url.txt)) and downloads the Android file of the same version. It's used from the next start, so a film never stops for it. If an update doesn't start or keeps crashing, the app goes back to the version before and skips the broken one. Each app version also knows one server version by its SHA-256: that's the fallback.

To use a server on another computer, turn off **Use the streaming server** and put that computer's address in Stremio's own Settings, Streaming.

## Files

| What | Where, in the app's private storage |
|---|---|
| Plugins and their settings | `files/enhanced/plugins` |
| Themes | `files/enhanced/themes` |
| Player settings | `files/enhanced/player-settings.json` |
| An earlier version of Stremio | `files/page` (only if you picked one) |
| Streaming server and its log | `files/server`, `files/server.log` (the server is downloaded when the app first starts) |

Uninstalling the app removes all of it.

## Updates

The app looks at this repository's releases on GitHub and tells you when there's a newer one. Installing it is up to you, by hand or with [Obtainium](obtainium.md). Pre-releases are only offered if you're on one.

## The log

Everything the app writes goes through `AppLog.kt`, under one tag and one line per message. Each line starts with where it comes from: `app`, `player` (mpv), `server` or `page` (Stremio, Stremio Enhanced and plugins). A line that keeps coming is counted instead of repeated. `adb logcat -s StremioEnhanced` shows it live.

**Export log** in Settings, General adds Android's own errors about the app and the streaming server's log. Addresses, IPs and keys are taken out.
