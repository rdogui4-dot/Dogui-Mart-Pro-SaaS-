// Étiquettes de promotion : ancien prix, prix promo, date de fin ; refusées quand l'offre a une condition.
const path = require("path"), fs = require("fs");
const { start } = require("./harness.cjs");
const OUT = path.join(__dirname, "out"); fs.mkdirSync(OUT, { recursive: true });
const step = async (name, fn) => { try { await fn(); console.log("OK  ", name); } catch (e) { console.log("FAIL", name, "→", e.message.split("\n")[0]); process.exitCode = 1; } };
const need = (ok, what) => { if (!ok) throw new Error(what); };
const iso = (d) => new Date(Date.now() + d * 864e5).toISOString();
(async () => {
  const h = await start({ plan: "pro", expect: [] }); const { page, call, shop } = h;
  const id = (await call("article.save", { data: { name: "Bière Jade", price: 990, cost: 500, barcode: "JADE1" }, initialQty: 10 }, shop)).body.data.id;
  const promo = async (name, data) => { const r = await call("promotion.save", { data: { name, kind: "percent", scope: "items", value: 35, startAt: iso(-1), endAt: iso(5), ...data }, productIds: data.family === "cart" ? [] : [id] }, shop); need(r.body.ok, JSON.stringify(r.body)); const e = await call("promotion.status", { id: r.body.data.id, to: "enabled" }, shop); need(e.body.ok, JSON.stringify(e.body)); };
  await promo("Fête bière", {}); await promo("Gros panier", { minCart: 5000 }); await promo("Remise caisse", { family: "cart", value: 10, minCart: 10000 });
  const noOverflow = async () => need(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), "débordement");
  const open = async (name) => { await page.goto(h.url("promotions")); await page.getByRole("button", { name: new RegExp(name) }).first().click(); await page.getByRole("button", { name: "Imprimer les étiquettes" }).click(); };
  await step("aperçu au prix de la caisse, puis PDF", async () => {
    await open("Fête bière"); const dialog = page.getByRole("dialog", { name: "Étiquettes de promotion" });
    const svg = (await dialog.getByRole("img").textContent()).replace(/\s/g, " "); need(svg.includes("990 FCFA") && svg.includes("643 FCFA") && svg.includes("-35 %") && svg.includes("Jusqu'au"), svg);
    await noOverflow(); await page.waitForTimeout(700); await page.screenshot({ path: path.join(OUT, "promo-etiquette.png") });
    const [file] = await Promise.all([page.waitForEvent("download"), dialog.getByRole("button", { name: "Créer le PDF : 1 étiquette(s)" }).click()]); await file.saveAs(path.join(OUT, file.suggestedFilename()));
    need(fs.statSync(path.join(OUT, "etiquettes-promo-a4.pdf")).size > 500, "pdf vide");
    const r = await call("checkout", { clientId: "vente-e2e-promo", soldAt: new Date().toISOString(), lines: [{ productId: id, qty: 1 }], payments: [{ method: "cash", amount: 643 }] }, shop); need(r.body.ok, JSON.stringify(r.body));
  });
  await step("grande affichette : titre automatique et PDF", async () => {
    await open("Fête bière"); const dialog = page.getByRole("dialog", { name: "Étiquettes de promotion" }); await dialog.getByRole("button", { name: "Grande affichette" }).click();
    const canvas = dialog.getByRole("img", { name: /^Affichette FLASH -35/ }); await canvas.waitFor(); await page.waitForTimeout(900); await noOverflow();
    fs.writeFileSync(path.join(OUT, "affichette.png"), Buffer.from((await canvas.evaluate((c) => c.toDataURL("image/png"))).split(",")[1], "base64"));
    const [file] = await Promise.all([page.waitForEvent("download"), dialog.getByRole("button", { name: "Créer le PDF : 1 affichette(s)" }).click()]); await file.saveAs(path.join(OUT, file.suggestedFilename()));
    need(fs.statSync(path.join(OUT, "affichettes-a6.pdf")).size > 20_000, "pdf vide");
  });
  await step("remise sur le panier : SUPER DEAL", async () => {
    await open("Remise caisse"); const canvas = page.getByRole("img", { name: /^Affichette SUPER DEAL -10 % : remise sur le panier/ }); await canvas.waitFor(); await page.waitForTimeout(900); await noOverflow();
    fs.writeFileSync(path.join(OUT, "affichette-panier.png"), Buffer.from((await canvas.evaluate((c) => c.toDataURL("image/png"))).split(",")[1], "base64"));
  });
  await step("offre avec condition : pas d'étiquette de prix", async () => {
    await open("Gros panier"); await page.getByText("un montant minimal de panier est exigé", { exact: false }).waitFor(); await noOverflow();
  });
  await h.close();
  console.log(process.exitCode ? "ÉCHEC" : "TOUT PASSE");
})();
