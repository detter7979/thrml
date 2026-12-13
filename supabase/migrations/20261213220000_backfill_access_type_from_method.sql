-- The new-listing form saved access_method but never access_type, which defaulted to 'code'.
-- For listings never set up in the editor (code type, no code, no instructions), use the
-- method the host actually picked.
update public.listings
set access_type = case access_method
    when 'host_greets_in_person' then 'host_onsite'
    when 'lockbox_keypad' then 'lockbox'
    when 'smart_lock' then 'code'
    else 'other'
  end
where access_type = 'code'
  and coalesce(access_code_template, '') = ''
  and coalesce(access_instructions, '') = ''
  and access_method is not null
  and access_method <> 'smart_lock';
