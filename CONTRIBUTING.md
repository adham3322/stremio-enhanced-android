# Contributing

Issues and PRs are welcome.

- **Two halves.** `web/` is what runs inside Stremio's page: Stremio Enhanced's own page code (the `vendor/stremio-enhanced` submodule, unchanged) on top of small stand-ins for Electron and Node. `app/` is the Android app: the WebView, mpv, files, and the streaming server. They talk over one channel: `web/src/native.ts` and `WebBridge.kt`. [docs/how-it-works.md](docs/how-it-works.md) has the details.
- **Keep upstream unchanged.** If a feature can be fixed in Stremio Enhanced itself, fix it there. Here, replace only what can't work on Android.
- **Plugins come first.** The plugin API must behave as it does on desktop. When Android can't do something, the call answers with an empty result instead of failing.
- **Stremio's names can change.** If you rely on another class or picture of Stremio's page, run `npm run names` in `web/`: it checks that they all still exist.
- Never log or store stream links or addon addresses: with debrid, they contain the account's API key.
- In UI text and docs, write "addon", never "add-on".

## Building and checking

See [Building](README.md#building). Before sending a change:

```sh
(cd web && npm run check && npm test)
./gradlew :app:testDebugUnitTest :app:lintDebug :app:assembleDebug
```

`-Pabis=x86_64` (or `arm64-v8a`) builds for one kind of device only, which is much quicker. Test builds install next to a release build, as their own app.

By contributing, you agree that your contributions are licensed under the [GNU AGPL v3 or later](LICENSE), like the rest of the project.
