-- Minimum notice a host needs before a session (heating, tidying, being home). Checkout enforces
-- max(platform floor of 2 hours, this value), in Seattle time.
alter table public.listings
  add column if not exists min_notice_hours integer not null default 4;

alter table public.listings drop constraint if exists listings_min_notice_hours_check;
alter table public.listings
  add constraint listings_min_notice_hours_check check (min_notice_hours in (2, 4, 12, 24, 48));

-- listings uses column-level SELECT grants; new columns aren't readable until granted.
grant select (min_notice_hours) on public.listings to anon, authenticated;
