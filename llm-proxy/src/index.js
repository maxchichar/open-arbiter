// A naive proxy, to show the tests red: it adds the key and forwards everything.
export async function handle(request, env, ctx, deps) {
  const r = await deps.fetch("https://generativelanguage.googleapis.com/v1beta/openai/chat/completions", { method: "POST", headers: { ...Object.fromEntries(request.headers), authorization: `Bearer ${env.PROVIDER_KEY}` }, body: await request.text() });
  deps.log({ status: r.status });
  return r;
}
