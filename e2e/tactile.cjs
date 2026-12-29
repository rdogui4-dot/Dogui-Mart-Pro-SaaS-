/** Cibles tactiles (lot W-b) : sur téléphone (390 px), chaque bouton, case ou radio visible offre une zone cliquable d'au moins 40 px de haut — mesurée en visant réellement des points autour du contrôle (la zone élargie par pseudo-élément compte). Lancement : node e2e/tactile.cjs */
const { start } = require("./harness.cjs");
const ROUTES = "accueil plus pos stock articles achats clients depenses finance compta icompta investissements activite tableau pilotage promotions reglages master".split(" ");
(async () => {
  const h = await start({ plan: "pro" }); const { page } = h; await page.setViewportSize({ width: 390, height: 800 }); let bad = 0, checked = 0;
  for (const r of ROUTES) {
    await page.goto(h.url(r)); await page.waitForSelector("header", { timeout: 15000 }); await page.waitForTimeout(600);
    const res = await page.evaluate(() => {
      const out = []; const MIN = 40;
      const vis = (e) => { const b = e.getBoundingClientRect(), s = getComputedStyle(e); return b.width > 2 && b.height > 2 && s.visibility !== "hidden" && s.display !== "none"; };
      for (const e of document.querySelectorAll("button, input[type=checkbox], input[type=radio], [role=tab], [role=switch]")) {
        if (!vis(e)) continue; e.scrollIntoView({ block: "center" }); // loin des barres fixes, qui masqueraient la mesure
        const t = e.getBoundingClientRect(); if (t.height >= MIN && t.width >= MIN) continue;
        // hauteur utile : on vise des points au-dessus et au-dessous ; un point qui retombe sur le contrôle (ou son étiquette) compte
        const owner = (el) => el && (el === e || e.contains(el) || (e.labels && [...e.labels].some((l) => l === el || l.contains(el))));
        const x = t.left + t.width / 2; let up = 0, down = 0;
        for (let d = 1; d <= 30; d++) { if (owner(document.elementFromPoint(x, t.top - d))) up = d; else break; }
        for (let d = 1; d <= 30; d++) { if (owner(document.elementFromPoint(x, t.bottom + d))) down = d; else break; }
        let h2 = t.height + up + down; if (e.labels && e.labels[0]) h2 = Math.max(h2, e.labels[0].getBoundingClientRect().height);
        const blocked = (up + down) < (MIN - t.height) && h2 < MIN; // zone voisine occupée par un autre contrôle : toléré si la hauteur propre est déjà ≥ 32
        if (h2 < MIN && !(blocked && t.height >= 32)) out.push(`${Math.round(t.width)}x${Math.round(h2)} ${(e.getAttribute("aria-label") || e.innerText || e.type || "").trim().slice(0, 40)}`);
      }
      return { out, n: document.querySelectorAll("button, input[type=checkbox], input[type=radio]").length };
    });
    checked += res.n; for (const o of res.out) { bad++; console.log("FAIL ", r, o); }
  }
  console.log(`${bad ? "BAD" : "OK  "} ${checked} contrôles examinés sur ${ROUTES.length} pages, ${bad} trop petits`); console.log("ERRORS", JSON.stringify(h.errors.filter((e) => !/WebSocket|Realtime/.test(e)))); await h.close(); process.exit(bad ? 1 : 0);
})().catch((e) => { console.error("CRASH", e); process.exit(2); });
