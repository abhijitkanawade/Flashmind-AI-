# Architecture

Plain HTML, CSS and JavaScript modules plus Vercel serverless functions. No build step and no
packages, which keeps the original app's design and lets it be edited from a phone.
Next.js/TypeScript was not adopted: it would mean rewriting working code and adding a build.

```
Browser                               Vercel functions          Services
index.html, css/, js/       ---->     api/chat      ------->    Groq / Gemini / OpenAI-compatible
  IndexedDB: documents                api/agent     ------->    (same)
  localStorage: chats, memory,        api/embed     ------->    embedding model
                reports, runs         api/research  ------->    Tavily or Wikipedia
                                      api/status
```

- `lib/providers.js` provider registry; add a provider here.
- `lib/context.js` wraps retrieved text as untrusted data.
- `js/rank.js` chunking, BM25, cosine ranking (merged by rank), calculator, quiz parsing.
- Vector search is a direct cosine scan in the browser. FAISS is unnecessary at this size.
- The agent loop runs in the browser, so approvals happen before a tool runs. Limit: 6 steps.
