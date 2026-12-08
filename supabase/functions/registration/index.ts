// Edge Function: registration
// Public endpoint for employee lookup and T-shirt size submission.
// It forwards the caller's real IP to the database so rate limiting and
// PIN lock-outs work per device, validates input, and never returns raw
// database errors. The service-role key stays on the server.
//
// POST { action: 'lookup', role, code, pin? }      role = PSO | DSM (codes are unique per role; RH was removed)
// POST { action: 'submit', role, code, pin?, size }
import { createClient } from 'npm:@supabase/supabase-js@2';
import { clientIp, corsHeaders, json, str } from '../_shared/cors.ts';

const SIZES = new Set(['S', 'M', 'L', 'XL', 'XXL', 'XXXL']);
const ROLES = new Set(['PSO', 'DSM']);

Deno.serve(async (req: Request) => {
  const cors = corsHeaders(req);
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return json({ status: 'method_not_allowed' }, 405, cors);

  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return json({ status: 'bad_request' }, 400, cors);
  }

  const action = str(body.action, 10);
  const role = str(body.role, 8)?.toUpperCase() ?? null;
  const code = str(body.code, 64);
  const pin = str(body.pin, 32);
  const size = str(body.size, 8)?.toUpperCase() ?? null;

  if (!role || !ROLES.has(role)) return json({ status: 'invalid_role' }, 200, cors);
  if (!code) return json({ status: 'invalid_code' }, 200, cors);
  if (action !== 'lookup' && action !== 'submit') return json({ status: 'bad_request' }, 400, cors);
  if (action === 'submit' && !size) return json({ status: 'size_required' }, 200, cors);
  if (action === 'submit' && size && !SIZES.has(size)) return json({ status: 'invalid_size' }, 200, cors);

  const supabase = createClient(
    Deno.env.get('SUPABASE_URL')!,
    Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,
    { auth: { persistSession: false, autoRefreshToken: false } },
  );

  const ip = clientIp(req);
  const { data, error } = action === 'lookup'
    ? await supabase.rpc('lookup_employee', { p_role: role, p_code: code, p_pin: pin, p_client_ip: ip })
    : await supabase.rpc('submit_tshirt_size', { p_role: role, p_code: code, p_size: size, p_pin: pin, p_client_ip: ip });

  if (error) {
    console.error('registration rpc error', error.code, error.message);
    return json({ status: 'server_error' }, 500, cors);
  }
  return json(data, 200, cors);
});
