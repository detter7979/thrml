-- One conversation per guest and host instead of one per booking. Safe to re-run.
--
-- messages.booking_id: which booking an automated message is about, so per-booking messages
-- ("booking confirmed", reminders, access details) stay idempotent in a shared thread.
alter table public.messages
  add column if not exists booking_id uuid references public.bookings(id) on delete set null;
create index if not exists messages_booking_id_idx on public.messages (booking_id);

update public.messages m
set booking_id = c.booking_id
from public.conversations c
where c.id = m.conversation_id
  and m.booking_id is null
  and c.booking_id is not null;

-- conversations.booking_id is now just the booking the thread header shows; it changes over time.
alter table public.conversations drop constraint if exists conversations_booking_id_key;
drop index if exists public.conversations_booking_id_key;

-- Merge existing threads for the same guest and host into the most recently active one.
with ranked as (
  select
    id,
    first_value(id) over (
      partition by guest_id, host_id
      order by last_message_at desc nulls last, created_at desc
    ) as keep_id
  from public.conversations
)
update public.messages m
set conversation_id = r.keep_id
from ranked r
where m.conversation_id = r.id
  and r.id <> r.keep_id;

with ranked as (
  select
    id,
    first_value(id) over (
      partition by guest_id, host_id
      order by last_message_at desc nulls last, created_at desc
    ) as keep_id
  from public.conversations
)
update public.content_reports cr
set conversation_id = r.keep_id
from ranked r
where cr.conversation_id = r.id
  and r.id <> r.keep_id;

with ranked as (
  select
    id,
    first_value(id) over (
      partition by guest_id, host_id
      order by last_message_at desc nulls last, created_at desc
    ) as keep_id
  from public.conversations
)
delete from public.conversations c
using ranked r
where c.id = r.id
  and r.id <> r.keep_id;

update public.conversations c
set last_message_at = coalesce((select max(m.created_at) from public.messages m where m.conversation_id = c.id), c.last_message_at);

create unique index if not exists conversations_guest_host_key
  on public.conversations (guest_id, host_id);
