// Runs a real Edge Function on a chosen local port (LOCAL TESTS ONLY).
// FN selects the function directory (default: registration).
const port = Number(Deno.env.get('PORT') ?? '8000');
const fn = Deno.env.get('FN') ?? 'registration';
const orig = Deno.serve.bind(Deno);
// deno-lint-ignore no-explicit-any
(Deno as any).serve = (handler: any) => orig({ port, onListen: () => console.log(`edge function ${fn} on :${port}`) }, handler);
await import(`../../supabase/functions/${fn}/index.ts`);
