# daydream. ♡

Planner + study tracker + memories, with sign in and cloud storage (Supabase).

## Setup (5 mins)

1. Create a project at https://supabase.com
2. **SQL Editor** → paste all of `supabase/schema.sql` → Run
   (creates tables, row-level security, and the private `memories` photo bucket)
3. **Project Settings → API** → copy Project URL + anon public key into `config.js`
4. **Authentication → URL Configuration** → set Site URL to where you host this
   (e.g. `http://localhost:5500` for local, your Netlify/Vercel URL when live)
5. Optional: **Authentication → Providers → Email** → turn off "Confirm email" for instant signup while testing
6. Run it with any static server (VS Code Live Server, or `npx serve`)

## What's stored per user
study sessions, planner tasks, deadlines, habits, memory photos + captions.
Every table has RLS, so users can only ever read/write their own rows and photos.
