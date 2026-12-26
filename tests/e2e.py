# TEST ONLY browser run. Start first:
#   GROQ_API_KEY=x GEMINI_API_KEY=y node --import ./tests/fake-provider.mjs scripts/dev-server.mjs
import os, sys, pathlib
from playwright.sync_api import sync_playwright

PDFJS = pathlib.Path(os.environ.get("PDFJS_DIR", "node_modules/pdfjs-dist/legacy/build"))
SHOTS = pathlib.Path(os.environ.get("SHOTS", "/tmp/shots")); SHOTS.mkdir(exist_ok=True)
URL = "http://localhost:3000/"
errors, results = [], []

def check(name, fn):
    try:
        fn(); results.append(("PASS", name))
    except Exception as e:
        results.append(("FAIL", name + " :: " + str(e)[:400]))

def make_pdf():
    text = b"BT /F1 12 Tf 72 700 Td (Solar panels convert sunlight into electricity.) Tj ET"
    objs = [b"<</Type/Catalog/Pages 2 0 R>>", b"<</Type/Pages/Kids[3 0 R]/Count 1>>",
            b"<</Type/Page/Parent 2 0 R/MediaBox[0 0 612 792]/Contents 4 0 R/Resources<</Font<</F1 5 0 R>>>>>>",
            b"<</Length %d>>stream\n" % len(text) + text + b"\nendstream",
            b"<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>"]
    out, offs = b"%PDF-1.4\n", []
    for i, o in enumerate(objs, 1):
        offs.append(len(out)); out += b"%d 0 obj" % i + o + b"endobj\n"
    x = len(out)
    out += b"xref\n0 6\n0000000000 65535 f \n" + b"".join(b"%010d 00000 n \n" % o for o in offs)
    return out + b"trailer<</Size 6/Root 1 0 R>>\nstartxref\n%d\n%%%%EOF" % x

with sync_playwright() as p:
    browser = p.chromium.launch()
    for label, size, mobile in [("phone", {"width": 360, "height": 780}, True), ("tablet", {"width": 768, "height": 1024}, True), ("desktop", {"width": 1366, "height": 850}, False)]:
        ctx = browser.new_context(viewport=size, is_mobile=mobile, has_touch=mobile, color_scheme="dark")
        page = ctx.new_page()
        page.on("pageerror", lambda e: errors.append(f"{label}: {e}"))
        page.on("console", lambda m: m.type == "error" and errors.append(f"{label}: {m.text}"))
        page.on("dialog", lambda d: d.accept())
        page.route("https://cdn.jsdelivr.net/**", lambda r: r.fulfill(path=str(PDFJS / r.request.url.split("/")[-1]), content_type="text/javascript", headers={"Access-Control-Allow-Origin": "*"}))
        page.goto(URL); page.wait_for_selector("#statusText:has-text('Ready')")

        def nav(v):
            btn = page.locator(f".nav [data-view='{v}']")
            if not btn.is_visible(): page.click("#moreBtn")
            btn.click()
            page.wait_for_selector(f"#view-{v}:not([hidden])")

        def no_overflow():
            for v in ["chat","docs","study","research","agent","memory","reports","settings"]:
                nav(v)
                over = page.evaluate("document.documentElement.scrollWidth - innerWidth")
                assert over <= 1, f"{v} overflows by {over}px"
                page.screenshot(path=str(SHOTS / f"{label}-{v}.png"))
        check(f"{label}: no sideways scrolling on any screen", no_overflow)

        def chat():
            nav("chat"); page.fill("#prompt", "Hello"); page.click("#send")
            page.wait_for_selector(".bot .actions")
            assert "Test reply" in page.inner_text(".bot .md")
            page.click("#newChatBtn"); page.click("#historyBtn")
            page.click(".history-item"); assert page.locator(".bot").count() == 1
        check(f"{label}: chat, new chat, history", chat)

        def docs():
            nav("docs")
            page.set_input_files("#docInput", files=[{"name": "solar.pdf", "mimeType": "application/pdf", "buffer": make_pdf()},
                {"name": "cats.txt", "mimeType": "text/plain", "buffer": b"Cats are small animals that sleep a lot."}])
            page.wait_for_selector("#docList .item >> nth=1")
            page.fill("#docQuestion", "How do solar panels work?"); page.click("#docAsk button")
            page.wait_for_selector("#docAnswer .sources")
            page.click("#docAnswer summary")
            assert "solar.pdf, page 1" in page.inner_text("#docAnswer .sources")
            page.screenshot(path=str(SHOTS / f"{label}-answer.png"))
        check(f"{label}: PDF and text upload, answer with sources", docs)

        def study():
            nav("study"); page.fill("#studyText", "Solar energy comes from the Sun.")
            page.click("[data-study=summary]"); page.wait_for_selector("#studyOutput .row")
            page.click("[data-study=quiz]"); page.wait_for_selector(".quiz")
            page.click(".quiz button >> nth=0"); assert "1 out of 1" in page.inner_text("#studyOutput")
        check(f"{label}: summary and quiz", study)

        def research():
            nav("research"); page.fill("#researchQuery", "solar energy"); page.click("#researchForm button")
            page.wait_for_selector("#researchOutput .row")
            html = page.inner_html("#researchOutput")
            assert "made-up.example" not in html and "[9]" not in html and "wiki/Solar_energy" in html
            with page.expect_download() as d: page.click("#researchOutput >> text=Download Markdown")
            assert "## Sources" in pathlib.Path(d.value.path()).read_text()
            page.evaluate("window.print = () => window.__printed = true")
            page.click("#researchOutput >> text=Save as PDF"); assert page.evaluate("window.__printed")
            page.click("#researchOutput >> text=Save to Reports")
        check(f"{label}: research, invented links removed, export", research)

        def agent():
            nav("agent"); page.fill("#agentTask", "Compute 6*7 and save it"); page.click("#agentRun")
            page.wait_for_selector("text=Approval needed")
            nav("reports"); assert page.locator("#reportList summary:has-text('Agent test')").count() == 0
            nav("agent"); page.get_by_role("button", name="Approve", exact=True).click(); page.wait_for_selector("#agentLog >> text=Final: 42")
            assert page.locator("#runList details").count() == 1
            nav("reports"); assert page.locator("#reportList summary:has-text('Agent test')").count() == 1
        check(f"{label}: agent waits for approval, keeps history", agent)

        def memory():
            nav("memory"); page.fill("#memoryText", "I like solar science"); page.click("#memoryForm button")
            page.wait_for_selector("#memoryList .item")
            nav("chat"); page.click("#useMemory"); page.click("#useDocs"); page.fill("#prompt", "tell me about solar science"); page.click("#send")
            page.wait_for_selector(".bot:last-child .sources")
            assert "saved memory" in page.inner_html(".bot:last-child .sources")
            page.screenshot(path=str(SHOTS / f"{label}-chat-full.png"))
            nav("memory"); page.click("#memoryList .item button"); assert page.locator("#memoryList .item").count() == 0
        check(f"{label}: memory add, use, delete", memory)

        def theme_reload():
            page.click("#themeBtn"); page.reload(); page.wait_for_selector("#statusText:has-text('Ready')")
            assert page.get_attribute("html", "data-theme") == "light"
            for v in ["chat", "docs", "settings"]:
                nav(v); page.screenshot(path=str(SHOTS / f"{label}-light-{v}.png"))
            nav("docs"); assert page.locator("#docList .item").count() == 2
        check(f"{label}: light theme and data survive reload", theme_reload)

        def a11y():
            bad = page.evaluate("""[...document.querySelectorAll('button,input,select,textarea')].filter(e => !(e.textContent.trim() || e.getAttribute('aria-label') || e.labels?.length || e.closest('label'))).map(e => e.id || e.outerHTML)""")
            assert not bad, bad
        check(f"{label}: every control has a name", a11y)
        ctx.close()
    browser.close()

for r in results: print(*r)
print("console errors:", errors or "none")
sys.exit(1 if errors or any(r[0] == "FAIL" for r in results) else 0)
