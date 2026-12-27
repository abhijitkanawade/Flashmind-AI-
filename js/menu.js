// Close the Modes menu on an outside tap or Escape.
const menu = document.getElementById("modeMenu");
document.addEventListener("pointerdown", (e) => { if (!menu.contains(e.target)) menu.open = false; });
document.addEventListener("keydown", (e) => { if (e.key === "Escape") menu.open = false; });
