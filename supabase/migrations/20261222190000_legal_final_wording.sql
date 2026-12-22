-- Final pre-launch wording fixes, applied in place to Terms v1.4 and Host Agreement host-v2.1 (test mode, no live hosts).
-- Host 11.3 (thrml issues tax forms via Stripe), 12.2 (damage reports within 7 days, matching the product),
-- Terms: THRML LLC legal name, safety refund timing, access code delivery, small claims carve-out.
do $m$
declare h text; t text; nh text; nt text;
begin
  select body into h from legal_documents where doc_type='host_terms' and version='host-v2.1-2026-12';
  select body into t from legal_documents where doc_type='terms_of_service' and version='v1.4';
  nh := replace(replace(h, E'11.3 Our payments partner may issue tax forms (such as a 1099-K) and may ask you for tax information to do so.', E'11.3 thrml, through our payments partner, may issue tax forms (such as a 1099-K) and may ask you for tax information to do so.'), E'report it through thrml within 48 hours of the session with photos and a description.', E'report it through thrml within 7 days of the session with photos and a description.');
  nt := replace(replace(replace(replace(replace(replace(t, E'thrml LLC ("we," "us," or "our")', E'THRML LLC ("thrml," "we," "us," or "our")'), E'which may include an immediate refund pending review.', E'which may include a full refund issued after a short safety review, usually within one to two days.'), E'Where a listing uses access codes for entry, thrml provides an automatically generated access code to the Guest upon booking confirmation. Guests must:', E'Where a listing uses an access code or keyless entry, thrml sends the Guest the code or entry instructions the Host provides for the booking, before the session. Guests must:'), E'nothing on the platform — including listing descriptions, Host communications, or any content provided by thrml — constitutes', E'nothing on the platform, including listing descriptions, Host communications, or any content provided by thrml, constitutes'), E'conducted in Washington. You waive any right to a jury trial or class action proceeding.', E'conducted in Washington. Either party may instead bring an individual claim in small claims court if it qualifies. You waive any right to a jury trial or class action proceeding.'), 'thrml LLC', 'THRML LLC');
  if strpos(nh,'thrml, through our payments partner')=0 or strpos(nh,'within 7 days of the session')=0
     or strpos(nt,'THRML LLC ("thrml,"')=0 or strpos(nt,'short safety review')=0 or strpos(nt,'entry instructions the Host provides')=0
     or strpos(nt,'small claims court')=0 or strpos(nt,'platform, including listing')=0 then
    raise exception 'Not all changes applied';
  end if;
  update legal_documents set body=nh where doc_type='host_terms' and version='host-v2.1-2026-12';
  update legal_documents set body=nt where doc_type='terms_of_service' and version='v1.4';
end
$m$;
