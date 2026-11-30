-- The dispute agent moves tickets through pending_agent → pending_human / agent_resolved, and
-- follow-up emails look for escalated. The old check only allowed open/in_progress/resolved/closed,
-- so the agent's first update on a real ticket would have failed.
alter table public.support_requests drop constraint if exists support_requests_status_check;
alter table public.support_requests add constraint support_requests_status_check
  check (status = any (array[
    'open', 'in_progress', 'pending_agent', 'pending_human', 'escalated',
    'agent_resolved', 'resolved', 'closed'
  ]));
