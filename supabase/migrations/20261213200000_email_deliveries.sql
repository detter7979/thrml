-- Every email sendEmail() attempts: sent, failed, or skipped by the recipient's preferences.
-- For checking what went out (QA, support). Separate from email_log, which drives the
-- one-automated-email-per-day rule and must only hold scheduled emails.
-- Admin-only: RLS on with no policies, so only the service role reads or writes.

create table if not exists public.email_deliveries (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  to_email text not null,
  user_id uuid,
  subject text not null,
  status text not null check (status in ('sent', 'failed', 'skipped')),
  error text,
  resend_id text,
  reply_to text
);

create index if not exists email_deliveries_created_idx on public.email_deliveries (created_at desc);
create index if not exists email_deliveries_to_idx on public.email_deliveries (lower(to_email), created_at desc);

alter table public.email_deliveries enable row level security;

comment on table public.email_deliveries is
  'Delivery record for every email sendEmail() attempts. Admin-only. Rows older than 180 days can be deleted.';
