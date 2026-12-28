# Troubleshooting

**"App not installed" when updating.** The APK is signed with another key, or it's for another kind of processor. Get it from the [releases page](https://github.com/t6fb3m59/stremio-enhanced-android/releases) and pick the same kind as before (`arm64-v8a` for almost every phone, often `armeabi-v7a` for a TV).

**"Android System WebView is too old".** Update Android System WebView in the Play Store. On some phones it's part of Chrome: update that instead.

**A sign-in or addon install opens another Stremio app.** Both apps can open `stremio://` links. Go to Settings, General, **Open links in this app**, and turn the links on there. Turn them off for the other app if Android doesn't let you.

**"Streaming server is not available".** You see this when the server is turned off or still being downloaded, when it failed, or when another computer's server doesn't answer. Debrid and direct links play without it. For torrents, look in Settings, Streaming Server: **Use the streaming server** should be on, and **Status** says what it's doing.

**The streaming server shows "Stopped".** Press **Restart** next to it. If it says the file isn't the one this version of the app was made for, update the app.

**Sound but no picture, wrong colors, or stutter.** Set the decoder to software in Settings, Player (under Stremio Enhanced), and play the video again. If that helps, please open an issue with your device's model.

**A video doesn't start.** Try another stream first. If none work, check whether the same stream plays on another device.

**The film stopped when the connection dropped.** It goes on by itself once the phone is online again. If the stream can't be reached for about a minute after that, open it again: Stremio remembers where you were.

**The sound stops when I leave the app.** Turn on **Keep playing in the background** in Settings, Player (under Stremio Enhanced). If it still stops after a while, turn off battery optimization for the app in Android's settings.

**A plugin doesn't work or looks wrong.** Turn it off and on again, then restart the app. Some plugins are made for a wide screen and a mouse: tell the plugin's author, and mention that you use Android.

**A controller does nothing.** On a phone or tablet, turn on **Enable gamepad support** in Stremio's Settings, Interface. On a TV it works without a setting. See [Controllers](controllers.md).

**Something broke after Stremio changed.** Stremio updates its page by itself. In Settings, Updates (under Stremio Enhanced), pick an earlier one under **Stremio's version**, and please open an issue. Go back to **Newest** once it's fixed.

**Something else.** Open an issue. Settings, General, **Export log** makes a log for it. Addresses are taken out, but look through it before you post it.
