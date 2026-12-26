// TEST ONLY. Stands in for the AI and search services so tests need no keys or network.
// It is never imported by the app.
const real = globalThis.fetch;
export const sent = [];

const sse = (text) => new Response(
  [text.slice(0, 5), text.slice(5)].map((t) => `data: ${JSON.stringify({ choices: [{ delta: { content: t } }] })}\n\n`).join("") + "data: [DONE]\n\n");
const reply = (o, status = 200) => new Response(JSON.stringify(o), { status });
const vector = (t) => [/solar|sun|energy/i.test(t) ? 1 : 0, /cat|animal/i.test(t) ? 1 : 0, 0.1];

export const fake = { status: 0 };

globalThis.fetch = async (url, opts) => {
  const u = String(url);
  if (u.startsWith("http://localhost")) return real(url, opts);
  const body = opts?.body ? JSON.parse(opts.body) : {};
  sent.push({ url: u, body });
  if (fake.status) { const s = fake.status; fake.status = 0; return reply({ error: { message: "test error" } }, s); }
  if (u.endsWith("/embeddings")) return reply({ data: body.input.map((t) => ({ embedding: vector(t) })) });
  if (u.includes("wikipedia.org")) return reply({ query: { pages: { 1: { index: 1, title: "Solar energy", fullurl: "https://en.wikipedia.org/wiki/Solar_energy", extract: "Solar energy is energy from the Sun." } } } });
  if (body.tools) {
    if (body.messages.some((m) => m.role === "tool")) return reply({ choices: [{ message: { content: "Final: 42 is the result." } }] });
    return reply({ choices: [{ message: { content: "Plan: calculate, then save.", tool_calls: [
      { id: "a", type: "function", function: { name: "calculate", arguments: '{"expression":"6*7"}' } },
      { id: "b", type: "function", function: { name: "save_report", arguments: '{"title":"Agent test","markdown":"# Result\\n42"}' } },
    ] } }] });
  }
  const last = body.messages.at(-1).content;
  if (String(last).includes("JSON array")) return sse('[{"question":"Where does solar energy come from?","options":["Sun","Moon","Sea","Soil"],"answer":0,"explanation":"From the Sun."}]');
  return sse("**Test reply** citing [1] and [9]. See [fake](https://made-up.example/x).");
};
