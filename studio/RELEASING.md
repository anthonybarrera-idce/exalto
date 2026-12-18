# Releasing Studio to testers

Studio ships as a Mac app (Apple Silicon) and a Windows installer. Installed copies check for a new
version when they open and every 4 hours (also **Exalto Hymn Studio → Check for Updates…**, or
**Settings → About → Check for updates**). **Updates are required:** a new version downloads at once. Found
when Studio opens, a screen covers the app until it's installed. Found while Studio is running, it only
shows a banner (Install or Later), so no one loses unsaved work; the next launch then requires it. A failed
check (offline) doesn't block anything.

Building is covered in [PACKAGING.md](PACKAGING.md). This file is about putting a build in testers' hands.

## How updates reach testers

| | Feed (Firebase Hosting, project `exalto-fe127`) | Install |
|---|---|---|
| **Mac** | `https://exalto-studio-mac.web.app/latest-mac.yml` | Update screen → **Install**: Studio has already downloaded the new `.dmg` to Downloads, checks its SHA-512, opens it and quits. The tester drags the app to Applications → **Replace**. |
| **Windows** | `https://exalto-studio-win.web.app/latest.yml` | Downloads in the background; update screen → **Restart now**. |

**Why the Mac needs one drag:** the tester builds are ad-hoc signed, not signed with an Apple Developer
ID. macOS only lets the built-in updater (Squirrel.Mac) replace an app with one signed by the same
developer, so it can't install them. Studio detects this at run time (`codesign` on itself). Once the Mac
build is signed with a Developer ID (`npm run dist:mac:signed`), Studio switches to the Windows-style
background update with no code change.

A `.dmg` Studio downloads itself isn't quarantined, so the new version opens without the Gatekeeper
prompt; only the first install needs it (see [TESTERS.md](TESTERS.md)).

## One-time setup

In `admin/` or `studio/update-host/` with the church Firebase account:

```bash
firebase hosting:sites:create exalto-studio-mac --project exalto-fe127
```

```bash
firebase hosting:sites:create exalto-studio-win --project exalto-fe127
```

If a name is taken, pick another and change it in **both** `studio/package.json` (`build.mac.publish` /
`build.win.publish`) and `studio/update-host/firebase.json`. Copies already installed keep checking the
old address, so settle the names before the first release.

These are their own Hosting sites: the admin, website and web-app deploys never touch them, and the feed
needs no sign-in (Hosting is public). No Firestore or Storage rules change.

## Each release (Mac)

On the Mac, in `studio/` (`.env.local` and the converter's `.venv` set up as in PACKAGING.md):

```bash
npm run release -- patch
```

It sets the version (`patch`, `minor`, `major` or e.g. `0.3.0`; no git commit or tag), runs
`npm run dist`, copies `latest-mac.yml`, the installer and its `.blockmap` into
`update-host/public/mac/` with a download page, and deploys that site.

While the Mac build isn't signed with a Developer ID, only the `.dmg` is published (the feed is rewritten
to list just the `.dmg`): that's what the tester builds download, and uploading the `.zip` failed from
the work network. Once the build is Developer ID signed, the script sees it and publishes the `.zip`
too, which macOS's own updater needs. Then commit the version bump
yourself.

- `--no-deploy`: stop before deploying (it prints the `firebase deploy` command).
- `--no-build`: deploy what's already in `release/` (e.g. after a failed deploy).

New testers get the app from `https://exalto-studio-mac.web.app/`.

## Each release (Windows)

On a Windows PC with the repo, Node, the converter's `.venv` and `.env.local`, in `studio\`, use the
**same version** as the Mac release:

```bash
npm run release -- 0.3.0
```

New testers: `https://exalto-studio-win.web.app/`.

## Testing an update without releasing

1. `npm run dist` (say version 0.2.0) and install that app.
2. Make a fake newer feed: copy `release/latest-mac.yml` and the `.dmg` into a folder, change
   `version:` in the copy to `0.2.1`, and serve it: `python3 -m http.server 8787` in that folder.
3. Open the installed app pointed at it:

   ```bash
   STUDIO_UPDATE_FEED=http://localhost:8787/ "/Applications/Exalto Hymn Studio.app/Contents/MacOS/Exalto Hymn Studio"
   ```

   The update screen for 0.2.1 appears within ~10 seconds. `npm run dev` with `STUDIO_UPDATE_FEED` set also checks it.

## Later: Developer ID signing

Get a Developer ID Application certificate, then build with `npm run dist:mac:signed` (signs, notarizes,
staples; see PACKAGING.md) instead of `dist:mac`. To release signed builds, change `"dist:mac"` in
`scripts/dist.cjs` to `"dist:mac:signed"`. The release script then publishes the `.zip` as well
(it checks the built app's signature), so make sure that upload works from where you release. The
first signed release still installs through the download-and-drag path (the copy doing the updating is the ad-hoc one); from then on updates install
themselves. For Windows, set `WIN_CSC_LINK` / `WIN_CSC_KEY_PASSWORD` to drop the SmartScreen warning.

## Limits

- Mac builds are Apple Silicon only. An Intel build needs an Intel (x86_64) Python for the converter;
  add `x64` to `build.mac.target` arch on such a machine and release from it (a combined feed would
  then need both builds staged together).
- Release notes: not shown yet; the update screen just names the version.
