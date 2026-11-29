-- Host "report a problem" after a session, and the admin trust & safety review list.
-- Reports never ban anyone. Only reports an admin upholds count as strikes; an admin
-- decides every ban.

create table if not exists public.booking_reports (
  id uuid primary key default gen_random_uuid(),
  booking_id uuid not null references public.bookings (id) on delete cascade,
  listing_id uuid references public.listings (id) on delete set null,
  reporter_id uuid not null references public.profiles (id) on delete cascade,
  reporter_role text not null check (reporter_role in ('host', 'guest')),
  subject_user_id uuid not null references public.profiles (id) on delete cascade,
  kind text not null check (kind in (
    'extra_guests', 'over_capacity', 'overstay', 'damage', 'no_show',
    'rule_violation', 'unsafe_behavior', 'other'
  )),
  details text not null,
  booked_guest_count integer,
  actual_guest_count integer,
  overstay_minutes integer,
  damage_estimate numeric,
  evidence_paths text[] not null default '{}',
  status text not null default 'open' check (status in ('open', 'upheld', 'dismissed')),
  admin_note text,
  resolved_by uuid references auth.users (id) on delete set null,
  resolved_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists booking_reports_subject_idx on public.booking_reports (subject_user_id, created_at desc);
create index if not exists booking_reports_status_idx on public.booking_reports (status, created_at desc);
create unique index if not exists booking_reports_one_per_kind
  on public.booking_reports (booking_id, reporter_id, kind);

alter table public.booking_reports enable row level security;
-- No client policies: reads and writes go through server routes with the service role.

alter table public.profiles
  add column if not exists trust_reviewed_at timestamptz,
  add column if not exists trust_review_note text;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('report-evidence', 'report-evidence', false, 10485760, array['image/jpeg', 'image/png', 'image/webp', 'image/heic'])
on conflict (id) do nothing;
