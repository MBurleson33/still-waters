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
