-- Fraud protections:
-- 1. Host payouts are sent after the session (separate charges and transfers), not at checkout.
-- 2. Bans carry a reason and who set them, so they can be reviewed and appealed.

alter table public.bookings
  add column if not exists payout_status text not null default 'pending',
  add column if not exists payout_eligible_at timestamptz,
  add column if not exists payout_amount numeric,
  add column if not exists payout_paid_at timestamptz,
  add column if not exists payout_hold_reason text,
  add column if not exists payout_error text,
  add column if not exists payout_reversed_amount numeric not null default 0;

alter table public.bookings drop constraint if exists bookings_payout_status_check;
alter table public.bookings add constraint bookings_payout_status_check
  check (payout_status = any (array[
    'pending',          -- waiting for the session to end + hold period
    'held',             -- an open support ticket, incident or admin hold is blocking it
    'paid',             -- transfer created
    'not_applicable',   -- nothing owed (full refund, host cancelled, self booking, mock host)
    'legacy_destination', -- paid at checkout under the old destination-charge flow
    'failed'            -- transfer attempt failed; retried on the next run
  ]));

-- Bookings made before this change were paid to the host at checkout.
update public.bookings
set payout_status = 'legacy_destination'
where stripe_payment_intent_id is not null
  and payout_status = 'pending';

create index if not exists bookings_payout_due_idx
  on public.bookings (payout_eligible_at)
  where payout_status in ('pending', 'held', 'failed');

alter table public.profiles
  add column if not exists ban_reason text,
  add column if not exists banned_by uuid references auth.users (id) on delete set null,
  add column if not exists unbanned_at timestamptz;

-- Banned users can't create bookings, messages or listings even through the client SDK.
create or replace function public.is_user_banned(uid uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce((select is_banned from public.profiles where id = uid), false)
$$;

revoke all on function public.is_user_banned(uuid) from public;
grant execute on function public.is_user_banned(uuid) to authenticated, service_role;

create or replace function public.block_banned_writes()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  actor uuid := auth.uid();
begin
  -- Service-role writes (server routes, crons) have no auth.uid() and are checked in code.
  if actor is not null and public.is_user_banned(actor) then
    raise exception 'account_restricted' using errcode = 'P0001';
  end if;
  return new;
end;
$$;

drop trigger if exists block_banned_messages on public.messages;
create trigger block_banned_messages
  before insert on public.messages
  for each row execute function public.block_banned_writes();

drop trigger if exists block_banned_listings on public.listings;
create trigger block_banned_listings
  before insert on public.listings
  for each row execute function public.block_banned_writes();

drop trigger if exists block_banned_bookings on public.bookings;
create trigger block_banned_bookings
  before insert on public.bookings
  for each row execute function public.block_banned_writes();

drop trigger if exists block_banned_reviews on public.reviews;
create trigger block_banned_reviews
  before insert on public.reviews
  for each row execute function public.block_banned_writes();

drop trigger if exists block_banned_guest_reviews on public.guest_reviews;
create trigger block_banned_guest_reviews
  before insert on public.guest_reviews
  for each row execute function public.block_banned_writes();

-- 3. A listing can only be live once its host has verified their ID (Stripe Identity).
-- Hosts can't switch a listing on until then; admin approval checks it in code.
create or replace function public.is_user_id_verified(uid uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce((select id_verified from public.profiles where id = uid), false)
$$;

revoke all on function public.is_user_id_verified(uuid) from public;
grant execute on function public.is_user_id_verified(uuid) to authenticated, service_role;

-- Security invoker so current_user is the caller (a definer function would always look privileged).
create or replace function public.enforce_listing_host_verified()
returns trigger
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_privileged boolean := current_user in ('service_role', 'postgres', 'supabase_admin');
begin
  if not v_privileged
     and coalesce(new.is_active, false)
     and (tg_op = 'INSERT' or not coalesce(old.is_active, false))
     and not public.is_user_id_verified(new.host_id) then
    new.is_active := false;
  end if;
  return new;
end;
$$;

drop trigger if exists trg_enforce_listing_host_verified on public.listings;
create trigger trg_enforce_listing_host_verified
  before insert or update on public.listings
  for each row execute function public.enforce_listing_host_verified();
