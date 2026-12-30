// Démarque connue : déclarer une perte au téléphone, valider un signalement, annuler par écriture inverse.
const path = require("path"), fs = require("fs");
const { start } = require("./harness.cjs");
const OUT = path.join(__dirname, "out"); fs.mkdirSync(OUT, { recursive: true });
const step = async (name, fn) => { try { await fn(); console.log("OK  ", name); } catch (e) { console.log("FAIL", name, "→", e.message.split("\n")[0]); process.exitCode = 1; } };
const need = (ok, what) => { if (!ok) throw new Error(what); };
(async () => {
  const h = await start({ plan: "pro", expect: [] }); const { page, st, call, shop } = h;
  const id = (await call("article.save", { data: { name: "Jus de bissap 1 L", price: 1000, cost: 600 }, initialQty: 20 }, shop)).body.data.id;
  const stock = () => st.rows("stock_moves").filter((m) => m.productId === id).reduce((s, m) => s + (m.kind === "loss" ? -Math.abs(m.qty) : m.qty), 0);
  const noOverflow = async () => need(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), "débordement");
  await step("déclarer une casse : le stock sort, avec le motif et la valeur au coût", async () => {
    await page.goto(h.url("pertes")); const opt = page.locator("option", { hasText: "Jus de bissap" }); await opt.first().waitFor({ state: "attached" });
    await page.getByRole("combobox", { name: "Article perdu" }).selectOption(await opt.first().getAttribute("value"));
    await page.getByLabel("Quantité perdue").fill("3"); await page.getByRole("combobox", { name: "Motif" }).selectOption("casse"); await page.getByRole("button", { name: "Enregistrer la perte" }).click();
    await page.getByText("Perte enregistrée :", { exact: false }).waitFor(); await page.getByText("1 800 FCFA au coût", { exact: false }).waitFor(); need(stock() === 17, "stock " + stock()); await noOverflow();
    await page.screenshot({ path: path.join(OUT, "pertes.png"), fullPage: true });
  });
  await step("annuler : motif demandé, stock rétabli, ligne conservée", async () => {
    await page.getByRole("button", { name: "Annuler la perte" }).click(); const ok = page.getByRole("button", { name: "Confirmer" }); need(await ok.isDisabled(), "sans motif");
    await page.getByLabel("Motif de l'annulation").fill("Comptage erroné"); await ok.click(); await page.getByText("stock rétabli", { exact: false }).waitFor(); await page.getByText("Annulée", { exact: true }).waitFor(); need(stock() === 20, "stock " + stock());
  });
  await step("un signalement en attente se valide", async () => {
    await st.create("audit_log", "lrattente", "t1", { tenantId: "t1", shopId: shop, userId: "vendeur", action: "loss.report", detail: JSON.stringify({ productId: id, variantId: "", lotId: "", qty: 2, motif: "perime", note: "rayon frais", name: "Jus de bissap 1 L", by: "Awa" }) });
    await page.reload(); await page.getByRole("button", { name: "Valider" }).click(); await page.getByText("perte validée", { exact: false }).waitFor(); need(stock() === 18, "stock " + stock()); await noOverflow();
  });
  await step("seuil du propriétaire enregistré", async () => {
    await page.getByLabel("Votre accord est demandé", { exact: false }).fill("50000"); await page.getByRole("button", { name: "Enregistrer le seuil" }).click(); await page.getByText("Seuil enregistré.").waitFor();
    need((await call("loss.list", {}, shop)).body.data.threshold === 50000, "seuil");
  });
  await h.close();
  console.log(process.exitCode ? "ÉCHEC" : "TOUT PASSE");
})();
