-- Supabase setup draft for the college student portal.
-- Load and verify each student through a trusted staff process before changing
-- student_profiles.status from 'pending' to 'active'.

create extension if not exists pgcrypto;

create table if not exists public.programs (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,
  name text not null,
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);

create table if not exists public.student_profiles (
  user_id uuid primary key references auth.users(id) on delete cascade,
  student_number text not null unique,
  full_name text not null,
  email text not null,
  program_id uuid not null references public.programs(id),
  year_level smallint not null check (year_level between 1 and 8),
  academic_year text not null,
  status text not null default 'pending' check (status in ('pending', 'active', 'suspended')),
  created_at timestamptz not null default now()
);

alter table public.student_profiles add column if not exists email text;
alter table public.student_profiles add column if not exists first_name text;
alter table public.student_profiles add column if not exists middle_name text;
alter table public.student_profiles add column if not exists last_name text;
alter table public.student_profiles add column if not exists age smallint check (age between 1 and 120);

create table if not exists public.admin_users (
  user_id uuid primary key references auth.users(id) on delete cascade,
  role text not null check (role in ('admin', 'registrar')),
  created_at timestamptz not null default now()
);

create table if not exists public.subjects (
  id uuid primary key default gen_random_uuid(),
  code text not null,
  title text not null,
  units numeric(4, 1) not null default 0 check (units >= 0),
  program_id uuid not null references public.programs(id),
  year_level smallint not null check (year_level between 1 and 8),
  academic_year text not null,
  term text not null,
  instructor text,
  created_at timestamptz not null default now(),
  unique (code, program_id, year_level, academic_year, term)
);

create table if not exists public.enrollments (
  id uuid primary key default gen_random_uuid(),
  student_id uuid not null references public.student_profiles(user_id) on delete cascade,
  subject_id uuid not null references public.subjects(id) on delete cascade,
  grade text,
  created_at timestamptz not null default now(),
  unique (student_id, subject_id)
);

create table if not exists public.class_schedules (
  id uuid primary key default gen_random_uuid(),
  subject_id uuid not null references public.subjects(id) on delete cascade,
  day_of_week text not null,
  start_time time not null,
  end_time time not null,
  room text,
  instructor text,
  check (end_time > start_time)
);

create table if not exists public.announcements (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  body text not null,
  program_id uuid references public.programs(id) on delete cascade,
  year_level smallint check (year_level between 1 and 8),
  published_at timestamptz,
  created_at timestamptz not null default now()
);

create table if not exists public.support_requests (
  id uuid primary key default gen_random_uuid(),
  student_id uuid not null references public.student_profiles(user_id) on delete cascade,
  subject text not null,
  message text not null,
  status text not null default 'open' check (status in ('open', 'in_progress', 'resolved')),
  created_at timestamptz not null default now()
);

create table if not exists public.attendance_records (
  id uuid primary key default gen_random_uuid(),
  student_id uuid not null references public.student_profiles(user_id) on delete cascade,
  subject_id uuid not null references public.subjects(id) on delete cascade,
  attendance_date date not null,
  status text not null check (status in ('present', 'late', 'absent', 'excused')),
  note text,
  created_at timestamptz not null default now(),
  unique (student_id, subject_id, attendance_date),
  constraint attendance_requires_enrollment
    foreign key (student_id, subject_id)
    references public.enrollments(student_id, subject_id)
    on delete cascade
);

create table if not exists public.calendar_events (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  description text not null default '',
  event_date date not null,
  program_id uuid references public.programs(id) on delete cascade,
  year_level smallint check (year_level between 1 and 8),
  created_at timestamptz not null default now()
);

create index if not exists enrollments_student_id_idx on public.enrollments(student_id);
create index if not exists announcements_published_at_idx on public.announcements(published_at desc);
create index if not exists support_requests_student_id_idx on public.support_requests(student_id);
create index if not exists attendance_records_student_date_idx on public.attendance_records(student_id, attendance_date desc);
create index if not exists calendar_events_event_date_idx on public.calendar_events(event_date);

create or replace function public.create_pending_student_profile()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  first_name_value text := nullif(trim(new.raw_user_meta_data ->> 'first_name'), '');
  middle_name_value text := nullif(trim(new.raw_user_meta_data ->> 'middle_name'), '');
  last_name_value text := nullif(trim(new.raw_user_meta_data ->> 'last_name'), '');
  age_value smallint := nullif(new.raw_user_meta_data ->> 'age', '')::smallint;
  student_number_value text := nullif(trim(new.raw_user_meta_data ->> 'student_number'), '');
  academic_year_value text := nullif(trim(new.raw_user_meta_data ->> 'academic_year'), '');
begin
  if first_name_value is null or last_name_value is null
    or age_value is null or student_number_value is null or academic_year_value is null then
    raise exception 'Required enrollment details are missing';
  end if;

  insert into public.student_profiles (
    user_id,
    student_number,
    full_name,
    email,
    first_name,
    middle_name,
    last_name,
    age,
    program_id,
    year_level,
    academic_year,
    status
  )
  values (
    new.id,
    student_number_value,
    concat_ws(' ', first_name_value, middle_name_value, last_name_value),
    new.email,
    first_name_value,
    middle_name_value,
    last_name_value,
    age_value,
    nullif(new.raw_user_meta_data ->> 'program_id', '')::uuid,
    nullif(new.raw_user_meta_data ->> 'year_level', '')::smallint,
    academic_year_value,
    'pending'
  );
  return new;
end;
$$;

create or replace function public.is_portal_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.admin_users a
    where a.user_id = (select auth.uid())
  );
$$;

revoke all on function public.is_portal_admin() from public;
grant execute on function public.is_portal_admin() to authenticated;

drop trigger if exists create_student_profile_after_signup on auth.users;
create trigger create_student_profile_after_signup
after insert on auth.users
for each row execute procedure public.create_pending_student_profile();

alter table public.programs enable row level security;
alter table public.student_profiles enable row level security;
alter table public.admin_users enable row level security;
alter table public.subjects enable row level security;
alter table public.enrollments enable row level security;
alter table public.class_schedules enable row level security;
alter table public.announcements enable row level security;
alter table public.support_requests enable row level security;
alter table public.attendance_records enable row level security;
alter table public.calendar_events enable row level security;

drop policy if exists "Anyone can read active programs" on public.programs;
drop policy if exists "Students can read their own profile" on public.student_profiles;
drop policy if exists "Users can read their own admin role" on public.admin_users;
drop policy if exists "Admins can manage student profiles" on public.student_profiles;
drop policy if exists "Admins can manage programs" on public.programs;
drop policy if exists "Admins can manage subjects" on public.subjects;
drop policy if exists "Admins can manage enrollments" on public.enrollments;
drop policy if exists "Admins can manage class schedules" on public.class_schedules;
drop policy if exists "Admins can manage announcements" on public.announcements;
drop policy if exists "Admins can manage support requests" on public.support_requests;
drop policy if exists "Active students can read their program subjects" on public.subjects;
drop policy if exists "Active students can read their own enrollments" on public.enrollments;
drop policy if exists "Active students can read schedules for their enrolled subjects" on public.class_schedules;
drop policy if exists "Active students can read announcements for their program" on public.announcements;
drop policy if exists "Students can read their own support requests" on public.support_requests;
drop policy if exists "Active students can submit support requests" on public.support_requests;
drop policy if exists "Admins can manage attendance records" on public.attendance_records;
drop policy if exists "Students can read their own attendance records" on public.attendance_records;
drop policy if exists "Admins can manage calendar events" on public.calendar_events;
drop policy if exists "Active students can read relevant calendar events" on public.calendar_events;

create policy "Anyone can read active programs"
on public.programs for select
to anon, authenticated
using (is_active);

create policy "Students can read their own profile"
on public.student_profiles for select
to authenticated
using (user_id = (select auth.uid()));

create policy "Users can read their own admin role"
on public.admin_users for select
to authenticated
using (user_id = (select auth.uid()));

create policy "Admins can manage student profiles"
on public.student_profiles for all
to authenticated
using ((select public.is_portal_admin()))
with check ((select public.is_portal_admin()));

create policy "Admins can manage programs"
on public.programs for all
to authenticated
using ((select public.is_portal_admin()))
with check ((select public.is_portal_admin()));

create policy "Admins can manage subjects"
on public.subjects for all
to authenticated
using ((select public.is_portal_admin()))
with check ((select public.is_portal_admin()));

create policy "Admins can manage enrollments"
on public.enrollments for all
to authenticated
using ((select public.is_portal_admin()))
with check ((select public.is_portal_admin()));

create policy "Admins can manage class schedules"
on public.class_schedules for all
to authenticated
using ((select public.is_portal_admin()))
with check ((select public.is_portal_admin()));

create policy "Admins can manage announcements"
on public.announcements for all
to authenticated
using ((select public.is_portal_admin()))
with check ((select public.is_portal_admin()));

create policy "Admins can manage support requests"
on public.support_requests for all
to authenticated
using ((select public.is_portal_admin()))
with check ((select public.is_portal_admin()));

create policy "Active students can read their program subjects"
on public.subjects for select
to authenticated
using (
  exists (
    select 1
    from public.student_profiles p
    where p.user_id = (select auth.uid())
      and p.status = 'active'
      and p.program_id = subjects.program_id
      and p.year_level = subjects.year_level
      and p.academic_year = subjects.academic_year
  )
);

create policy "Active students can read their own enrollments"
on public.enrollments for select
to authenticated
using (
  student_id = (select auth.uid())
  and exists (
    select 1 from public.student_profiles p
    where p.user_id = (select auth.uid()) and p.status = 'active'
  )
);

create policy "Active students can read schedules for their enrolled subjects"
on public.class_schedules for select
to authenticated
using (
  exists (
    select 1
    from public.enrollments e
    join public.student_profiles p on p.user_id = e.student_id
    where e.student_id = (select auth.uid())
      and e.subject_id = class_schedules.subject_id
      and p.status = 'active'
  )
);

create policy "Active students can read announcements for their program"
on public.announcements for select
to authenticated
using (
  published_at is not null
  and published_at <= now()
  and exists (
    select 1
    from public.student_profiles p
    where p.user_id = (select auth.uid())
      and p.status = 'active'
      and (announcements.program_id is null or announcements.program_id = p.program_id)
      and (announcements.year_level is null or announcements.year_level = p.year_level)
  )
);

create policy "Students can read their own support requests"
on public.support_requests for select
to authenticated
using (
  student_id = (select auth.uid())
  and exists (
    select 1 from public.student_profiles p
    where p.user_id = (select auth.uid()) and p.status = 'active'
  )
);

create policy "Active students can submit support requests"
on public.support_requests for insert
to authenticated
with check (
  student_id = (select auth.uid())
  and exists (
    select 1 from public.student_profiles p
    where p.user_id = (select auth.uid()) and p.status = 'active'
  )
);

create policy "Admins can manage attendance records"
on public.attendance_records for all
to authenticated
using ((select public.is_portal_admin()))
with check ((select public.is_portal_admin()));

create policy "Students can read their own attendance records"
on public.attendance_records for select
to authenticated
using (
  student_id = (select auth.uid())
  and exists (
    select 1 from public.student_profiles p
    where p.user_id = (select auth.uid()) and p.status = 'active'
  )
);

create policy "Admins can manage calendar events"
on public.calendar_events for all
to authenticated
using ((select public.is_portal_admin()))
with check ((select public.is_portal_admin()));

create policy "Active students can read relevant calendar events"
on public.calendar_events for select
to authenticated
using (
  exists (
    select 1
    from public.student_profiles p
    where p.user_id = (select auth.uid())
      and p.status = 'active'
      and (calendar_events.program_id is null or calendar_events.program_id = p.program_id)
      and (calendar_events.year_level is null or calendar_events.year_level = p.year_level)
  )
);
