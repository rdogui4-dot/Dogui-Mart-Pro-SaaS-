// Démarque de péremption : confirmer un palier, puis vendre à la caisse au prix réduit.
const path = require("path"), fs = require("fs");
const { start } = require("./harness.cjs");
const OUT = path.join(__dirname, "out"); fs.mkdirSync(OUT, { recursive: true });
const step = async (name, fn) => { try { await fn(); console.log("OK  ", name); } catch (e) { console.log("FAIL", name, "→", e.message.split("\n")[0]); process.exitCode = 1; } };
const need = (ok, what) => { if (!ok) throw new Error(what); };
const day = (d) => new Date(Date.now() + d * 864e5).toISOString().slice(0, 10);
(async () => {
  const h = await start({ plan: "pro", expect: [] }); const { page, st, call, shop } = h;
  const id = (await call("article.save", { data: { name: "Yaourt nature", price: 1000, cost: 400, tracking: "lot", sku: "YAO", barcode: "YAO0" } }, shop)).body.data.id;
  await call("lot.receive", { productId: id, lotNo: "A1", qty: 4, expiresAt: day(5) }, shop);
  const noOverflow = async () => need(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), "débordement");
  await step("péremption : démarque conseillée, appliquée après confirmation", async () => {
    await page.goto(h.url("pertes")); await page.getByRole("combobox", { name: "Section" }).click(); await page.getByRole("button", { name: "Péremption" }).click(); await page.getByText("conseillée : 50 %", { exact: false }).waitFor(); await noOverflow();
    await page.getByRole("button", { name: "Appliquer" }).click(); await page.getByText("Démarque en cours : −50 %").waitFor();
    await page.screenshot({ path: path.join(OUT, "peremption.png"), fullPage: true });
  });
  await step("caisse : prix réduit affiché et encaissé", async () => {
    await page.goto(h.url("pos")); await page.getByText("Yaourt nature").first().click(); await page.getByText("Démarque −500", { exact: false }).waitFor(); await noOverflow();
    await page.screenshot({ path: path.join(OUT, "peremption-caisse.png") });
    const sim = await call("markdown.till", {}, shop); need(sim.body.data.items[0].lots[0].pct === 50, "till");
    const r = await call("checkout", { clientId: "vente-e2e-demarque", soldAt: new Date().toISOString(), lines: [{ productId: id, qty: 1, seenMarkdown: 500 }], payments: [{ method: "cash", amount: 500 }] }, shop);
    need(r.body.ok, JSON.stringify(r.body));
  });
  await step("étiquettes : aperçu et PDF au prix de la caisse", async () => {
    await page.goto(h.url("pertes")); await page.getByRole("combobox", { name: "Section" }).click(); await page.getByRole("button", { name: "Péremption" }).click(); await page.getByRole("button", { name: "Imprimer les étiquettes" }).click();
    const dialog = page.getByRole("dialog", { name: "Étiquettes de démarque" }); const svg = (await dialog.getByRole("img").textContent()).replace(/\s/g, " ");
    need(svg.includes("1 000 FCFA") && svg.includes("500 FCFA") && svg.includes("-50 %") && svg.includes("YAO0"), svg);
    await noOverflow(); await page.waitForTimeout(700); await page.screenshot({ path: path.join(OUT, "demarque-etiquette.png") });
    await dialog.getByLabel("Format d'impression").selectOption("r40"); await page.waitForTimeout(700); await page.screenshot({ path: path.join(OUT, "demarque-etiquette-40.png") });
    const [file] = await Promise.all([page.waitForEvent("download"), dialog.getByRole("button", { name: "Créer le PDF" }).click()]); await file.saveAs(path.join(OUT, file.suggestedFilename()));
    need(fs.statSync(path.join(OUT, "etiquettes-demarque-r40.pdf")).size > 500, "pdf vide");
  });
  await step("retirer la démarque", async () => {
    await page.goto(h.url("pertes")); await page.getByRole("combobox", { name: "Section" }).click(); await page.getByRole("button", { name: "Péremption" }).click(); await page.getByRole("button", { name: "Retirer" }).click(); await page.getByText("démarque retirée", { exact: false }).waitFor();
    need((await call("markdown.till", {}, shop)).body.data.items.length === 0, "till vide");
  });
  await h.close();
  console.log(process.exitCode ? "ÉCHEC" : "TOUT PASSE");
})();
