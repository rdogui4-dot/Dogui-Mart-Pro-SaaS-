// Gestion Tarifaire : prix à revoir après réception, application avec motif, délégué, motif demandé dans la fiche article.
const path = require("path"), fs = require("fs");
const { start } = require("./harness.cjs");
const OUT = path.join(__dirname, "out"); fs.mkdirSync(OUT, { recursive: true });
const step = async (name, fn) => { try { await fn(); console.log("OK  ", name); } catch (e) { console.log("FAIL", name, "→", e.message.split("\n")[0]); process.exitCode = 1; } };
const need = (ok, what) => { if (!ok) throw new Error(what); };
(async () => {
  const h = await start({ plan: "pro", expect: [] }); const { page, st, call, shop } = h;
  const id = (await call("article.save", { data: { name: "Riz parfumé 5 kg", price: 4500, cost: 3500 } }, shop)).body.data.id;
  await st.update("products", id, { cost: 4000 });
  await st.create("article_cost_events", "ev1", "t1", { tenantId: "t1", shopId: shop, productId: id, variantId: "", supplierId: "s1", kind: "receipt", costBefore: 3500, costAfter: 4000, ref: "BC-0007" });
  await st.create("staff", "mag", "t1", { tenantId: "t1", userId: "mag", name: "Awa (stock)", role: "stockkeeper", shopIds: JSON.stringify([shop]), active: true });
  const tab = async (name) => { await page.getByRole("combobox", { name: "Section" }).click(); await page.getByRole("button", { name, exact: true }).click(); };
  const price = () => st.rows("products").find((p) => p.$id === id).price;
  await step("prix à revoir : coût, marge et prix conseillé, sans débordement", async () => {
    await page.goto(h.url("tarifs")); await page.getByText("Coût en hausse").waitFor();
    need((await page.getByLabel("Nouveau prix de Riz parfumé 5 kg").inputValue()) === "5150", "prix conseillé");
    need(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), "débordement");
    await page.screenshot({ path: path.join(OUT, "tarifs.png"), fullPage: true });
  });
  await step("Accueil : l'alerte de prix apparaît dans « À traiter » et ouvre Gestion Tarifaire", async () => {
    await page.goto(h.url("")); const todo = page.getByRole("region", { name: "À traiter" });
    await todo.getByRole("link", { name: /1 prix à revoir/ }).waitFor();
    need(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), "débordement");
    await page.screenshot({ path: path.join(OUT, "accueil-prix.png") });
    await todo.getByRole("link", { name: /1 prix à revoir/ }).click(); await page.getByText("Coût en hausse").waitFor();
  });
  await step("le propriétaire désigne un délégué", async () => {
    await tab("Règles"); await page.getByLabel("Awa (stock)").check(); await page.waitForTimeout(800);
    need(String(st.rows("staff").find((s) => s.$id === "mag").posRights).includes("price"), "droit non enregistré");
  });
  await step("motif obligatoire, puis le prix s'applique et l'alerte disparaît", async () => {
    await tab("Alertes"); await page.getByRole("button", { name: "Appliquer" }).click(); await page.getByText("Indiquez le motif.").waitFor(); need(price() === 4500, "appliqué sans motif");
    await page.getByLabel("Motif pour Riz parfumé 5 kg").fill("Hausse fournisseur"); await page.getByRole("button", { name: "Appliquer" }).click();
    await page.getByText("Aucun prix à revoir.", { exact: false }).waitFor(); need(price() === 5150, "prix " + price());
  });
  await step("fiche article : le motif est demandé quand le prix change", async () => {
    await page.goto(h.url("articles")); await page.getByText("Riz parfumé 5 kg").first().click(); await page.waitForTimeout(1500); await page.screenshot({ path: path.join(OUT, "tarifs-fiche.png") }); await page.getByRole("button", { name: "Modifier", exact: true }).last().click();
    await page.getByLabel("Prix de vente (FCFA) *").fill("5300"); const save = page.getByRole("button", { name: "Enregistrer" });
    need(await save.isDisabled(), "enregistrable sans motif"); await page.getByLabel("Motif du changement de prix *").fill("Ajustement"); await save.click();
    await page.getByText("Article modifié.").waitFor(); need(price() === 5300, "prix " + price());
  });
  await step("tarifs groupés : aperçu puis application avec motif", async () => {
    await page.goto(h.url("tarifs")); await tab("Tarifs");
    await page.getByRole("textbox", { name: "Variation en %" }).fill("10"); await page.getByRole("button", { name: "Voir l'aperçu" }).click(); await page.getByText("→ 5 850 FCFA", { exact: false }).waitFor();
    need(price() === 5300, "écrit à l'aperçu"); await page.getByLabel("Motif de la modification").fill("Nouveau tarif"); await page.getByRole("button", { name: "Appliquer à 1 article" }).click();
    await page.getByText("1 prix modifié.").waitFor(); need(price() === 5850, "prix " + price());
    need(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), "débordement");
  });
  await step("historique : motif affiché et retour à l'ancien prix", async () => {
    await tab("Historique"); await page.getByText("Nouveau tarif").waitFor();
    await page.getByRole("button", { name: "Revenir à 5 300 FCFA" }).click(); await page.getByRole("button", { name: "Confirmer" }).click(); await page.getByText("Prix remis à", { exact: false }).waitFor(); need(price() === 5300, "prix " + price());
    await page.screenshot({ path: path.join(OUT, "tarifs-historique.png"), fullPage: true });
  });
  await step("règles : enregistrées", async () => {
    await tab("Règles"); await page.getByLabel("Seuil d'alerte (%)").fill("5"); await page.getByRole("button", { name: "Enregistrer les règles" }).click();
    await page.getByText("Règles enregistrées.").waitFor(); const r = await call("price.settings.get", {}, shop); need(r.body.data.thresholdPct === 5, "seuil " + r.body.data.thresholdPct);
    await page.screenshot({ path: path.join(OUT, "tarifs-regles.png"), fullPage: true });
  });
  await step("prix programmé : rien ne change avant la confirmation", async () => {
    await page.goto(h.url("tarifs")); await tab("Programmés");
    const opt = page.locator("option", { hasText: "Riz parfumé" }); await opt.first().waitFor({ state: "attached" }); await page.getByRole("combobox", { name: "Article à programmer" }).selectOption(await opt.first().getAttribute("value"));
    await page.getByLabel("Prix prévu (FCFA)").fill("5500"); await page.getByLabel("Date d'effet").fill(new Date().toISOString().slice(0, 10)); await page.getByLabel("Motif du prix programmé").fill("Fêtes");
    await page.getByRole("button", { name: "Programmer" }).click(); await page.getByText("prix programmé le", { exact: false }).waitFor(); need(price() === 5300, "appliqué seul");
    need(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), "débordement");
    await tab("Alertes"); await page.getByRole("button", { name: "Appliquer maintenant" }).click(); await page.getByText("nouveau prix 5", { exact: false }).waitFor(); need(price() === 5500, "prix " + price());
  });
  await step("à surveiller : article vendu sous le coût", async () => {
    await call("article.save", { data: { name: "Savon à perte", price: 100, cost: 150 } }, shop);
    await page.goto(h.url("tarifs")); await page.getByText("Vendu 100 FCFA", { exact: false }).waitFor();
    await page.screenshot({ path: path.join(OUT, "tarifs-surveiller.png"), fullPage: true });
  });
  await step("étiquettes : les prix modifiés sont proposés, puis retirés après le PDF", async () => {
    await page.goto(h.url("etiquettes")); await page.getByText("à réimprimer", { exact: false }).waitFor(); await page.getByRole("button", { name: "Sélectionner ces articles" }).click();
    const dl = page.waitForEvent("download"); await page.getByRole("button", { name: /Créer le PDF/ }).click(); await dl;
    await page.getByText("à réimprimer", { exact: false }).waitFor({ state: "detached" });
  });
  await step("rapport : changements, perte de valeur, écart de facture, export", async () => {
    const soap = st.rows("products").find((p) => p.name === "Savon à perte").$id;
    await st.create("stock_moves", "mv-soap", "t1", { tenantId: "t1", shopId: shop, productId: soap, kind: "purchase", qty: 4 });
    await st.create("purchase_orders", "po1", "t1", { tenantId: "t1", shopId: shop, number: "BC-0009", supplierId: "s1", status: "received", lines: JSON.stringify([{ productId: id, qty: 10, unitCost: 1000 }]) });
    await st.create("invoices", "inv1", "t1", { tenantId: "t1", shopId: shop, number: "FF-1", kind: "supplier", partyId: "s1", poId: "po1", total: 10500, status: "unpaid" });
    await page.goto(h.url("tarifs")); await tab("Rapport"); await page.getByText("BC-0009", { exact: false }).waitFor(); await page.getByText("Savon à perte").first().waitFor();
    need(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), "débordement");
    await page.screenshot({ path: path.join(OUT, "tarifs-rapport.png"), fullPage: true });
    const dl = page.waitForEvent("download"); await page.getByRole("button", { name: "Exporter pour le comptable (Excel)" }).click(); need((await dl).suggestedFilename().endsWith(".xlsx"), "fichier");
  });
  await h.close();
  console.log(process.exitCode ? "ÉCHEC" : "TOUT PASSE");
})();
