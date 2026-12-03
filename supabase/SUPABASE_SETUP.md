# Supabase Setup — Sub-Meter Electricity Billing (Future Fashion Pvt Ltd)

This is the backend setup for the Sub-Meter Electricity Billing app.
Everything technical is already prepared — the two SQL files below.
Your part is only: create the account + project, run the two files, and
send two values back to the agent.

> **Important:** this uses a **NEW** Supabase project. The old Easy Khata
> project (`bewx`) is **NOT** used for this app.

## Already prepared (no action needed from you)

| File | What it does |
|---|---|
| `supabase/schema.sql` | Creates all 6 tables (customers, WAPDA records, generator records, month rates, bills, payments), indexes, and security rules. |
| `supabase/seed.sql` | Adds the real November 2026 data: customer Mr Amir (meter 021633368), WAPDA + generator records, and bill FF-202611-001 for Rs 19,784.24. |

Both files are safe to run more than once — running them again will not
create duplicate rows.

## What you need to do

### Step 1 — Sign up on Supabase
1. Go to **https://supabase.com**
2. Click **Start your project** (or **Sign Up**).
3. Sign up with this email: **a.m.a63425@gmail.com**
   (Use Google sign-in with that account if it offers it — that is the
   simplest way.)

### Step 2 — Verify your email (only YOU can do this)
1. Open your Gmail inbox for **a.m.a63425@gmail.com**.
2. Find the email from Supabase and **click the verification link** inside it.
3. You will be taken back to Supabase, signed in.

> Nobody else can do this step — the link goes to your inbox only.

### Step 3 — Create a NEW project
1. In Supabase, click **New project**.
2. Fill it in like this:
   - **Name:** `future-fashion-billing`
   - **Database Password:** make a strong password yourself and save it
     somewhere safe (password manager / notebook). **Never send this
     password to the agent or anyone else** — the agent never needs it.
   - **Region:** `ap-southeast-1` (Singapore — closest to Pakistan, fastest).
3. Click **Create new project** and wait 1–2 minutes while it sets up.

### Step 4 — Run the two SQL files
1. In your new project, open **SQL Editor** from the left menu.
2. Click **New query**.
3. Open the file `supabase/schema.sql`, copy **all** of it, paste it into
   the query box, and click **Run**. Wait for "Success".
4. Click **New query** again.
5. Open the file `supabase/seed.sql`, copy **all** of it, paste it, and
   click **Run**. Wait for "Success".
6. The last part of `seed.sql` shows a small table — you should see:
   `customers 1, wapda_records 1, generator_records 1, bills 1`
   (month_rates 0 and payments 0 are correct — nothing there yet.)

If either run shows an error, take a screenshot of the error message and
send it to the agent — do not try to fix the SQL yourself.

### Step 5 — Copy the Project URL and anon key
1. In Supabase, go to **Settings** (gear icon, bottom left) → **API**.
2. Copy these **two values only**:
   - **Project URL** — looks like `https://xxxxxxxxxxxx.supabase.co`
   - **anon / public key** — a long key labelled `anon` / `public`
3. Send both values to the agent (WhatsApp/message).

> Copy the **`anon`** key, NOT the **`service_role`** key. The service_role
> key bypasses all security — it must never leave the Supabase dashboard
> and must never be put in the app.

### Step 6 — Agent wires up the app
Once you send the URL + anon key, the agent will put them in the app's
`config.js` and redeploy the app on Vercel. Your November bill
(FF-202611-001, Mr Amir, Rs 19,784.24) will then show in the live app.

## If something goes wrong

- **No verification email:** check Spam / Promotions in Gmail, then use
  "Resend verification email" on Supabase.
- **Project creation stuck:** wait 2–3 minutes and refresh; if it still
  fails, try again — you are not charged for a failed attempt.
- **SQL error:** screenshot the exact error and send it to the agent.
- **Forgot the database password:** it can be reset later from
  Settings → Database. The app does not need it.

## Security notes (for the record)

- The app has no login, so the database rules allow the public `anon` key
  to read/write the billing tables (same approach as the app's local data
  today). Access control is handled in the app itself.
- The `service_role` key is **never** stored in the code or in `config.js`.
- The old Easy Khata Supabase project (`bewx`) is untouched by this setup.
