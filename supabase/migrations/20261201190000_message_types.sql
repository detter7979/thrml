-- The message_type check only allowed six values, so every other automated message the app writes
-- (request sent, host confirmed/declined, request expired, host reminders, scheduled pre-arrival,
-- check-in, access instructions and check-out messages) failed to insert.
alter table public.messages drop constraint if exists messages_message_type_check;
alter table public.messages add constraint messages_message_type_check check (
  message_type = any (array[
    'text',
    'automated_booking_confirmed',
    'automated_booking_request_sent',
    'automated_booking_host_confirmed',
    'automated_booking_host_declined',
    'automated_booking_request_expired',
    'automated_booking_host_confirmation_reminder_24h',
    'automated_booking_host_confirmation_reminder_12h',
    'automated_booking_host_confirmation_reminder_2h',
    'automated_pre_arrival',
    'automated_check_in',
    'automated_access_instructions',
    'automated_check_out',
    -- older values kept for existing rows
    'automated_checkin',
    'automated_checkout',
    'automated_access_code',
    'automated_reminder'
  ])
);
