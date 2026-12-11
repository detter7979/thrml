-- Support tickets: evidence attachments and a hold before safety refunds go out.

alter table public.support_requests
  add column if not exists attachments jsonb not null default '[]'::jsonb,
  add column if not exists refund_hold_until timestamptz;

comment on column public.support_requests.attachments is
  'Evidence files: [{path, name, type, size}] in the private support-attachments bucket.';
comment on column public.support_requests.refund_hold_until is
  'Safety refunds wait until this time for a person to review. The disputes cron issues the refund after it passes unless the ticket was resolved or closed first.';

create index if not exists support_requests_refund_hold_idx
  on public.support_requests (refund_hold_until)
  where refund_hold_until is not null and status = 'pending_human';

-- Private bucket: files are only reachable through signed URLs made by the server.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'support-attachments',
  'support-attachments',
  false,
  10485760,
  array['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'application/pdf']
)
on conflict (id) do nothing;
