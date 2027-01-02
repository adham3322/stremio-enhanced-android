> [!IMPORTANT]
> **A changed copy, not the original.** This fork of [Stremio Enhanced Android](https://github.com/t6fb3m59/stremio-enhanced-android) by LogicalKarma adds an upscaler to the player (changed by adham3322 from 1 January 2027, see the [changelog](CHANGELOG.md)). It installs as its own app, **Stremio Upscaler**. Please report problems with it [here](https://github.com/adham3322/stremio-enhanced-android/issues), not to the original author or to Stremio.
>
> | Upscaler | What it is | For |
> |---|---|---|
> | **FSRCNNX** | [FSRCNNX](https://github.com/igv/FSRCNN-TensorFlow) 8-0-4-1, a neural network that doubles the picture | Where it starts |
> | **FSRCNNX Large** | FSRCNNX 16-0-4-1, more than three times the work for a little more | Fast phones |
>
> **Install it** from the [latest release](https://github.com/adham3322/stremio-enhanced-android/releases/latest): `stremio-upscaler-phone.apk` or `stremio-upscaler-tv-box.apk`. After that it updates itself (Settings, Updates).
>
> It also has an **addon updater**: a button on the Addons page that updates every installed addon at once.
>
> **Sharpness** is a setting of its own: off, low, medium or high, with or without the upscaler. Low is enough for a good picture, medium brings compressed films back to about where they were, and high is strong.
>
> **Subtitles** from addons are put in time with the film by themselves. The app listens to a minute or two of the film ahead, and moves the lines to where people talk. They start in Arabic, and in English where there are none (Stremio's own setting, under Player).
>
> **Clear speech** brings voices forward and turns music and effects down: low, medium or high.
>
> The button in the player opens its panel: the method, the sharpness, the size to draw at (up to 4K), the automatic limits, and **Compare**, which shows the middle of the film twice, without the upscaler and with it. The same is in Settings, Player. It does nothing for films that are already about as large as what the screen shows: a 1080p film on a 1080p screen has nothing to gain. Many TV boxes show apps in 1080p even on a 4K TV.
>
> For **YouTube** titles the same button opens the quality instead. They play in YouTube's own player, which the upscaler can't reach. YouTube decides the quality by the size of its player and the connection, so a choice makes the player that large, and the panel says what YouTube really sends.

<h1><img src="assets/logo/logo.svg" width="48" align="absmiddle" alt=""> Stremio Enhanced Android</h1>

[![CI](https://github.com/t6fb3m59/stremio-enhanced-android/actions/workflows/ci.yml/badge.svg)](https://github.com/t6fb3m59/stremio-enhanced-android/actions/workflows/ci.yml)
[![License: AGPL v3+](https://img.shields.io/badge/license-AGPL--3.0--or--later-blue.svg)](LICENSE)

> [!IMPORTANT]
> **This is not the official Stremio Enhanced.** It's a separate, unofficial Android port by [LogicalKarma](https://github.com/t6fb3m59). [Stremio Enhanced](https://github.com/REVENGE977/stremio-enhanced) for the desktop is made by [REVENGE977](https://github.com/REVENGE977), who has no part in this app, and neither does Stremio. Please report problems with this app [here](https://github.com/t6fb3m59/stremio-enhanced-android/issues), not to them.

> [!NOTE]
> **Early versions (0.x).** Things may still change before 1.0. Each release lists its changes in the [changelog](CHANGELOG.md), and the app tells you about new ones. If something breaks or feels off, please [open an issue](https://github.com/t6fb3m59/stremio-enhanced-android/issues).

Stremio with plugins and themes, on your phone, tablet or TV.

![The player on a phone: large pause and skip buttons in the middle, the seek bar with the intro and the credits marked by a plugin, and Stremio's buttons along the bottom](docs/player.jpg)

![Three phone screens: the board, the installed plugins, and StremioSync's menu for watching together](docs/phone.png)

![The board on Android TV, with one title in focus](docs/tv.png)

It shows Stremio's own web app, runs Stremio Enhanced's own code inside it, and plays video with mpv. Plugins and themes made for the desktop work without changes, as long as they fit on a small screen.

## Features

- **Plugins and themes:** the same files as on desktop. Install them from the built-in marketplace or add your own from a file, turn plugins on and off without a restart, and change their settings. The app checks them for updates.
- **mpv for playback:** plays the formats Android's own player often can't, such as MKV with styled subtitles, using the hardware decoder when it can. Subtitles from addons and inside the video, audio tracks, speed and delay work from Stremio's player as usual.
- **Torrents work from the start:** the app downloads Stremio's streaming server when it first opens (about 5 MB), runs it on the device, where nothing else on your network can reach it, and keeps it up to date. Torrents show your IP address to everyone sharing them. Debrid and direct links don't need the server: you can turn it off in Settings, Streaming Server, or use one on your network.
- **A player for touch:** tap for the controls, double tap a side to skip, hold for double speed. Episodes, subtitles, speed and audio open as a sheet on the side. Films can also open in another player app.
- **Made for a phone:** landscape while playing, picture-in-picture with subtitles, headset and lock screen controls, sound in the background, the back button and gesture, and `stremio://` and magnet links. The film pauses when you unplug headphones or get a call, and goes on where it was when the connection comes back.
- **Android TV:** works with the remote or a game controller. The arrows move around, OK selects and Back closes what's open. In the player, OK pauses, Left and Right skip, and Up or Down opens the controls. See [Controllers](docs/controllers.md).
- **The newest Stremio, or an earlier one:** Stremio updates itself, and if an update breaks something you can pick an earlier version in the settings.
- **Your account, addons and library:** sign in as on any other device. Or use it as a guest.
- **Private by default:** no ads, no analytics, no server of our own. See [SECURITY.md](SECURITY.md) for what is sent where.

## Installation

You need Android 8.0 or newer, and an up-to-date Android System WebView (Android updates it by itself).

**With [Obtainium](https://obtainium.imranr.dev)**, which also keeps it up to date: add `https://github.com/t6fb3m59/stremio-enhanced-android` and turn on **Include prereleases**. [Step by step](docs/obtainium.md).

**By hand:**

1. Download the APK from the [releases page](https://github.com/t6fb3m59/stremio-enhanced-android/releases): `arm64-v8a` for almost every phone and tablet, `armeabi-v7a` for old 32-bit ones and many TVs, `x86_64` for emulators and Chromebooks with an Intel or AMD chip.
2. Open it. Android asks once whether your browser may install apps. For a TV, send the file over with an app for that, or use `adb install`.

It installs next to the official Stremio app. To update by hand, install the newer APK over it: your plugins and settings stay.

## Using it

1. Sign in to Stremio, or continue as a guest.
2. Plugins, themes and the marketplace are in Settings, under Stremio Enhanced. To use a plugin file you downloaded, go to Plugins and press **Add from a file**.
3. If you also have the official Stremio app, Android may open `stremio://` links there. To have addon installs and plugin sign-ins come back to this app, use **Open links in this app** in Settings, General.

## More to read

- [Troubleshooting](docs/troubleshooting.md): when something doesn't work.
- [Obtainium](docs/obtainium.md): installing and updating, step by step.
- [Controllers](docs/controllers.md): what the buttons do on a TV, a phone or a tablet.
- [How it works](docs/how-it-works.md): what runs where, and how the parts fit together.
- [Plugins and themes on Android](docs/plugins.md): for their authors.

## What's different from the desktop

These parts of Stremio Enhanced aren't in this app:

- **The desktop's upscaling shaders** such as Anime4K. This fork has two of its own instead.
- **Smooth motion,** which blends frames together on fast screens.
- **Audio modes:** Night Mode makes loud scenes quieter and whispers louder, and Dialogue Boost lifts the voices.
- **Previews on the seek bar,** and the overlay with playback statistics.
- **Your own subtitle font,** and settings of your own in `mpv.conf`.
- **Its controller settings,** with buttons you can reassign. [Controllers](docs/controllers.md) work, with fixed buttons.
- **Discord activity.**

The app has its own updates instead of Stremio Enhanced's. There's no plugins folder to open: **Add from a file** takes its place.

## Building

You need Java 21, Node.js, and the Android SDK (platform 37.2, build tools, CMake and an NDK).

```sh
git clone --recurse-submodules https://github.com/t6fb3m59/stremio-enhanced-android
cd stremio-enhanced-android
(cd web && npm ci)
ANDROID_NDK_ROOT=/path/to/ndk ./gradlew :app:assembleDebug
```

The APKs are in `app/build/outputs/apk/debug/`. Add `-Pabis=arm64-v8a` to build only the one for your phone. Test builds install as their own app, next to a release.

## Credits

Built on [Stremio Enhanced](https://github.com/REVENGE977/stremio-enhanced) by REVENGE977. Video by [mpv](https://mpv.io) and [FFmpeg](https://ffmpeg.org), through [libmpv-android](https://github.com/jarnedemeulemeester/libmpv-android). See [NOTICE](NOTICE).

The film in the pictures is [Sintel](https://durian.blender.org), © Blender Foundation, [CC BY 3.0](https://creativecommons.org/licenses/by/3.0/).

Stremio is a trademark of its owners. This project isn't affiliated with them.

## License

[GNU AGPL v3 or later](LICENSE). Parts from other projects keep their own licenses; see [NOTICE](NOTICE).
