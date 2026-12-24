# Supabase — Mon intervenant

This directory contains the database migrations for the Mon intervenant marketplace.

- Project ref: `jgxacfectqwjpajjbjom`
- Region: `eu-west-1` (Ireland, EU)
- Migrations are ordered by timestamp and are applied once.
- Every public table has Row Level Security enabled.
- Browser code must never contain a Supabase secret/service-role key. Business operations need a trusted server or Edge Function.

The database schema is deployed. The existing GitHub Pages site is static, so the public app is not yet connected to this database. Before real registrations, offers, bookings, or payments use it, migrate the Node.js backend from SQLite/custom authentication to Supabase Auth/Postgres and deploy that backend to a server host.
