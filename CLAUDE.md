# Exalto monorepo

One Firebase project (`exalto-fe127`) shared by several apps:

| Folder | App |
|---|---|
| `exalto/` | Mobile app (Expo, iOS/Android/web), see `exalto/AGENTS.md` |
| `admin/` | Admin web app (Vite + React), plus `firestore.rules`, `storage.rules`, Cloud Functions in `admin/functions` |
| `studio/` | Hymn Studio desktop app (Electron) |
| `services/hymn-studio/` | Python converter used by Studio (slides/PDF → score, lyrics, audio, `practice.json`) |
| `website/` | exalto.app landing page |

## Keep the apps in sync

When a change touches something the apps share, update **every app that uses it** in the same task,
or list in your report what still needs doing in the others. Don't leave one app writing data another
can't read.

Shared things to check:
- **Firestore data shapes:** `hymns`, `hymnals`, `users`, `handles`, `studioAccess`, `auditLog`, composer requests.
  - `catalog/*` (published hymns in chunk docs + `catalog/meta` versions) is written only by the `syncHymnToCatalog` /
    `rebuildCatalog` functions and read by the mobile app. Hymn fields the app shows come from it, so a new hymn field the
    app needs just works; a field that must stay out of the app goes in `CATALOG_SKIP` in `admin/functions/src/index.ts`.
  - `pushTokens`, `pushSends` and `newHymnPushes` (push notifications) are written by the mobile app (tokens only) and the
    push functions in `admin/functions/src/index.ts`. Publishing a hymn queues an automatic "New hymn" notification
    (`queueNewHymnPush` → `runPushQueue`), sent to everyone or only testers per the `newHymnPush` feature switch.
    The "Notify all app users" switch (Studio's Upload to Exalto, batch upload, Add notes and Library editor, the admin's hymn editor; owners and
    admins) calls `notifyHymnUsers`: that hymn goes to everyone whatever the switch says, as "Updated hymn" if it was
    already published; a draft waits for its publish. One entry per hymn in `newHymnPushes`, batched every 5 minutes.
  - `updates/*` (the app's Updates inbox, the bell) is public and written only by functions in `admin/functions/src/index.ts`:
    `postAnnouncement` (announcements sent to everyone from the admin's Notifications page, now or scheduled) and
    `recordComposerUpdate` (a composer's hymn first published, or its first recording). One doc per event, no
    per-follower fan-out: the app queries the composers in `users/{uid}.followingComposers` (`in`, 30 at a time) and keeps
    read state in `users/{uid}.updatesSeenAt` (on the device when signed out). Its two composite indexes are in
    `admin/firestore.indexes.json`.
  - `config/features` also holds the store versions (`latestIos`, `latestAndroid`, `minVersion`, set in admin → System →
    Features → App versions). The mobile app's `components/store-update.tsx` shows an Update banner below the latest
    version and a required-update screen below the minimum. The `syncStoreVersions` function (hourly) and
    `checkStoreVersions` (admin's "Check the stores now") raise the latest versions from the App Store lookup and the
    Play Developer API, and record what they found in `config/storeSync` (admins read it).
  - `likeCounts/summary` (likes per hymn from `users/{uid}.favorites`) is kept by the `syncLikeCounts` function and read by
    the admin's Most liked card. Renaming or reshaping `favorites` means updating that function too.
  - Who reads and writes them: the mobile app (`exalto/src/lib`, `exalto/src/context`), the admin (`admin/src/lib`) and Studio (`studio/src/renderer/src/lib`).
  - A new or renamed field needs the writers, the readers, and the types in each app.
- **Hymn fields:** number vs. display label, hymnal, status, lyrics sections, recordings (`audioUri`, `acapellaUri`), `practice`, `ownerUid`.
- **Hymnals:** name, color, kind, visibility, offline, order, `thumbnailUrl`. They're edited in the admin, Studio and the app.
- **Roles and access:** custom claims (`role`, `composer`), `setUserRole` and related Cloud Functions, and what each app shows per role.
- **Security rules:** `admin/firestore.rules` and `admin/storage.rules` must allow what every app writes. Rules and functions aren't deployed by Claude; give the user the deploy command.
- **`practice.json` format:** written by `services/hymn-studio`, read by the mobile app's practice tool and by Studio.
- **User-facing wording:** Spanish and English strings live in each app (`exalto/src/i18n/strings.ts`, `studio/src/renderer/src/lib/i18n.ts`, the admin's pages). Keep terms consistent across apps.

## Working in this repo

- Never read, print or commit `.env` / `.env.local` files or credentials.
- Deploys (Firebase rules, functions, hosting) and pushes are done by the user from Terminal with the church account.
- Commits in this folder use the church git identity (`~/.gitconfig-idce`).
