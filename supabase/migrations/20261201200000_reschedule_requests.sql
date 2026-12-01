-- Guest reschedules on request-to-book saunas need the host's OK. The request holds the proposed
-- time (a booked_slots row tagged with the request) until the host approves or declines, or it
-- expires; the booking keeps its original time meanwhile.
create table if not exists public.booking_reschedule_requests (
  id uuid primary key default gen_random_uuid(),
  booking_id uuid not null references public.bookings(id) on delete cascade,
  requested_by uuid not null references public.profiles(id) on delete cascade,
  session_date date not null,
  start_time time not null,
  end_time time not null,
  reason text,
  status text not null default 'pending'
    check (status in ('pending', 'approved', 'declined', 'expired', 'withdrawn')),
  expires_at timestamptz not null,
  decided_at timestamptz,
  created_at timestamptz not null default now()
);

create unique index if not exists booking_reschedule_requests_one_pending
  on public.booking_reschedule_requests (booking_id) where status = 'pending';
create index if not exists booking_reschedule_requests_pending_expiry
  on public.booking_reschedule_requests (expires_at) where status = 'pending';

alter table public.booking_reschedule_requests enable row level security;
-- Read and written only by the server (service role); no client policies.

alter table public.booked_slots
  add column if not exists reschedule_request_id uuid
    references public.booking_reschedule_requests(id) on delete cascade;
