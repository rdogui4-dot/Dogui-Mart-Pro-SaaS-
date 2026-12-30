/** Lots P / Q-a : la police Dogui Sans (Regular et Bold) est chargée partout, la barre latérale (dépliée / repliée / sombre) est lisible, le module actif est marqué. */
const { start } = require("./harness.cjs");
(async () => {
  const h = await start({ plan: "pro" }); const { page } = h; let bad = 0; const ok = (c, m) => { console.log((c ? "OK   " : "FAIL ") + m); if (!c) bad++; };
  await page.setViewportSize({ width: 1280, height: 800 }); await page.goto(h.url("accueil")); await page.waitForSelector("aside[aria-label=Espaces]", { timeout: 15000 }); await page.waitForTimeout(800);
  const f = await page.evaluate(async () => { await document.fonts.ready; return { loaded: document.fonts.check('16px "Dogui Sans"'), body: getComputedStyle(document.body).fontFamily, faces: [...document.fonts].filter((x) => x.family.includes("Dogui")).map((x) => x.status) }; });
  ok(f.loaded && f.body.startsWith('"Dogui Sans"') && f.faces.includes("loaded"), `police chargée (${f.body.slice(0, 40)} · ${f.faces})`);
  const g = await page.evaluate(async () => { await document.fonts.load('700 16px "Dogui Sans"'); return [...document.fonts].filter((x) => x.family.includes("Dogui")).map((x) => x.weight + ":" + x.status); });
  ok(g.length === 2 && g.every((x) => x.endsWith("loaded")), `Dogui Sans Regular et Bold chargées : ${g}`);
  ok(await page.locator("aside[aria-label=Espaces] [data-active=true]").count() === 1, "un seul module actif marqué dans la barre");
  await page.screenshot({ path: "e2e/out/sidebar-ouverte.png" });
  await page.getByRole("button", { name: "Replier le menu" }).click(); await page.waitForTimeout(500); await page.screenshot({ path: "e2e/out/sidebar-repliee.png" });
  const w = await page.locator("aside[aria-label=Espaces]").evaluate((e) => e.getBoundingClientRect().width); ok(w < 100, `barre repliée (${Math.round(w)} px)`);
  await page.getByRole("button", { name: "Déplier le menu" }).click(); await page.waitForTimeout(500);
  await page.setViewportSize({ width: 390, height: 800 }); await page.waitForTimeout(400); await page.screenshot({ path: "e2e/out/mobile.png" });
  await page.setViewportSize({ width: 1280, height: 800 }); await page.evaluate(() => { localStorage.setItem("dmp-theme", "dark"); }); await page.reload(); await page.waitForSelector("aside[aria-label=Espaces]"); await page.waitForTimeout(700); await page.screenshot({ path: "e2e/out/sidebar-sombre.png" });
  const bg = await page.evaluate(() => getComputedStyle(document.body).backgroundColor); ok(bg === "rgb(15, 23, 20)", `thème sombre dérivé de la charte (${bg})`);
  console.log("ERRORS", JSON.stringify(h.errors ?? [])); console.log("BAD", bad); await h.close?.(); process.exit(bad ? 1 : 0);
})();
