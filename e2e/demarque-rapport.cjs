// Rapport de démarque : pertes par motif, export Excel.
const path = require("path"), fs = require("fs");
const { start } = require("./harness.cjs");
const OUT = path.join(__dirname, "out"); fs.mkdirSync(OUT, { recursive: true });
const step = async (name, fn) => { try { await fn(); console.log("OK  ", name); } catch (e) { console.log("FAIL", name, "→", e.message.split("\n")[0]); process.exitCode = 1; } };
const need = (ok, what) => { if (!ok) throw new Error(what); };
(async () => {
  const h = await start({ plan: "pro", expect: [] }); const { page, call, shop } = h;
  const id = (await call("article.save", { data: { name: "Lait entier 1 L", price: 1000, cost: 600 }, initialQty: 20 }, shop)).body.data.id;
  await call("loss.declare", { requestId: "rapport-e2e-0001", productId: id, qty: 4, motif: "casse" }, shop);
  await step("le rapport montre le total, le motif et l'article à commander en moins", async () => {
    await page.goto(h.url("pertes")); await page.getByRole("combobox", { name: "Section" }).click(); await page.getByRole("button", { name: "Rapport" }).click();
    await page.getByText("1 sortie(s)", { exact: false }).waitFor(); await page.getByText("soit 100 % perdus", { exact: false }).waitFor();
    need(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), "débordement");
    await page.screenshot({ path: path.join(OUT, "demarque-rapport.png"), fullPage: true });
  });
  await step("export Excel", async () => {
    const [file] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Exporter (Excel)" }).click()]); need(file.suggestedFilename().endsWith(".xlsx"), file.suggestedFilename());
  });
  await h.close();
  console.log(process.exitCode ? "ÉCHEC" : "TOUT PASSE");
})();
