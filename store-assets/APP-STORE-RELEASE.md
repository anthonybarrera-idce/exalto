# Exalto 3.0.0 — App Store release checklist

Live on the App Store: **2.0.5** (April 2024). This release: **3.0.0** (`exalto/app.json`, not committed).
Bundle ID `com.iglesiadecristoenelgin.idchimnos`, EAS project `idcelgin/IDCHimnos`. Build numbers are set by EAS (`appVersionSource: remote`, `autoIncrement`).

## 1. Before building (blockers)

- [ ] **EAS production env vars.** The `production` environment on EAS has **no variables**. A cloud build would ship without Firebase config, so the app would not load hymns. Add every `EXPO_PUBLIC_*` the app reads:
  `EXPO_PUBLIC_FIREBASE_API_KEY`, `EXPO_PUBLIC_FIREBASE_APP_ID`, `EXPO_PUBLIC_FIREBASE_AUTH_DOMAIN`, `EXPO_PUBLIC_FIREBASE_PROJECT_ID`, `EXPO_PUBLIC_FIREBASE_STORAGE_BUCKET`, `EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID`, `EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID`.
  Quickest, from `exalto/`: `eas env:push production --path .env.local` (check the list it shows before confirming).
- [ ] **Backend for accounts** (from `mobile-auth-setup.md`): deploy the rules and functions the new account, handle, composer and playlist features need:
  `cd admin && npx firebase deploy --only firestore:rules,storage,functions`
  (run `npx firebase login --reauth` first; your CLI login has expired).
- [ ] **Firebase Auth / Apple / Google console steps** from `mobile-auth-setup.md` (providers on, Apple Services ID + key, Google iOS client, SHA-1s for Android).
- [ ] **Privacy policy URL.** Required now that the app creates accounts. It must be live before you submit.
- [ ] Commit the version bump (and the rest of `main`) so the build matches a commit.

## 2. Build and upload (Terminal, church account)

```
cd exalto
eas build --platform ios --profile production
eas submit --platform ios --latest
```

`eas submit` asks you to sign in to Apple and uploads the build to App Store Connect / TestFlight. Apple takes about 10–30 minutes to process it.

- [ ] Install from TestFlight on a real iPhone and check: hymns load, sign in with Apple and Google, play a recording, open Practice, create a playlist, delete a test account.

## 3. App Store Connect

1. **+ Version** → `3.0.0`. Attach the processed build.
2. **App name / subtitle.** Check that the store name is "Exalto" if the old listing still uses the previous name.
3. **Screenshots** → iPhone 6.9″ display. Upload `app-store/6.9in/es/01–08.jpg` to Spanish and `app-store/6.9in/en/01–08.jpg` to English (1320×2868, no alpha). Apple scales these down for smaller iPhones, so the 6.5″ set is optional. iPad (from 3.3.0): iPad 13″ display gets `app-store/13in/es/01–05.png` and `app-store/13in/en/01–05.png` (2064×2752 portrait and 2752×2064 landscape, no alpha). `push-app-store.sh` uploads both sets.
4. **What's New** (below).
5. **App Privacy.** Update the "nutrition label": the app now collects **name, email, user ID** (account), plus user content (liked hymns, playlists, profile), linked to the user, not used for tracking.
6. **Sign-In Information for App Review.** Sign-in is optional (guest mode), so you can untick "Sign-in required" and say so in the notes. Or give them a demo email account.
7. **Review notes** (suggestion): "Guest mode works without an account. Accounts (Apple, Google, email) save liked hymns and playlists. Account deletion: avatar → Settings → Delete account."
8. Submit for review. Choose manual or automatic release.

## What's New — draft, needs human review

**Español**
Exalto 3.0 es un rediseño completo:
- Nueva pestaña Explorar para descubrir himnarios y nuevos himnos de la comunidad.
- Escucha con piano o a cappella cuando el himno tiene las dos grabaciones.
- Practica tu voz con notas de figuras: soprano, contralto, tenor y bajo, con varios sonidos y control de tempo.
- Crea listas y ordena lo que sonará después.
- Búsqueda por título, letra, compositor o himnario.
- Inicia sesión con Apple, Google o correo para guardar tus favoritos y listas, o sigue como invitado.

**English**
Exalto 3.0 is a complete redesign:
- New Discover tab to browse hymnals and new hymns from the community.
- Listen with piano or a cappella when a hymn has both recordings.
- Practice your part with shape notes: soprano, alto, tenor and bass, with several sounds and tempo control.
- Build playlists and line up what plays next.
- Search by title, lyrics, composer or hymnal.
- Sign in with Apple, Google or email to keep your likes and playlists, or continue as a guest.
