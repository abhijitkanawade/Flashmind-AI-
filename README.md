# FlashMind AI 2.0

A personal AI workspace that runs in the browser on phones, tablets and desktops: streaming chat,
answers from your own documents with sources, memory, research, study tools, voice, an agent with
approvals, and report export.

## Features

| Feature | What it does | Needs |
|---|---|---|
| Chat | Streaming, history, 8 modes, images, model choice, copy, regenerate | AI key |
| Documents (RAG) | PDF/TXT/MD/CSV, passage retrieval, cited answers | AI key. Meaning-based search also needs an embedding provider (Gemini); otherwise keyword search (BM25) |
| Memory | You add or approve each item; review and delete | AI key to use in chat |
| Research | Search, then a report that links only to returned sources | AI key. Tavily key for web search; Wikipedia without it |
| Study | Summary, explanation, notes, MCQs, interactive quiz (English, Marathi, Hindi) | AI key |
| Voice | Speech input, read aloud, hands-free chat | Browser support (Chrome on Android) |
| Agent | Plans and calls tools; asks before searching or saving; keeps history | AI key with tool calling |
| Reports | Generate, save, export Markdown, save as PDF via the print dialog | AI key to generate |

## Set up from an Android phone

1. Get a free AI key: [Groq](https://console.groq.com/keys) and/or [Google AI Studio](https://aistudio.google.com/apikey).
2. Open [vercel.com](https://vercel.com) in Chrome and sign in with GitHub.
3. Add New > Project > import this repository. Framework preset: **Other**. No build command.
4. Under Environment Variables add `GROQ_API_KEY` and/or `GEMINI_API_KEY`, plus `APP_ACCESS_CODE` (a password you choose).
5. Deploy. Open the site, go to Settings, and enter your access code.

After changing variables, redeploy. All variables are listed in [`.env.example`](.env.example).

## Development (optional, for a cloud editor such as GitHub Codespaces)

No packages to install; Node 20 or newer.

```bash
npm test                              # server and logic tests
GROQ_API_KEY=your_key npm run preview # http://localhost:3000
```

Browser tests are in `tests/e2e.py` (needs Python Playwright and `pdfjs-dist@6.2.108`); the header of that file shows how to run them.

## Free-tier limits

Limits are set by each provider and change often, so check your account's limits page. Some recent
third-party reports say Groq's free plan allows about 10 requests a minute and 100 a day per model,
with 8,000 tokens a minute. One agent task uses several requests. Google may use free-tier Gemini
data to improve its products, so do not upload sensitive files.

## Known limitations

- No user accounts or cloud sync. Data lives in one browser; clearing browser data deletes it.
  Each device is separate, but people sharing one browser share its data.
- `APP_ACCESS_CODE` is one shared password, not per-user login. The rate limit is per server instance.
- Scanned (photo-only) PDFs are not read. Only the first 200 pages / 400 passages are indexed.
- The PDF reader loads from the jsDelivr CDN, so adding a PDF needs internet.
- Fencing documents as untrusted data reduces prompt injection but cannot fully prevent it.
- Citations are model-written. Check important claims against the listed sources.
- No custom-trained ML model (scikit-learn/PyTorch): it would need a separate Python server.

See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) and [docs/TESTING.md](docs/TESTING.md).
