// Runs the real Edge Function on a chosen local port (LOCAL TESTS ONLY).
const port = Number(Deno.env.get('PORT') ?? '8000');
const orig = Deno.serve.bind(Deno);
// deno-lint-ignore no-explicit-any
(Deno as any).serve = (handler: any) => orig({ port, onListen: () => console.log(`edge function on :${port}`) }, handler);
await import('../../supabase/functions/registration/index.ts');
