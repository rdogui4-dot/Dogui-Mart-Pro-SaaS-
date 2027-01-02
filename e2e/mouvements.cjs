// Mouvements de stock regroupés par vente : le numéro apparaît une fois par vente, les articles en dessous.
const path = require("path"), fs = require("fs");
const { start } = require("./harness.cjs");
const OUT = path.join(__dirname, "out"); fs.mkdirSync(OUT, { recursive: true });
const step = async (name, fn) => { try { await fn(); console.log("OK  ", name); } catch (e) { console.log("FAIL", name, "→", e.message.split("\n")[0]); process.exitCode = 1; } };
const need = (ok, what) => { if (!ok) throw new Error(what); };
(async () => {
  const h = await start({ plan: "pro", expect: [] }); const { page, st, call, shop } = h;
  const mk = (name) => call("article.save", { data: { name, price: 1000, cost: 700 }, initialQty: 50 }, shop).then((r) => r.body.data.id);
  const a = await mk("Bière Jade 25cl"), b = await mk("Coca Cola 1,5l");
  const sell = (lines, total) => call("checkout", { clientId: crypto.randomUUID(), lines, payments: [{ method: "cash", amount: total }] }, shop);
  const s1 = (await sell([{ productId: a, qty: 5 }, { productId: b, qty: 1 }], 6000)).body.data;
  const s2 = (await sell([{ productId: b, qty: 2 }], 2000)).body.data;
  need(s1.number !== s2.number, "les deux ventes d'essai ont le même numéro");
  const count = (t, x) => t.split(x).length - 1;
  await step("vue du stock : chaque numéro de vente apparaît une seule fois", async () => {
    await page.goto(h.url("stock")); const box = page.getByRole("region", { name: "Derniers mouvements" }); await box.getByText(s1.number).waitFor();
    const t = await box.innerText(); need(count(t, s1.number) === 1 && count(t, s2.number) === 1, t);
    need(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), "débordement");
    await box.screenshot({ path: path.join(OUT, "mouvements.png") });
  });
  await step("onglet Mouvements : même regroupement, un article ouvre sa fiche", async () => {
    await page.getByRole("region", { name: "Derniers mouvements" }).getByRole("button", { name: "Voir tout" }).click(); await page.getByText(s1.number).waitFor();
    const t = await page.locator("body").innerText(); need(count(t, s1.number) === 1 && count(t, s2.number) === 1, t.slice(0, 900));
    await page.getByRole("button", { name: /Bière Jade 25cl\s*-5/ }).click(); await page.getByRole("dialog").waitFor();
  });
  console.log(process.exitCode ? "ÉCHEC" : "TOUT PASSE"); await h.close();
})();
