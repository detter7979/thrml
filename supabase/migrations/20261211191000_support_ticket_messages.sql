-- One thread per support ticket: the user's replies (web or email) and thrml's replies.
-- The ticket's first message stays in support_requests.message.

create table if not exists public.support_ticket_messages (
  id uuid primary key default gen_random_uuid(),
  ticket_id uuid not null references public.support_requests(id) on delete cascade,
  author text not null check (author in ('user', 'thrml')),
  channel text not null default 'web' check (channel in ('web', 'email')),
  body text not null check (char_length(body) between 1 and 5000),
  attachments jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists support_ticket_messages_ticket_idx
  on public.support_ticket_messages (ticket_id, created_at);

alter table public.support_ticket_messages enable row level security;

-- Users read the thread on their own tickets. All writes go through the server.
drop policy if exists support_ticket_messages_owner_select on public.support_ticket_messages;
create policy support_ticket_messages_owner_select
  on public.support_ticket_messages
  for select
  to authenticated
  using (
    exists (
      select 1 from public.support_requests r
      where r.id = support_ticket_messages.ticket_id
        and r.user_id = (select auth.uid())
    )
  );
