// Edge Function: admin-users
// Lets an active SUPER ADMIN invite another administrator by email and set
// their role. Uses the service-role key, which never leaves the server.
//
// POST (Authorization: Bearer <admin session token>)
//   { action: 'invite', email, full_name, role: 'super_admin' | 'campaign_admin' | 'raffle_operator' | 'gift_coordinator' | 'viewer', redirect_to? }
//   { action: 'set_role', user_id, role }
//   { action: 'set_active', user_id, is_active }
import { createClient } from 'npm:@supabase/supabase-js@2';
import { corsHeaders, json, str } from '../_shared/cors.ts';

const ROLES = new Set(['super_admin', 'campaign_admin', 'raffle_operator', 'gift_coordinator', 'viewer']);

Deno.serve(async (req: Request) => {
  const cors = corsHeaders(req);
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return json({ error: 'method_not_allowed' }, 405, cors);

  const url = Deno.env.get('SUPABASE_URL')!;
  const service = createClient(url, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  // 1) Who is calling?
  const token = (req.headers.get('authorization') ?? '').replace(/^Bearer\s+/i, '');
  if (!token) return json({ error: 'unauthorized' }, 401, cors);
  const { data: userData, error: userErr } = await service.auth.getUser(token);
  if (userErr || !userData?.user) return json({ error: 'unauthorized' }, 401, cors);

  // 2) Must be an active super admin (checked on the server, not in the browser)
  const { data: me } = await service.from('admin_profiles')
    .select('role, is_active').eq('user_id', userData.user.id).maybeSingle();
  if (!me || !me.is_active || me.role !== 'super_admin') return json({ error: 'forbidden' }, 403, cors);

  let body: Record<string, unknown>;
  try { body = await req.json(); } catch { return json({ error: 'bad_request' }, 400, cors); }
  const action = str(body.action, 20);

  if (action === 'invite') {
    const email = str(body.email, 200)?.toLowerCase();
    const fullName = str(body.full_name, 120);
    const role = str(body.role, 20) ?? 'viewer';
    if (!email || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email) || !ROLES.has(role)) {
      return json({ error: 'invalid_input' }, 400, cors);
    }
    const redirectTo = str(body.redirect_to, 300) ?? undefined;
    const { data, error } = await service.auth.admin.inviteUserByEmail(email, { redirectTo });
    if (error || !data?.user) {
      console.error('invite failed', error?.message);
      return json({ error: 'invite_failed' }, 400, cors);
    }
    const { error: pErr } = await service.from('admin_profiles').upsert({
      user_id: data.user.id, email, full_name: fullName, role, is_active: true,
    });
    if (pErr) return json({ error: 'profile_failed' }, 500, cors);
    return json({ ok: true, user_id: data.user.id }, 200, cors);
  }

  if (action === 'set_role' || action === 'set_active') {
    const userId = str(body.user_id, 40);
    if (!userId) return json({ error: 'invalid_input' }, 400, cors);
    if (userId === userData.user.id) return json({ error: 'cannot_change_self' }, 400, cors);
    const patch: Record<string, unknown> = {};
    if (action === 'set_role') {
      const role = str(body.role, 20);
      if (!role || !ROLES.has(role)) return json({ error: 'invalid_input' }, 400, cors);
      patch.role = role;
    } else {
      patch.is_active = body.is_active === true;
    }
    const { error } = await service.from('admin_profiles').update(patch).eq('user_id', userId);
    if (error) return json({ error: 'update_failed' }, 500, cors);
    return json({ ok: true }, 200, cors);
  }

  return json({ error: 'bad_request' }, 400, cors);
});
