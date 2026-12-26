// Runs before the page paints so the chosen theme does not flash.
try { document.documentElement.dataset.theme = localStorage.getItem("flashmind_theme") || (matchMedia("(prefers-color-scheme: light)").matches ? "light" : "dark"); } catch {}
