-- Allow repeated rejected applications while retaining the application history.
alter table public.rider_applications drop constraint if exists rider_applications_user_id_status_key;
