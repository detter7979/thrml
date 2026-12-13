-- The editor's "Code type" (static: one code for every booking; dynamic: the host sets a code per
-- booking from My saunas) was never saved because the column didn't exist. Private like the code
-- itself: no SELECT grant for anon/authenticated; read server-side with the admin client.
alter table public.listings
  add column if not exists access_code_type text not null default 'static'
  check (access_code_type in ('static', 'dynamic'));
