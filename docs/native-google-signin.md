# Native Google sign-in for Android (prep)

Prepared 2026-12-17. Code is in the repo but **inert**: nothing changes
for users until Jeff completes the Google Cloud / Supabase steps and a
new Android build ships. Email + Forgot password remains the working
path in the current app, exactly as the auth page says today.

## Design

Android Credential Manager shows the Google account picker and returns
a Google **ID token**. The WebView exchanges it with Supabase:

```ts
supabase.auth.signInWithIdToken({ provider: "google", token: idToken, nonce })
```

No external-browser OAuth, no URL tokens, no shared browser/WebView
storage — the AGENTS.md credential-free rule for native return routes
still holds. Nonce: the plugin generates a raw UUID nonce, sends its
SHA-256 hex to Google, and returns the raw nonce to the WebView for
Supabase verification.

## Code already in the repo

- `android/app/src/main/java/ca/verolane/chronosv/GoogleSignInPlugin.java`
  — Capacitor plugin `ChronosGoogleSignIn` (Credential Manager +
  `GetGoogleIdOption`). **Not registered in MainActivity yet**, and
  this repo's `android/` is a partial shell (no Gradle files), so it
  cannot break the current build.
- `src/lib/native-google-signin.ts` — availability check + Supabase
  exchange. Activates only when the plugin is present in the installed
  build **and** `VITE_GOOGLE_WEB_CLIENT_ID` is set.
- `src/routes/auth.tsx` — native branch wired; falls back to today's
  honest message when unavailable.

## Jeff steps (identity — Jeff only)

### 1. Google Cloud console (console.cloud.google.com)

Use the same Google account/project that owns the existing Chronos-V
OAuth consent screen if one exists; otherwise create a project named
"Chronos-V".

1. APIs & Services → OAuth consent screen: External, app name
   "Chronos-V", support email jeff@verolane.ca, privacy policy
   https://verolane.online/privacy-policy, terms
   https://verolane.online/terms. Add scopes only if asked:
   `openid`, `email`, `profile` for sign-in. (Calendar/Gmail scopes are
   the separate connector consent — do not widen this client.)
2. APIs & Services → Credentials → Create credentials → OAuth client ID:
   - **Web application** — name "Chronos-V Web (Supabase)". This is the
     important one: its client ID is the `serverClientId` / audience.
     Authorized redirect URI for Supabase:
     `https://dwijiddnnwfaisxijhao.supabase.co/auth/v1/callback`
     (confirm the project ref in Supabase → Settings → API).
   - **Android** — name "Chronos-V Android", package
     `ca.verolane.chronosv`, SHA-1 fingerprint(s):
     - Play App Signing SHA-1: Play Console → Chronos-V → Setup →
       App integrity → App signing key certificate → SHA-1.
     - Upload key SHA-1: same page, Upload key certificate.
     - Debug SHA-1 (for local testing): `keytool -list -v -keystore
       ~/.android/debug.keystore -alias androiddebugkey` (password
       `android`).
     Add one Android client per SHA-1 if the console requires it.
3. Copy the **Web** client ID (ends in `.apps.googleusercontent.com`).
   It is a public identifier, not a secret. The Web client **secret**
   goes only into Supabase (next step), never into chat or the repo.

### 2. Supabase dashboard

1. Authentication → Providers → Google: enable, paste the Web client
   ID and Web client secret. If Supabase shows a "Client IDs" field
   for native apps, also add the Android client ID there.
2. Authentication → URL configuration: Site URL
   `https://verolane.online`; redirect allow-list includes
   `https://verolane.online/auth` (existing web flow unchanged).

### 3. Lovable / web config

Set `VITE_GOOGLE_WEB_CLIENT_ID` to the Web client ID (Lovable env),
then publish. On its own this changes nothing in the current Android
build (plugin absent) or on web (native-only path).

### 4. Android build (Maren code, Jeff submission)

In the full Android project (Android Studio):

1. `android/app/build.gradle` dependencies:
   `androidx.credentials:credentials:1.3.0` (or newer),
   `androidx.credentials:credentials-play-services-auth:1.3.0`,
   `com.google.android.libraries.identity.googleid:googleid:1.1.1`.
2. Register the plugin in `MainActivity.onCreate` before `super`:
   `registerPlugin(GoogleSignInPlugin.class);`
3. Bump version to 1.2 / versionCode 3, build the signed AAB, upload
   to Play closed testing first.
4. Test on a real device: fresh install → Continue with Google →
   account picker → lands signed in; cancel returns quietly; an
   existing email account with the same address links or errors
   gracefully (record which).
5. Roll out only after closed-test proof; keep email sign-in visible
   as the fallback permanently.

## Rollback

Unset `VITE_GOOGLE_WEB_CLIENT_ID` and republish — the auth page returns
to today's message instantly, no app update needed. Disabling the
Supabase Google provider is the harder stop if tokens misbehave.
