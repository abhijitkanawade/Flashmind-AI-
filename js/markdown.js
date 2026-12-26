// Small, safe Markdown renderer. All input is HTML-escaped before any tag is added.
export function esc(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

// allowed: optional Set of URLs that may become links (used to block invented research links).
function inline(t, allowed) {
  const codes = [];
  t = t.replace(/`([^`\n]+)`/g, (m, c) => { codes.push(c); return "\u0001" + (codes.length - 1) + "\u0001"; });
  t = t.replace(/\[([^\]\n]+)\]\((https?:\/\/[^\s)]+)\)/g, (m, label, url) =>
    !allowed || allowed.has(url.replace(/&amp;/g, "&"))
      ? `<a href="${url}" target="_blank" rel="noopener noreferrer">${label}</a>`
      : `${label} (unverified link removed)`);
  t = t.replace(/\*\*([^*\n]+)\*\*/g, "<strong>$1</strong>");
  if (allowed) t = t.replace(/(^|[\s(])(https?:\/\/[^\s<)]+)/g, (m, pre, url) =>
    allowed.has(url.replace(/&amp;/g, "&").replace(/[.,;]$/, "")) ? m : pre + "(unverified link removed)");
  return t.replace(/\u0001(\d+)\u0001/g, (m, i) => `<code>${codes[+i]}</code>`);
}

export function md(src, allowed) {
  const blocks = [];
  let t = String(src).replace(/[\u0000\u0001]/g, "").replace(/```[\w+-]*\n?([\s\S]*?)(```|$)/g, (m, code) => {
    blocks.push("<pre><code>" + esc(code.replace(/\n$/, "")) + "</code></pre>");
    return "\u0000" + (blocks.length - 1) + "\u0000";
  });
  const lines = esc(t).split("\n");
  const out = []; let list = null;
  const close = () => { if (list) { out.push("</" + list + ">"); list = null; } };
  const cells = (l) => l.trim().replace(/^\||\|$/g, "").split("|").map((c) => inline(c.trim(), allowed));
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    let m;
    if ((m = line.match(/^\s*\u0000(\d+)\u0000\s*$/))) { close(); out.push(blocks[+m[1]]); }
    else if (line.trim().startsWith("|") && /^\s*\|?[\s:|-]+\|[\s:|-]*$/.test(lines[i + 1] || "")) {
      close();
      let h = "<div class='table'><table><tr>" + cells(line).map((c) => `<th>${c}</th>`).join("") + "</tr>";
      for (i += 2; i < lines.length && lines[i].trim().startsWith("|"); i++)
        h += "<tr>" + cells(lines[i]).map((c) => `<td>${c}</td>`).join("") + "</tr>";
      i--;
      out.push(h + "</table></div>");
    }
    else if ((m = line.match(/^\s*[-*•]\s+(.*)/))) { if (list !== "ul") { close(); out.push("<ul>"); list = "ul"; } out.push("<li>" + inline(m[1], allowed) + "</li>"); }
    else if ((m = line.match(/^\s*(\d+)[.)]\s+(.*)/))) { if (list !== "ol") { close(); out.push(`<ol start="${m[1]}">`); list = "ol"; } out.push("<li>" + inline(m[2], allowed) + "</li>"); }
    else if ((m = line.match(/^(#{1,4})\s+(.*)/))) { close(); const n = Math.min(m[1].length + 1, 4); out.push(`<h${n}>${inline(m[2], allowed)}</h${n}>`); }
    else if (!line.trim()) close();
    else { close(); out.push("<p>" + inline(line, allowed) + "</p>"); }
  }
  close();
  return out.join("").replace(/\u0000(\d+)\u0000/g, (m, i) => blocks[+i]);
}
