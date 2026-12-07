-- =====================================================================
-- Furoclav Celebration 2026 — 04: Storage bucket for admin-uploaded
-- replacement frames, T-shirt mockup and manufacturer size chart.
-- Public READ (they are campaign artwork), admin-only WRITE.
-- Skipped automatically when the storage schema does not exist.
-- =====================================================================
do $$
begin
  if not exists (select 1 from pg_namespace where nspname = 'storage') then
    raise notice 'storage schema not found — skipping bucket setup';
    return;
  end if;

  insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
  values ('campaign-assets', 'campaign-assets', true, 10485760,
          array['image/webp','image/png','image/jpeg','application/pdf'])
  on conflict (id) do update
    set public = true, file_size_limit = excluded.file_size_limit,
        allowed_mime_types = excluded.allowed_mime_types;

  drop policy if exists "campaign assets admin insert" on storage.objects;
  create policy "campaign assets admin insert" on storage.objects for insert to authenticated
    with check (bucket_id = 'campaign-assets' and public.is_admin_writer());

  -- Admin-only SELECT (needed for upsert/replace and listing). Public files are still
  -- served through the public URL; anonymous users cannot LIST the bucket.
  drop policy if exists "campaign assets admin select" on storage.objects;
  create policy "campaign assets admin select" on storage.objects for select to authenticated
    using (bucket_id = 'campaign-assets' and public.is_admin());

  drop policy if exists "campaign assets admin update" on storage.objects;
  create policy "campaign assets admin update" on storage.objects for update to authenticated
    using (bucket_id = 'campaign-assets' and public.is_admin_writer())
    with check (bucket_id = 'campaign-assets' and public.is_admin_writer());

  drop policy if exists "campaign assets admin delete" on storage.objects;
  create policy "campaign assets admin delete" on storage.objects for delete to authenticated
    using (bucket_id = 'campaign-assets' and public.is_admin_writer());
end;
$$;
