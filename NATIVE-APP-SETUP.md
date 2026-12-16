# Still Waters — iOS app setup

The iOS app is a Capacitor shell around the live site (`https://by-still-waters.com/feed`).
Web changes you push to Vercel show up in the app right away — no App Store update needed.
You only rebuild the app when native things change (plugins, icon, permissions, version).

Bundle ID: `com.treetopbusiness.stillwaters`

---

## 1. Apple Developer portal (developer.apple.com → Certificates, Identifiers & Profiles)

1. **Find your Team ID** — Membership details page (10 characters, like `AB12CD34EF`).
2. **Identifiers → +  → App IDs → App**
   - Description: `Still Waters`, Bundle ID (explicit): `com.treetopbusiness.stillwaters`
   - Capabilities: tick **Associated Domains**, **Push Notifications**, **Sign in with Apple**
3. **Keys → +** — name it `Still Waters APNs`, tick **Apple Push Notifications service (APNs)**.
   Download the `.p8` (you only get one download) and note the **Key ID**.
4. **Keys → +** again — name it `Still Waters Sign in with Apple`, tick **Sign in with Apple**,
   configure → primary App ID `com.treetopbusiness.stillwaters`. Download the `.p8`, note its Key ID.
   *(You can reuse one key for both if you prefer.)*

## 2. App Store Connect (appstoreconnect.apple.com)

1. **Apps → + → New App** — iOS, name `Still Waters`, bundle ID from step 1, SKU `stillwaters`.
2. **Users and Access → Integrations → App Store Connect API → +**
   name `GitHub builds`, access **Admin** (needed so the cloud build can create signing certificates).
   Download the `.p8`, note the **Key ID** and the **Issuer ID** at the top of the page.

## 3. GitHub repo secrets (repo → Settings → Secrets and variables → Actions)

| Secret | Value |
|---|---|
| `APPLE_TEAM_ID` | Team ID from step 1.1 |
| `ASC_KEY_ID` | App Store Connect API Key ID (step 2.2) |
| `ASC_ISSUER_ID` | Issuer ID (step 2.2) |
| `ASC_KEY_P8` | Full contents of the App Store Connect `.p8` file, including the BEGIN/END lines |
| `CERTIFICATE_PRIVATE_KEY` | The private key the build uses for your App Store distribution certificate (made once, keep it secret) |

## 4. Vercel environment variables (for native push)

| Variable | Value |
|---|---|
| `APNS_KEY_ID` | APNs Key ID (step 1.3) |
| `APNS_TEAM_ID` | Team ID |
| `APNS_KEY_P8` | Full contents of the APNs `.p8` file |

## 5. Universal links

In `.well-known/apple-app-site-association`, Team ID `7QD66T6W9F` is already filled in.
After deploying, check `https://by-still-waters.com/.well-known/apple-app-site-association` loads as JSON.

## 6. Supabase

1. **SQL Editor** → run `supabase/native-app-migration.sql` (push tokens, blocks, reports).
2. **Authentication → Providers → Apple** → enable. Client IDs: `com.treetopbusiness.stillwaters`.
   (Secret key fields are only needed for web Apple sign-in, which the site doesn't use.)
3. **Authentication → Email Templates → Magic Link** — add the code so people can type it in the app:
   `Or enter this code in the app: {{ .Token }}`
4. **Authentication → URL Configuration → Redirect URLs** — make sure `https://by-still-waters.com/auth` is listed.
5. Resend: turn **click tracking off** for sign-in emails, or links won't open the app directly
   (the 6-digit code still works either way).

## 7. Build

GitHub → **Actions → iOS → TestFlight → Run workflow**. About 15 minutes later the build appears in
App Store Connect → TestFlight. Add yourself as an internal tester and install with the TestFlight app.

## 8. Before submitting for review

- App Privacy questionnaire: collects email, name, user content (posts, photos), user ID; used for app functionality; not used for tracking. (Google Analytics on the site counts as analytics data — declare it.)
- Privacy policy URL: `https://by-still-waters.com/privacy` · Support URL: `https://by-still-waters.com`
- Screenshots: 6.9" iPhone (1320 × 2868), at least 3.
- Review notes: reviewers can't receive your sign-in emails, so tell them to use **Sign in with Apple**
  (no demo account needed). Mention where Report/Block live (••• on any post, comment or profile) and
  that account deletion is in the avatar menu.
- Moderation: reports email you and land in `stillwaters.reports`. Apple expects action within 24 hours.

---

# Android (Google Play)

Package name: `com.treetopbusiness.stillwaters`. The Android app loads the same live site as iOS.
On Android there's no Sign in with Apple; people use email (link or 6-digit code) or a password.

## A. GitHub secrets (once)

| Secret | Value |
|---|---|
| `ANDROID_KEYSTORE_BASE64` | From "Still Waters Android upload key.txt" |
| `ANDROID_KEYSTORE_PASSWORD` | From the same file (then delete the file) |

## B. First build

GitHub → Actions → **Android → Google Play** → Run workflow. When it finishes, open the run →
**Artifacts** → download the zip → inside is `app-release.aab`.

## C. Play Console (play.google.com/console, Treetop Business Solutions account)

1. **Create app**: name `Still Waters Community`, English (US), App, Free; accept declarations.
2. **App content** (Policy → App content), answer each:
   - Privacy policy: `https://by-still-waters.com/privacy`
   - App access: *All or some functionality is restricted* → add instructions with the review
     account's email and password (see D)
   - Ads: No · Content rating: questionnaire (social/UGC, no violence etc.) · Target audience: 13+
   - Data safety: collects Email, Name, Photos, Other user content, User IDs, Religious beliefs;
     all for App functionality; encrypted in transit; users can request deletion (in-app Delete account)
   - Government apps, financial features, health: No
3. **Test and release → Testing → Internal testing** → Create release → upload `app-release.aab`
   → accept **Play App Signing** → add yourself as a tester → roll out. Install from the opt-in link.
4. **Store listing**: reuse the App Store text. Graphics needed: 512×512 icon (`resources/icon.png`
   scaled), 1024×500 feature graphic, 2+ phone screenshots.
5. When ready: **Production** → create release from the internal one → send for review.
   (Organization accounts don't need the 12-tester / 14-day closed test that personal accounts do.)

## D. Review account (both stores)

Supabase → Authentication → Users → **Add user** → email `review@by-still-waters.com`, a password,
**Auto Confirm**. Reviewers sign in with **Sign in with Email → Have a password? Sign in with it**.

## E. Links that open the app (after step C3)

Play Console → Test and release → **App integrity** → App signing → copy the **SHA-256** fingerprint
and send it to Claude for `/.well-known/assetlinks.json`.

## F. Push notifications on Android (Firebase, free)

1. console.firebase.google.com → Add project `Still Waters` → Add app → Android →
   package `com.treetopbusiness.stillwaters` → download `google-services.json`.
2. GitHub secret `GOOGLE_SERVICES_JSON` = the whole file.
3. Firebase → Project settings → Service accounts → **Generate new private key** →
   Vercel env `FCM_SERVICE_ACCOUNT_JSON` = the whole file.
4. Tell Claude to switch `ANDROID_PUSH_READY` on in `native.js`, then run a new Android build.

## G. Automatic uploads (optional, after the first manual upload)

Play Console → Setup → API access → create a service account with Release permissions →
GitHub secret `PLAY_SERVICE_ACCOUNT_JSON`. The workflow then uploads each build to Internal testing.
