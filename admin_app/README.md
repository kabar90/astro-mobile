# ASTRO MOBILE Admin Android

Separate Android wrapper for the existing admin dashboard.

- Application ID: `ly.astromobile.admin`
- Firebase project: `astro-mobile-notifications`
- Dashboard: existing GitHub Pages admin URL
- Customer app source, package ID and signing configuration are not used by this workflow.

The GitHub Actions workflow generates the Android host project in CI and builds an APK artifact. It does not modify customer-app workflows.

## Required Supabase Edge Function secrets

Set these in Supabase Dashboard → Edge Functions → Secrets before testing order pushes:

- `FIREBASE_SERVICE_ACCOUNT`: full Firebase service-account JSON with Firebase Cloud Messaging API permission.
- `ASTRO_ADMIN_WEBHOOK_SECRET`: long random secret, also configured as the request header secret on the Supabase Database Webhook.

Deploy the `astro-admin-fcm-send` function already created for this app. Configure a Database Webhook on `public.orders`, event INSERT, POST to:

`https://exkhbenfbwrbqprtyqas.supabase.co/functions/v1/astro-admin-fcm-send`

Add header `x-astro-webhook-secret` with the same `ASTRO_ADMIN_WEBHOOK_SECRET` value.

Do not put a Firebase service-account private key in this repository or in the APK.
