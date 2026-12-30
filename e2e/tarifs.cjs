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
  const price = () => st.rows("products").find((p) => p.$id === id).price;
  await step("prix à revoir : coût, marge et prix conseillé, sans débordement", async () => {
    await page.goto(h.url("tarifs")); await page.getByText("Coût en hausse").waitFor();
    need((await page.getByLabel("Nouveau prix de Riz parfumé 5 kg").inputValue()) === "5150", "prix conseillé");
    need(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), "débordement");
    await page.screenshot({ path: path.join(OUT, "tarifs.png"), fullPage: true });
  });
  await step("le propriétaire désigne un délégué", async () => {
    await page.getByLabel("Awa (stock)").check(); await page.waitForTimeout(800);
    need(String(st.rows("staff").find((s) => s.$id === "mag").posRights).includes("price"), "droit non enregistré");
  });
  await step("motif obligatoire, puis le prix s'applique et l'alerte disparaît", async () => {
    await page.getByRole("button", { name: "Appliquer" }).click(); await page.getByText("Indiquez le motif.").waitFor(); need(price() === 4500, "appliqué sans motif");
    await page.getByLabel("Motif pour Riz parfumé 5 kg").fill("Hausse fournisseur"); await page.getByRole("button", { name: "Appliquer" }).click();
    await page.getByText("Aucun prix à revoir.", { exact: false }).waitFor(); need(price() === 5150, "prix " + price());
  });
  await step("fiche article : le motif est demandé quand le prix change", async () => {
    await page.goto(h.url("articles")); await page.getByText("Riz parfumé 5 kg").first().click(); await page.waitForTimeout(1500); await page.screenshot({ path: path.join(OUT, "tarifs-fiche.png") }); await page.getByRole("button", { name: "Modifier", exact: true }).last().click();
    await page.getByLabel("Prix de vente (FCFA) *").fill("5300"); const save = page.getByRole("button", { name: "Enregistrer" });
    need(await save.isDisabled(), "enregistrable sans motif"); await page.getByLabel("Motif du changement de prix *").fill("Ajustement"); await save.click();
    await page.getByText("Article modifié.").waitFor(); need(price() === 5300, "prix " + price());
  });
  await h.close();
  console.log(process.exitCode ? "ÉCHEC" : "TOUT PASSE");
})();
