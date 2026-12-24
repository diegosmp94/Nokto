# Supabase — Mon intervenant

- Project ref: `jgxacfectqwjpajjbjom`
- Region: `eu-west-1` (Ireland, EU)
- Ordered database migrations are stored in `migrations/`.
- All application tables have Row Level Security enabled; the Edge Function performs trusted writes.
- The browser contains only the public publishable key. Never add a secret or service-role key to `public/` or GitHub.
- `functions/mon-intervenant-api` is the server API used by GitHub Pages.

## Connected features

Supabase Auth handles registration, email verification, login, password recovery, and sessions. Particular registration asks only for an email and password. Professional registration collects the representative name, activity city, business name, business address, SIRET, and selected trades. After email confirmation, the professional stays pending until an authorized administrator approves the profile. Requests can only be published by approved professionals.

`/admin-professionnels.html` is the protected professional review queue. It checks membership in `public.admin_members` on the server, records decisions in `admin_audit`, and notifies the account in its notification center. SIRET and full business address are returned only to this admin queue, not the public provider directory. The first administrator must be granted access after creating and verifying their account. The full admin dashboard, payments, invoice generation, and disputes remain disabled. The legal company details and privacy text also need to be completed before public production use.

To grant the first administrator, replace the example address with the verified administrator account in the Supabase SQL editor:

```sql
INSERT INTO public.admin_members (member_id)
SELECT id
FROM public.members
WHERE email = lower('admin@example.fr')
  AND verified_at IS NOT NULL
ON CONFLICT (member_id) DO NOTHING;
```

## Auth configuration

In Supabase Authentication URL Configuration, set the Site URL to `https://monintervenant.fr` and allow `https://monintervenant.fr/compte.html?mode=verify` and `https://monintervenant.fr/compte.html?mode=recovery` as redirect URLs. Configure a production SMTP provider before inviting public registrations; the built-in email service is intended for limited testing.
