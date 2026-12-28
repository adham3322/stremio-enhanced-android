# Installing and updating with Obtainium

[Obtainium](https://obtainium.imranr.dev) installs apps straight from their GitHub releases and tells you when there's an update. With it you don't have to pick the right APK or come back here for new versions.

## Add the app

1. Install Obtainium, open it and press **Add**.
2. Paste this as the **App source URL**:

   ```
   https://github.com/t6fb3m59/stremio-enhanced-android
   ```

3. Turn on **Include prereleases**, under Release options. Every version so far is a pre-release, and Obtainium finds nothing without it. Leave the rest as it is: it already picks the APK for your phone's processor.
4. Press **Add** next to the address, then **Install** on the page that opens.
5. The first time, Android asks whether Obtainium may install apps: turn on **Allow from this source** and go back.

On phones with Google Play, Play Protect may say it hasn't seen the app before. **Scan app** sends the APK to Google first. To skip that, press **More details**, then **Install without scanning**.

## Update

Obtainium checks by itself now and then. To check right away, pull its list down. When there's a new version, press **Update** next to Stremio Enhanced. Your plugins, themes and settings stay.

This app also tells you about new versions. Install them from Obtainium all the same: it can't read version names like `beta.2` off the phone, so after an update by hand it may show the wrong version.

## You installed the APK by hand before

Add it to Obtainium the same way. Both use the same files, so nothing has to be uninstalled. Android may ask once whether Obtainium may update the app.

## If something goes wrong

- **"Could not find a suitable release":** Include prereleases is off. Turn it on and press Add again.
- **"Too many requests":** GitHub allows a limited number of checks per hour from one address, which a VPN shares with others. Wait an hour, or add a GitHub token in Obtainium's settings.
- **The update won't install:** see "App not installed" in [Troubleshooting](troubleshooting.md).
