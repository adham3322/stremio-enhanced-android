# Plugins and themes on Android

Plugins and themes made for the desktop run here unchanged. This page is for authors who want theirs to fit a phone too.

## Is this Android?

| Where | How |
|---|---|
| Plugin | `window.StremioEnhancedAPI?.platform === "android"` |
| Theme, or a plugin's CSS | the class `enhanced-android` on `<html>` |

A second signal says what kind of device it is:

| Device | Plugin | Class on `<html>` |
|---|---|---|
| Phone | `window.StremioEnhancedAPI?.device === "phone"` | `enhanced-device-phone` |
| Tablet | `window.StremioEnhancedAPI?.device === "tablet"` | `enhanced-device-tablet` |
| TV | `window.StremioEnhancedAPI?.device === "tv"` | `enhanced-device-tv` |

They're there before any plugin starts, and none of them exists on desktop. Keep the `window.` in front: the plain `StremioEnhancedAPI` a plugin gets is Stremio Enhanced's own copy, which only has the parts it knows.

## What to ask instead, most of the time

A tablet is Android with a lot of room, and a desktop window can be narrow. So for the layout, ask about the space and the pointer:

- `@media (max-width: 640px)`: a phone held upright. It's about 410 pixels wide.
- `@media (max-height: 500px)`: a phone on its side, as in the player. About 890 by 410 pixels, so tall panels don't fit.
- `@media (hover: none)`: a touch screen. Whatever only shows on hover can't be reached. Fingers need targets of about 44 pixels. Holding a finger down fires `contextmenu`, so right-click menus work as they are.
- On a touch screen the app turns `:hover` in stylesheets into `:active`, and `:focus` into `:focus-visible`, also in shadow roots: a highlight shows while a button is pressed and doesn't stay behind. A long press on a button clicks it when the finger lifts, unless you prevent its `contextmenu` or open something over it.
- In the player, the app handles taps on the picture itself: they show the controls, skip or speed up, and a `click` listener on the video doesn't hear them. A `mousedown` still arrives, and so does everything on your own elements.
- Keep the middle of the player and the top right corner free: play, the skip buttons and the next episode are there. The bottom right, above the seek bar, has room.
- In the player, the keyboard covers more than half of a phone on its side. The app moves your panel up so the text field stays in sight, if the panel or something around it has `position: fixed`. Everything else stays where it is, and the window keeps its size.
- Text fields with less than 16 pixels of text are hard to read and to hit.

Use the platform for what the app does differently: there are no files to open in a file manager, no window to resize, and no keyboard shortcuts.

## On a TV

A TV has a remote: four arrows, OK and Back. A game controller sends the same keys, so there's nothing extra to do for it. Its page is about 960 by 540 pixels, seen from the sofa.

- The arrows arrive as arrow keys and OK as Enter. The app moves the focus between Stremio's own buttons and whatever else can have the focus, so give your buttons a `tabindex` of 0 and a `:focus` style that's easy to see.
- A panel in a shadow root moves its own focus. Handle the arrow keys there, put the focus on something when it opens, and give it back when it closes.
- A text field opens the keyboard on OK, not when the focus reaches it. Typing is slow, so ask for little.
- Nobody copies, pastes or shares on a TV.

## Copying, pasting and sharing

The usual web calls work: `navigator.clipboard.writeText()`, `navigator.clipboard.readText()` and `navigator.share({ title, text, url })`. Reading the clipboard and sharing need a touch in the last five seconds, so call them from a button; otherwise they fail with `NotAllowedError`. Files can't be shared. On desktop `navigator.share` may not exist, so check for it first.

## The back button

If your plugin has a panel or a menu open, the phone's back button should close it. The app asks first, and does nothing itself if you say you handled it:

```js
window.addEventListener("enhanced-android-back", (e) => {
    if (e.defaultPrevented || !panelIsOpen()) return;
    e.preventDefault();
    closePanel();
});
```

It never fires on desktop, so no check is needed.

In picture-in-picture, `<html>` also has the class `enhanced-android-pip`, and everything but the video and its subtitles is hidden, your own elements too.
