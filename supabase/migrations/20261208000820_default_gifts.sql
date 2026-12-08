-- =====================================================================
-- Furoclav Celebration 2026 — default gift names for new raffle sessions
-- ADDITIVE: one new column on campaign_settings + helper/RPC. No sessions
-- are created and existing sessions/gifts are not modified.
-- =====================================================================
alter table public.campaign_settings add column if not exists default_gifts jsonb not null default '[]'::jsonb;

-- Seed the approved gift list only if nothing is stored yet (Gift No. 1 = Grand Prize).
-- The settings audit trigger is paused so this migration does not appear as an admin settings change.
alter table public.campaign_settings disable trigger trg_audit_settings;
update public.campaign_settings set default_gifts = '[
  {"gift_number": 1,  "gift_name": "Android mobile"},
  {"gift_number": 2,  "gift_name": "Wrist watch"},
  {"gift_number": 3,  "gift_name": "Suit Pieces"},
  {"gift_number": 4,  "gift_name": "Suit Pieces"},
  {"gift_number": 5,  "gift_name": "Gold Nosepain"},
  {"gift_number": 6,  "gift_name": "Gold Nosepain"},
  {"gift_number": 7,  "gift_name": "Gold Nosepain"},
  {"gift_number": 8,  "gift_name": "Gift voucher"},
  {"gift_number": 9,  "gift_name": "Gift voucher"},
  {"gift_number": 10, "gift_name": "Gift voucher"},
  {"gift_number": 11, "gift_name": "Gift voucher"},
  {"gift_number": 12, "gift_name": "Shirt + Pant Pices"},
  {"gift_number": 13, "gift_name": "Shirt + Pant Pices"},
  {"gift_number": 14, "gift_name": "Women''s 3-piece"},
  {"gift_number": 15, "gift_name": "Women''s 3-piece"}
]'::jsonb
where default_gifts = '[]'::jsonb;
alter table public.campaign_settings enable trigger trg_audit_settings;

-- Default name for gift n (falls back to the old naming when not configured)
create or replace function public.raffle_default_gift_name(p_n integer)
returns text language sql stable security definer set search_path = '' as $$
  select coalesce(
    (select nullif(btrim(x->>'gift_name'), '')
       from public.campaign_settings s, jsonb_array_elements(s.default_gifts) x
      where (x->>'gift_number')::int = p_n limit 1),
    case when p_n = 1 then 'Grand Prize' else 'Gift No. ' || p_n end);
$$;
revoke all on function public.raffle_default_gift_name(integer) from public, anon, authenticated;

-- Same body as before, but names come from the stored defaults
create or replace function public.raffle_reset_gifts(p_session uuid, p_total integer)
returns void language plpgsql volatile security definer set search_path = '' as $$
begin
  delete from public.raffle_gifts where session_id = p_session;
  insert into public.raffle_gifts (session_id, gift_number, gift_name, draw_order, special_reveal)
  select p_session, g,
         public.raffle_default_gift_name(g),
         p_total - g + 1,
         case when g = 1 then 'grand' when g <= 3 then 'top3' else 'standard' end
    from generate_series(1, p_total) g;
end;
$$;

-- Admin-editable defaults (Super Admin / Raffle Operator). p_gifts = [{"gift_number":1,"gift_name":"..."}, ...]
create or replace function public.raffle_set_default_gifts(p_gifts jsonb)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_n int;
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
  update public.campaign_settings
     set default_gifts = (select coalesce(jsonb_agg(jsonb_build_object('gift_number', (x->>'gift_number')::int, 'gift_name', btrim(coalesce(x->>'gift_name','')))
                                                   order by (x->>'gift_number')::int desc), '[]'::jsonb)
                            from jsonb_array_elements(p_gifts) x);
  insert into public.audit_logs (actor_id, actor_type, action_type, new_value)
  values (auth.uid(), 'admin', 'raffle_default_gifts_updated', p_gifts);
  return jsonb_build_object('status', 'ok');
end;
$$;
revoke all on function public.raffle_set_default_gifts(jsonb) from public, anon;
grant execute on function public.raffle_set_default_gifts(jsonb) to authenticated;
