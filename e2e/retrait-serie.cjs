// Un article suivi par numéro de série : le suivi se retire depuis sa fiche (confirmation), même avec du stock.
const path = require("path"), fs = require("fs");
const { start } = require("./harness.cjs");
const OUT = path.join(__dirname, "out"); fs.mkdirSync(OUT, { recursive: true });
const step = async (name, fn) => { try { await fn(); console.log("OK  ", name); } catch (e) { console.log("FAIL", name, "→", e.message.split("\n")[0]); process.exitCode = 1; } };
const need = (ok, what) => { if (!ok) throw new Error(what); };
(async () => {
  const h = await start({ plan: "pro", expect: [] }); const { page, st, call, shop } = h;
  const id = (await call("article.save", { data: { name: "Coca Cola", price: 500, cost: 300, tracking: "serial" } }, shop)).body.data.id;
  await st.create("stock_moves", "m1", "t1", { tenantId: "t1", shopId: shop, productId: id, kind: "purchase", qty: 24 });
  await step("fiche : « Aucun suivi » demande une confirmation puis s'enregistre", async () => {
    await page.goto(h.url("articles")); await page.getByText("Coca Cola").first().click(); await page.getByRole("button", { name: "Modifier", exact: true }).last().click();
    await page.getByRole("combobox", { name: "Suivi du stock" }).selectOption(""); const save = page.getByRole("button", { name: "Enregistrer" });
    need(await save.isDisabled(), "enregistrable sans confirmation"); await page.getByLabel("Je retire le suivi par numéro de série", { exact: false }).check();
    await page.screenshot({ path: path.join(OUT, "retrait-serie.png") }); await save.click(); await page.getByText("Article modifié.").waitFor();
    need(!st.rows("products").find((p) => p.$id === id).tracking, "suivi encore présent");
  });
  await h.close();
  console.log(process.exitCode ? "ÉCHEC" : "TOUT PASSE");
})();
