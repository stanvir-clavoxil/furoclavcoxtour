-- Furoclav Celebration 2026 — seed
-- Intentionally contains NO employee data. Employees are loaded by an
-- administrator through Admin → Employee Master → Upload Excel.
-- This only guarantees the single campaign_settings row exists.
insert into public.campaign_settings (singleton) values (true)
on conflict (singleton) do nothing;
