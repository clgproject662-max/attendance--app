# Attendance App

College attendance management application with an Expo React Native mobile
app and a Node.js, Express, and MongoDB backend.

## Run locally

From this directory:

```powershell
npm install
npm run dev
```

Configure `backend/.env` from `backend/.env.example`. The launcher selects the
computer's LAN address for the Expo app; keep the phone and computer on the same
Wi-Fi.

`npm run dev` starts all development services together:

- the Node.js/MongoDB backend
- the Expo mobile app
- the static attendance website

The website will open at `http://localhost:5500` and the Expo app at its Metro
address. Press `Ctrl+C` once to stop every running service.

To include the Expo web browser target as well as the static website, run
`npm run dev:web`.

## Production setup

Deploy the backend to a hosting service that stays online and provides a stable
HTTPS hostname. Set `MONGODB_URI`, `JWT_SECRET`, `NODE_ENV=production`,
`PORT` (if required by the host), and `FRONTEND_ORIGIN` in the backend host's
environment settings. Keep these server credentials out of the mobile app.
Verify the deployed API at `https://your-api-host/api/health`; it must return
HTTP 200 and `"database":"Connected"`.

Set `EXPO_PUBLIC_API_URL` to that same deployed API URL in the Expo project's
`preview` and `production` environments. This value is public app
configuration, not a secret. The build rejects missing URLs, local addresses,
HTTP production endpoints, and temporary `trycloudflare.com` tunnels rather
than producing an APK that cannot connect.

The website can use that same API by setting
`window.ATTENDANCE_API_BASE_URL` to the same URL before its application scripts
run. Its hosting origin must also be included in the backend's
`FRONTEND_ORIGIN`. The website is maintained in the sibling
`attendance-normal` repository.

## Shared attendance and live reports

The mobile app and website use the same `/api/attendance` endpoints and
MongoDB `attendances` collection. New five-period submissions are stored as
one `Attendance` document per student, date, class, and period. The older
`periodattendances` collection is retained as a read-compatible source until
its existing records are copied; the migration never deletes or edits those
source records.

To migrate existing period sessions, first run a dry run and review the counts:

```powershell
npm run migrate:period-attendance --prefix backend
```

Apply the idempotent upsert only after reviewing the preview:

```powershell
npm run migrate:period-attendance --prefix backend -- --apply
```

The existing website Admin dashboard and Daily Attendance Report poll the
shared API every 15 seconds. The Daily Report filters by date, programme,
department, class, and period; its PDF is generated from the same filtered
report response.

## Build and install Android APK

In the Expo project's Environment Variables settings, create a plain-text
`EXPO_PUBLIC_API_URL` variable for both the `preview` and `production`
environments, using the stable HTTPS API URL above. Then, from this directory:

```powershell
npm run build:android-apk
```

Download the completed APK from EAS and install it on the phone. Each APK
contains its API URL at build time; rebuilding is required after changing the
URL. If Android will not install it as an update, increment `android.versionCode`
in `mobile/app.config.js`, or uninstall the previous APK first.

See [mobile/README.md](./mobile/README.md) for detailed local development,
deployment, and release notes.
