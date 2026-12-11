-- generate_ticket_number() runs with search_path '' (security hardening), so the
-- unqualified sequence name failed: relation "support_ticket_seq" does not exist.
-- Every support form submission errored. Schema-qualify the sequence.
CREATE OR REPLACE FUNCTION public.generate_ticket_number()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
BEGIN
  NEW.ticket_number := 'TRM-' ||
    EXTRACT(YEAR FROM now())::text || '-' ||
    LPAD(nextval('public.support_ticket_seq')::text, 5, '0');
  RETURN NEW;
END;
$function$;
