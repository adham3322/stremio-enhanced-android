# Changelog

All notable changes to this project are listed here. Versions follow [SemVer](https://semver.org); the release notes on GitHub carry the details.

## 0.3.7-upscaler.9 (2027-01-02)

Changed:

- No more pop-ups over the board: Stremio's offers and announcements are left out.
- No more seasonal look: Stremio keeps its plain colors at Christmas, New Year, Halloween and so on.

## 0.3.7-upscaler.8 (2027-01-02)

Fixed:

- Some addons list links that hold no subtitle, only a message like "No subtitles available" that stays on screen, or nothing at all. They're no longer in Stremio's menu: the app opens every link when the film starts, and lists the ones that work.
- Most subtitles disappeared after ten seconds: the app thought that Stremio had chosen none, and pressed the key that turns them off.
- Most subtitles were not put in time with the film: only files in old alphabets were.
- From one episode to the next, the old one's subtitles could stay for a moment.
- Two or three lines are no longer enough to move a subtitle: at the quiet start of a film that could go wrong.
- If all links in your language are empty, it says so and your second language is used.

Added:

- Subtitles in the menu have the name of the release they were made for, where the file says it, and the ones for your film's release come first.

## 0.3.7-upscaler.7 (2027-01-02)

Added:

- Subtitles from addons are put in time with the film. The app listens to a minute or two of it, finds where people talk, and moves the lines there, also in files made for another speed. Stremio's menu then has the file "in time" and the one as it came. It can be turned off in the player's panel.
- Clear speech: brings voices forward and turns music and effects down. Low, Medium or High in the player's panel. It's off until you choose it.
- Subtitles start in Arabic, and in English where there are none. Another language chosen in Stremio's settings stays.

## 0.3.7-upscaler.6 (2027-01-02)

Added:

- Sharpness in the upscaler's panel: Low, Medium or High. It's off until you choose it, and also works on films that aren't upscaled.
- Compare shows the sharpness as well.

Fixed:

- Compare made both halves a little softer on films of some sizes.

## 0.3.7-upscaler.5 (2027-01-01)

Added:

- The app updates itself: it downloads a new version from this project's releases, checks it, and hands it to Android, which asks you first.
- It looks for one when it starts, and shows what changed. Both are in Settings, Updates.

## 0.3.7-upscaler.4 (2027-01-01)

Added:

- FSRCNNX Large, next to the small one.
- Compare: the middle of the film twice, side by side, without the upscaler and with it.
- A quality choice for YouTube titles, which also says what YouTube really sends.

Changed:

- The upscaler is FSRCNNX only. MAKO Scaler is gone, and with it the sharpness: it was hard to tell from no upscaler at all.
- With the automatic limits, nothing is drawn larger than the screen shows. It was made smaller again, and made no difference.
- The panel says plainly when nothing is upscaled, and why.

Fixed:

- After the picture had stood still once, the app no longer noticed that the upscaler was too heavy, and never took a lighter one.

## 0.3.7-upscaler.3 (2027-01-01)

Added:

- Full control over the upscaler, in a panel in the player and in the settings: the method, how large to draw (the screen's own size, 1080p, 1440p or 4K), the sharpness of Light, and whether the app may take something lighter by itself.
- The panel says what size the video has, what size it's drawn at, and how many frames were left out.

Fixed:

- An Arabic addon name no longer turns the version numbers around in the addon updater.

## 0.3.7-upscaler.2 (2027-01-01)

Added:

- An updater for your addons: a button on the Addons page and in Settings, Updates. It shows what would change first, and can undo it. If you turn it on, it also runs by itself once a day.

Changed:

- Signed with a lasting key, so later versions install over this one. The first version has to be removed once.

## 0.3.7-upscaler.1 (2027-01-01)

The first version of this fork, made from 0.3.7.

Added:

- An upscaler for videos smaller than the screen: Light (MAKO Scaler) and Best (FSRCNNX). Phones and tablets start with Best, TVs with Light.
- A button for it in the player, and the same choice in Settings, Player.
- If the device can't keep up, the app changes to a lighter one by itself and says so.

Changed:

- It installs as its own app, Stremio Upscaler, and looks for updates in this fork.

## 0.3.7 (2026-12-29)

Fixed:

- The yellow "streaming server is not available" warning no longer flashes for a moment when the app starts.
- A film that was playing when the screen turned off stays exactly where it stopped.
- With the player upright, Back closes the ⋮ menu and what it opens, instead of leaving the film. The cast button, which can't work with the phone's own server, is hidden there too.

## 0.3.6 (2026-12-29)

Fixed:

- A paused film stays exactly where it was when the screen turns off, instead of moving on by about 0.15 seconds.
- A poster no longer stays highlighted after you close its menu.

## 0.3.5 (2026-12-29)

Changed:

- The sound output no longer restarts on skips and after waking, which could make the film wait. Samsung phones and tablets use Android's older sound output instead: with the newer one the picture can stop after a skip.
- The Valentine's logo has a cleaner heart, and a small one beside the play symbol.
- The exported log names the phone's model, and says so when the picture stops while the sound's clock does.

Fixed:

- With the older sound output, the film no longer jumps ahead by about 0.2 seconds when you pause.
- With the app open in a second Android profile too, films could refuse to start, or stream through the other profile's server. Each copy now has a server of its own.
- In the settings, plugins, options and lists of choices no longer keep a coloured border after a tap.

## 0.3.4 (2026-12-29)

Changed:

- Rows of posters keep moving after a flick and slow down evenly, instead of shooting off and stopping dead. Quick flicks add up, a touch stops them, and they still end at a poster.

## 0.3.3 (2026-12-29)

Fixed:

- After unlocking the phone, the film's last picture no longer shows small in the middle of the screen.
- A paused film's picture comes back by itself when the network does, for example once a VPN has started after sleep. Before, it stayed away until you skipped or pressed play.
- Without a connection the last picture stays, instead of turning black after a few seconds.

## 0.3.2 (2026-12-29)

Fixed:

- On some phones, among them Samsung ones, the picture could freeze after a skip while the sound went on, mostly once the screen had been off. It should no longer happen.
- After the screen was off or you used another app, the film's last picture is there at once instead of a black screen.
- Buttons also react when you hold them a little longer.
- Buttons no longer stay highlighted after a tap.
- Back works on the search page while suggestions are open, and closes the player's ⋮ menu instead of leaving the film.
- Subtitles inside the video are no longer huge when you hold the phone upright.
- A film that was still loading when you left the app no longer starts playing in the background.
- With sound in the background on, the film keeps playing in the small window and into the next episode.
- The film no longer starts again over another app's sound, or when headphones are unplugged during a call.
- The log you share no longer contains torrent hashes or tracker addresses.
- The streaming server is no longer given up on after a few restarts spread over a long time.

## 0.3.1 (2026-12-29)

Added:

- **Licenses** in Settings, Updates: what the app is made of and under which licenses. Their full texts are in the APK too.

## 0.3.0 (2026-12-29)

Added:

- Torrents work from the start: Stremio's streaming server is on by default and downloaded when the app first opens. This also turns it on when you update from 0.2, unless you had turned it off yourself. The setting is now called **Use the streaming server**, in Settings, Streaming Server.
- The streaming server keeps itself up to date, and goes back to the version before if an update doesn't work. You can turn that off with **Keep the server up to date**.
- The player works by touch: a tap shows or hides the controls, buttons in the middle pause and skip, two taps on a side skip too, and holding plays at double speed. Before, every tap paused the film.
- The list of episodes opens from the bottom bar of the player, as in Stremio's own Android app, and no longer from an arrow on the edge of the picture. The volume is on the device's own buttons.
- Play and the skip buttons are large and in the middle of the player, the next episode is in the top right corner, where you don't touch it by accident, and the other buttons use the whole width of the bottom bar.
- On phones, the speed, audio and other small menus of the player open as a sheet on the side with a close button, like the subtitles.
- On phones, the list of episodes has room for four or five instead of one, and opens at the one you're watching. The list of subtitles has more room too.
- Stremio's page still updates by itself, but if an update breaks something you can go back: Settings, Updates, **Stremio's version**. If the version you pick doesn't start, the app returns to the newest.
- **Play in external player** works. Before, nothing happened.
- Android TV: a game controller works like the remote. See [Controllers](docs/controllers.md).

Changed:

- Buttons and settings that do nothing on Android are gone: casting with the phone's own server, the full screen button in a phone's player, quitting on close, the Escape key, the Shift key and Discord.
- Stremio's streaming server 4.25.2.

Fixed:

- After the app had just started, the first film often had no length: the seek bar stayed at zero and skipping didn't work.
- An error in Stremio's page, such as when the title changed while the list of episodes was open, left the app black until you restarted it. The page now loads again by itself.
- The list of episodes had the film showing through it.
- While the controls were hidden, a tap could still hit the seek bar or a button you couldn't see, and skip, open a menu or leave the player. It only shows the controls now.
- The keyboard squeezed the film and the player's buttons into the space above it. They stay where they are now, and only the menu you type in moves up.
- The log for bug reports was mostly Android's own messages. It now has one line per event, says what was played and how, and keeps what happened before a crash.
- Stremio's volume picture showed in the middle of the player while a film loaded.
- Holding the + and - buttons for the subtitles now keeps counting.
- Subtitles inside the video were a third too small.
- After a pause the film jumped ahead by about a fifth of a second (fixed from Android 12L on). In a StremioSync room that added up, and you drifted from the others with every pause.
- Picture-in-picture: the subtitles show in the small window too, the player's controls and what plugins put on the screen don't, and the film no longer turns white for a moment while it shrinks.
- Many films were drawn slightly too flat, by about 1%, with a few extra rows at the bottom. The size and the edges are right now, and that replaces the earlier fix for the green line under AV1 videos.
- Tablets: the full screen button works outside the player too, and a film follows how you hold the tablet. The landscape setting, which Android ignores there, is gone from tablets.
- Settings: a section opens at its top, and what you find with the settings search is on the screen.
- A page opened by a plugin could close the whole app if it crashed.

## 0.2.0 (2026-12-28)

Added:

- Android TV: the app works with a remote.
- Plugins and themes can tell that they're on Android, and whether it's a phone, a tablet or a TV: `window.StremioEnhancedAPI.platform` and `device`, and classes on the page. A plugin can also close its own panel on the back button. See [docs/plugins.md](docs/plugins.md).
- Plugins can bring up Android's share menu with `navigator.share`.
- A guide for installing and updating with [Obtainium](docs/obtainium.md).

Security:

- Plugins can no longer reach the channel between the page and the app. Through it, they could get around Stremio Enhanced's limits on player commands. The app now checks those itself too. Everything stayed inside the app: other apps and your files were never reachable.

Changed:

- Follows Stremio Enhanced 1.3.3-preview.2, and builds with Gradle 9.9.4.
- The logo inside the app is our own, with versions for Christmas, New Year, Valentine's Day, Easter, the solstice and Halloween that follow Stremio's seasons.

Fixed:

- Nothing played while Stremio's own app was installed and paused in the background. The streaming server now has a port of its own, 11480.
- A film goes on where it was after the connection drops, instead of stopping for good.
- "Can't reach Stremio" goes away by itself once the connection is back. It used to stay in front even after Stremio had loaded.
- The film pauses when headphones are unplugged. If a StremioSync room starts it again, it goes silent instead.
- Back closes an open menu or dialog instead of leaving the page.
- **Add from a file** is back on phones. A layout rule hid it.
- Dolby Vision films from UHD discs (profile 7) no longer freeze on the first frame.
- On Pixels, AV1 films in HDR no longer look pale, and the green line under AV1 videos is gone.
- The search box says "Search" when there's no room for "Search or paste link".
- The "Watch now" button on the next episode's card is readable.
- Paste buttons work, in Stremio and in plugins. Reading the clipboard only works right after you touch the screen.
- Plugins hear about it when the sound is muted or unmuted.
- Pausing from the lock screen, a headset or picture-in-picture works in a StremioSync room: it goes through Stremio's own controls, so plugins see it.
- With background sound off, a plugin can't start the film again after you leave the app.
- Plugin settings with a list or a text box are readable on a phone: the box goes under its description.
- A plugin that watches which film is playing no longer makes Stremio's player start over, as fixed in Stremio Enhanced.
- The home page no longer warns that the streaming server is missing while it's switched off. The warning still shows when the server fails, or when another computer's server doesn't answer.

## 0.1.0 (2026-12-28)

Added:

- Stremio's web app with Stremio Enhanced's plugins, themes and marketplace, for phones and tablets with Android 8.0 or newer.
- Playback with mpv: hardware decoding, embedded and addon subtitles, audio tracks, speed.
- Torrents on the phone with Stremio's streaming server, off by default.
- Picture-in-picture, landscape playback, lock screen and headset controls, and sound in the background.
- `stremio://` and magnet links, and adding plugins and themes from a file.
- A check for new versions, and a log to share in bug reports with addresses taken out.
