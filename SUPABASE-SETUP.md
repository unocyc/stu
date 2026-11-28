# Student portal setup

This is a Supabase-backed portal scaffold, not a live/official deployment yet. The college name and program catalog are placeholders because they were not provided. The app does not contain seeded student records.

## Configure Supabase

1. Create a Supabase project for the college.
2. In the Supabase SQL Editor, run [`supabase/schema.sql`](./supabase/schema.sql). If upgrading an existing portal, run the updated script again to add the enrollment fields, allow staff-assigned student IDs, and add attendance/calendar tables and their RLS policies.
3. Add at least one real program to `public.programs` using the SQL Editor. The public enrollment form requires a valid program; do not insert placeholder or sample records.
4. Put the project URL and the browser-safe publishable/anon key in [`supabase-config.js`](./supabase-config.js), and replace `Your College` with the official institution name.
5. In Supabase Auth settings, configure the production HTTPS site URL, allowed redirect URLs (including the portal URL used by password-reset emails), and the college's email-confirmation settings.
6. Serve the site over localhost or HTTPS. Supabase authentication should not be tested by opening the file directly with a `file://` URL.

The browser config must contain only the project's public URL and publishable/anon key. **Never put a `service_role` key or database password in browser code.** Row-level security in the supplied schema must remain enabled.

## Provision the first admin

1. Use the portal's enrollment form to create the account with the admin's college-controlled email and valid required student/program details. No student ID is required at signup. Confirm the email if required. This creates a pending student profile; it does not grant admin access.
2. In the Supabase SQL Editor, replace the example email with that exact address and run:

   ```sql
   insert into public.admin_users (user_id, role)
   select id, 'admin'
   from auth.users
   where email = 'juanmarco137000@gmail.com'
   on conflict (user_id) do update set role = excluded.role;
   ```

3. Confirm that exactly one row was inserted or updated, then sign in through the portal. Admin access is determined by this table; users cannot assign or edit their own role through the website. Provision and remove admin roles only through a trusted Supabase process.

Admins can review and approve enrollment requests, manage student access and academic records, add programs and subjects to the course catalog, record attendance, publish calendar events and announcements, and update support requests. The admin role is deliberately not granted during public student sign-up.

## Account review and student data

Sign-up creates a pending profile. Staff must verify each student ID against the college's authoritative records and approve the profile before academic data is visible. This scaffold does not automatically verify an ID against a roster. Do not approve a profile based only on the information entered in the sign-up form.

Enrollment collects first name, optional middle name, surname, age, program, year level, and academic year. An administrator assigns the student ID on the enrollment request before approval; the database prevents activating a profile without an ID. Existing profiles are not automatically backfilled with the new name components or age; their existing full name remains available and an unset age displays as unavailable. Confirm that collecting age is appropriate for the institution before deploying.

Admins add the institution's real programs under **Programs**, then create the actual course/subject catalog under **Subjects** (code, title, program, year, academic year, term, units, and instructor). No sample courses are seeded because official catalog data has not been supplied.

Policies in the schema restrict student reads to the authenticated student's approved records; test those policies with separate student accounts before importing real data.

Before calling this an official portal, supply the institution's real name and programs, configure and test Supabase, verify the RLS policies and account approval workflow, and deploy under a college-controlled HTTPS domain.
