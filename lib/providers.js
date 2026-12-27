// Provider registry. Every provider speaks the OpenAI chat-completions protocol,
// so switching is an environment-variable change, not a code change.
const list = (v, d) => (v || "").split(",").map((s) => s.trim()).filter(Boolean).concat(v ? [] : d);
const env = (k) => (process.env[k] || "").trim();

export function getProviders() {
  const out = [];
  if (env("GROQ_API_KEY")) {
    const text = env("GROQ_TEXT_MODEL") || "openai/gpt-oss-120b";
    out.push({
      id: "groq", name: "Groq", key: env("GROQ_API_KEY"),
      base: "https://api.groq.com/openai/v1",
      models: [...new Set([text, "openai/gpt-oss-20b"])],
      vision: env("GROQ_VISION_MODEL") || "qwen/qwen3.8-27b",
      embed: null,
    });
  }
  if (env("GEMINI_API_KEY")) {
    const models = list(env("GEMINI_MODELS"), ["gemini-3.5-flash-lite", "gemini-3.8-flash", "gemini-4-hydrogen"]);
    out.push({
      id: "gemini", name: "Gemini", key: env("GEMINI_API_KEY"),
      base: "https://generativelanguage.googleapis.com/v1beta/openai",
      models, vision: models[0],
      embed: env("GEMINI_EMBED_MODEL") || "gemini-embedding-001",
    });
  }
  if (env("OPENAI_API_KEY") && env("OPENAI_BASE_URL") && env("OPENAI_MODEL")) {
    out.push({
      id: "custom", name: env("OPENAI_PROVIDER_NAME") || "Custom", key: env("OPENAI_API_KEY"),
      base: env("OPENAI_BASE_URL").replace(/\/+$/, ""),
      models: list(env("OPENAI_MODEL"), []),
      vision: env("OPENAI_VISION_MODEL") || null,
      embed: env("OPENAI_EMBED_MODEL") || null,
    });
  }
  const first = env("AI_PROVIDER") || "gemini";
  return out.sort((a, b) => (b.id === first) - (a.id === first));
}

export const NO_PROVIDER =
  "No AI provider is configured. Add GROQ_API_KEY or GEMINI_API_KEY in your Vercel project settings, then redeploy.";

// Only models the server lists may be requested, so visitors cannot pick expensive ones.
export function pick(providerId, model) {
  const all = getProviders();
  const p = all.find((x) => x.id === providerId) || all[0];
  if (!p) return null;
  return { provider: p, model: p.models.includes(model) ? model : p.models[0] };
}
