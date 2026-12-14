-- =====================================================================
-- Furoclav Celebration 2026 — default gifts carry image and details
-- ADDITIVE / BACKWARD COMPATIBLE: replaces two helper functions so that
--   * new sessions (and rehearsals, and a gift-count change) created from
--     the stored defaults also get gift_image_url, gift_description,
--     gift_value and special_reveal when the default entry has them;
--   * saving default gift names keeps the stored image/details of each
--     gift number unless the caller sends those fields itself.
-- Defaults that only contain gift_number + gift_name behave exactly as before.
-- No raffle session, gift, participant or winner rows are touched.
-- =====================================================================

-- Look up one stored default entry by gift number
create or replace function public.raffle_default_gift(p_n integer)
returns jsonb language sql stable security definer set search_path = '' as $$
  select x
    from public.campaign_settings s, jsonb_array_elements(s.default_gifts) x
   where (x->>'gift_number')::int = p_n limit 1;
$$;
revoke all on function public.raffle_default_gift(integer) from public, anon, authenticated;

-- Same as before, plus image / description / value / special reveal from the defaults when present
create or replace function public.raffle_reset_gifts(p_session uuid, p_total integer)
returns void language plpgsql volatile security definer set search_path = '' as $$
begin
  delete from public.raffle_gifts where session_id = p_session;
  insert into public.raffle_gifts (session_id, gift_number, gift_name, gift_description, gift_image_url, gift_value, draw_order, special_reveal)
  select p_session, g,
         public.raffle_default_gift_name(g),
         nullif(btrim(coalesce(d.x->>'gift_description', '')), ''),
         nullif(btrim(coalesce(d.x->>'gift_image_url', '')), ''),
         nullif(btrim(coalesce(d.x->>'gift_value', '')), ''),
         p_total - g + 1,
         case when d.x->>'special_reveal' in ('grand', 'top3', 'standard') then d.x->>'special_reveal'
              when g = 1 then 'grand' when g <= 3 then 'top3' else 'standard' end
    from generate_series(1, p_total) g
    left join lateral (select public.raffle_default_gift(g) as x) d on true;
end;
$$;

-- Admin-editable defaults. Fields not sent for a gift number keep their stored value.
create or replace function public.raffle_set_default_gifts(p_gifts jsonb)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_n int; v_old jsonb;
begin
  perform public.raffle_require('operator');
  if jsonb_typeof(p_gifts) <> 'array' then raise exception 'invalid_gifts' using errcode = '22023'; end if;
  select count(*) into v_n from jsonb_array_elements(p_gifts) x
   where jsonb_typeof(x) <> 'object' or (x->>'gift_number') !~ '^\d+$' or (x->>'gift_number')::int not between 1 and 50
      or length(coalesce(x->>'gift_name','')) > 120;
  if v_n > 0 then raise exception 'invalid_gifts' using errcode = '22023'; end if;
  if (select count(*) <> count(distinct (x->>'gift_number')::int) from jsonb_array_elements(p_gifts) x) then
    raise exception 'duplicate_gift_number' using errcode = '22023';
  end if;
  select default_gifts into v_old from public.campaign_settings limit 1;
  update public.campaign_settings
     set default_gifts = (select coalesce(jsonb_agg(
              jsonb_build_object('gift_number', (x->>'gift_number')::int, 'gift_name', btrim(coalesce(x->>'gift_name','')))
              || coalesce((select jsonb_object_agg(k, case when x ? k then x->k else o.old->k end)
                             from unnest(array['gift_image_url','gift_description','gift_value','special_reveal']) k
                            where (case when x ? k then x->k else o.old->k end) is not null
                              and (case when x ? k then x->k else o.old->k end) <> 'null'::jsonb
                              and (case when x ? k then x->>k else o.old->>k end) <> ''), '{}'::jsonb)
              order by (x->>'gift_number')::int desc), '[]'::jsonb)
            from jsonb_array_elements(p_gifts) x
            left join lateral (select e as old from jsonb_array_elements(coalesce(v_old, '[]'::jsonb)) e
                                where (e->>'gift_number')::int = (x->>'gift_number')::int limit 1) o on true);
  insert into public.audit_logs (actor_id, actor_type, action_type, new_value)
  values (auth.uid(), 'admin', 'raffle_default_gifts_updated', p_gifts);
  return jsonb_build_object('status', 'ok');
end;
$$;
revoke all on function public.raffle_set_default_gifts(jsonb) from public, anon;
grant execute on function public.raffle_set_default_gifts(jsonb) to authenticated;
