-- Default gifts with images/details (migration 1000). Local synthetic data only.
do $$
declare sid uuid; sid2 uuid; before_gifts text; before_sessions text;
begin
  select md5(coalesce(string_agg(x::text, '' order by x::text), '')) into before_gifts from public.raffle_gifts x;
  select md5(coalesce(string_agg(x::text, '' order by x::text), '')) into before_sessions from public.raffle_sessions x;
  -- 1. name-only defaults behave exactly as before (no images, standard reveals)
  perform public.t_as('55555555-5555-5555-5555-555555555555');
  sid := public.raffle_create_session('DG name only', 15, false, null);
  assert (select count(*) from public.raffle_gifts where session_id = sid and gift_image_url is null and gift_description is null and gift_value is null) = 15;
  assert (select special_reveal from public.raffle_gifts where session_id = sid and gift_number = 1) = 'grand';
  assert (select special_reveal from public.raffle_gifts where session_id = sid and gift_number = 3) = 'top3';

  -- 2. defaults with images/details → copied into new production + rehearsal sessions
  reset role;
  update public.campaign_settings set default_gifts = '[
    {"gift_number":1,"gift_name":"Phone","gift_image_url":"https://example.invalid/1.jpg","gift_description":"Desc 1","gift_value":"100","special_reveal":"grand"},
    {"gift_number":2,"gift_name":"Watch","gift_image_url":"https://example.invalid/2.webp"},
    {"gift_number":3,"gift_name":"Suit"}]'::jsonb;
  perform public.t_as('55555555-5555-5555-5555-555555555555');
  sid := public.raffle_create_session('DG with images', 3, false, null);
  sid2 := public.raffle_create_session('DG rehearsal', 3, true, null);
  assert (select gift_image_url from public.raffle_gifts where session_id = sid and gift_number = 1) = 'https://example.invalid/1.jpg';
  assert (select gift_description from public.raffle_gifts where session_id = sid and gift_number = 1) = 'Desc 1';
  assert (select gift_value from public.raffle_gifts where session_id = sid and gift_number = 1) = '100';
  assert (select gift_image_url from public.raffle_gifts where session_id = sid and gift_number = 2) = 'https://example.invalid/2.webp';
  assert (select gift_image_url is null from public.raffle_gifts where session_id = sid and gift_number = 3);
  assert (select special_reveal from public.raffle_gifts where session_id = sid and gift_number = 2) = 'top3';
  assert (select gift_image_url from public.raffle_gifts where session_id = sid2 and gift_number = 1) = 'https://example.invalid/1.jpg';
  assert (select draw_order from public.raffle_gifts where session_id = sid and gift_number = 1) = 3;

  -- 3. saving names only (old admin UI payload) keeps the stored images
  perform public.raffle_set_default_gifts('[{"gift_number":1,"gift_name":"Phone X"},{"gift_number":2,"gift_name":"Watch"},{"gift_number":3,"gift_name":"Suit"}]');
  assert (select default_gifts->2->>'gift_name' from public.campaign_settings) = 'Phone X';
  assert (select x->>'gift_image_url' from public.campaign_settings, jsonb_array_elements(default_gifts) x where (x->>'gift_number')::int = 1) = 'https://example.invalid/1.jpg';
  assert (select x->>'gift_description' from public.campaign_settings, jsonb_array_elements(default_gifts) x where (x->>'gift_number')::int = 1) = 'Desc 1';
  -- sending a field replaces it; empty clears it
  perform public.raffle_set_default_gifts('[{"gift_number":2,"gift_name":"Watch","gift_image_url":""}]');
  assert (select not (x ? 'gift_image_url') from public.campaign_settings, jsonb_array_elements(default_gifts) x where (x->>'gift_number')::int = 2);
  perform public.t_ok('default gifts: images/details copied to new sessions + rehearsals; name-only saves keep images; name-only defaults unchanged');
end $$;
reset role;
