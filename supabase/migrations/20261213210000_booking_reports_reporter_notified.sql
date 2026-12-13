-- When the reporting host was told the outcome of their report (sent once, on the first decision).
alter table public.booking_reports add column if not exists reporter_notified_at timestamptz;
