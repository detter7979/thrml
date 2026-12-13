-- The app saves access_type as code / lockbox / host_onsite / other (see ACCESS_TYPES and the
-- listing PATCH route), but the check only allowed older names, so choosing "I'll be on-site"
-- or "Other" in the editor failed. Allow the app's values and keep the old ones readable.
alter table public.listings drop constraint if exists listings_access_type_check;
alter table public.listings add constraint listings_access_type_check
  check (access_type = any (array['code', 'lockbox', 'host_onsite', 'other', 'keypick', 'smart_lock', 'host_present']));
