# Supabase — Mon intervenant

- Project ref: `jgxacfectqwjpajjbjom`
- Region: `eu-west-1` (Ireland, EU)
- Ordered database migrations are stored in `migrations/`.
- All application tables have Row Level Security enabled; the Edge Function performs trusted writes.
- The browser contains only the public publishable key. Never add a secret or service-role key to `public/` or GitHub.
- `functions/mon-intervenant-api` is the server API used by GitHub Pages.

## Connected features

Supabase Auth handles registration, email verification, login, password recovery, and sessions. The API handles profiles, provider discovery, requests, fixed-price quotes, messages, favorites, notifications, and support tickets. Professional providers stay pending until an administrator validates their profile. Requests can only be published by approved professionals.

Payments, invoice generation, disputes, and the admin console remain disabled until their server-side integrations are completed. The legal company details and privacy text also need to be completed before public production use.

## Auth configuration

In Supabase Authentication URL Configuration, set the Site URL to `https://monintervenant.fr` and allow `https://monintervenant.fr/compte.html?mode=verify` and `https://monintervenant.fr/compte.html?mode=recovery` as redirect URLs. Configure a production SMTP provider before inviting public registrations; the built-in email service is intended for limited testing.
