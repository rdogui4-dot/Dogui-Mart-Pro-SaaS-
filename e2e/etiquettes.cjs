// Étiquettes : sélection, codes internes (jamais de remplacement), aperçu, PDF A4 et rouleau, au téléphone.
const path = require("path"), fs = require("fs");
const { start } = require("./harness.cjs");
const OUT = path.join(__dirname, "out"); fs.mkdirSync(OUT, { recursive: true });
const step = async (name, fn) => { try { await fn(); console.log("OK  ", name); } catch (e) { console.log("FAIL", name, "→", e.message.split("\n")[0]); process.exitCode = 1; } };
const need = (ok, what) => { if (!ok) throw new Error(what); };
(async () => {
  const h = await start({ plan: "pro", expect: [] }); const { page, st, call, shop } = h;
  const mk = async (data) => (await call("article.save", { data }, shop)).body.data.id;
  const riz = await mk({ name: "Riz parfumé 5 kg", price: 4500, sku: "RIZ5", barcode: "4006381333931" });
  const huile = await mk({ name: "Huile 1 l", price: 1500 });
  const row = (id) => st.rows("products").find((p) => p.$id === id);
  const pdf = async (name) => { const [d] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: /Créer le PDF/ }).click()]); const to = path.join(OUT, name); await d.saveAs(to); return fs.readFileSync(to, "latin1"); };
  await step("page accessible, sans débordement, rien à imprimer au départ", async () => {
    await page.goto(h.url("etiquettes")); await page.getByLabel("Choisir Huile 1 l").waitFor();
    need(await page.getByRole("button", { name: "Choisissez des articles" }).isDisabled(), "bouton actif sans article");
    need(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), "débordement");
  });
  await step("tout choisir : aperçu et article sans code signalé", async () => {
    await page.getByRole("button", { name: /Tout choisir/ }).click(); await page.getByLabel("Aperçu de l'étiquette Riz parfumé 5 kg").waitFor();
    await page.getByText("1 article(s) choisi(s) sans code-barres").waitFor();
  });
  await step("code interne attribué après confirmation ; le code existant ne change pas", async () => {
    await page.getByRole("button", { name: "Attribuer des codes internes" }).click(); need(!row(huile).barcode, "écrit avant confirmation");
    await page.getByRole("button", { name: "Attribuer", exact: true }).click(); await page.getByText("1 code(s) interne(s) attribué(s).").waitFor();
    need(/^20\d{11}$/.test(row(huile).barcode), "code : " + row(huile).barcode); need(row(riz).barcode === "4006381333931", "code remplacé");
    const again = await call("article.barcode.assign", { productId: riz }, shop); need(again.body.data.barcode === "4006381333931" && !again.body.data.created, "remplacement");
    const other = await call("article.barcode.assign", { productId: "inconnu" }, shop); need(other.status === 404, "statut " + other.status);
  });
  await step("PDF planche A4 puis rouleau", async () => {
    await page.getByLabel("Nombre d'étiquettes pour Riz parfumé 5 kg").fill("25");
    const a4 = await pdf("etiquettes-a4.pdf"); need(a4.startsWith("%PDF"), "pas un PDF"); need((a4.match(/\/Type \/Page\b/g) || []).length === 2, "pages A4");
    await page.getByLabel("Format d'impression").selectOption("r40"); await page.getByRole("button", { name: "Étiquette produit" }).click();
    await page.getByLabel("Nombre d'étiquettes pour Riz parfumé 5 kg").fill("2");
    const roll = await pdf("etiquettes-r40.pdf"); need((roll.match(/\/Type \/Page\b/g) || []).length === 3, "pages rouleau");
  });
  await step("reprise d'un arrivage : quantités reçues", async () => {
    await st.create("stock_moves", "arr1", "t1", { tenantId: "t1", shopId: shop, productId: huile, qty: 12, kind: "purchase", refId: "po1", userId: "u1" });
    await page.goto(h.url("etiquettes")); const sel = page.getByLabel("Reprendre un arrivage (quantités reçues)"); await sel.waitFor(); await sel.selectOption("po1");
    await page.getByRole("button", { name: "Créer le PDF : 12 étiquette(s), 1 page(s)" }).waitFor();
  });
  await step("capture", async () => { await page.getByLabel("Format d'impression").selectOption("r50"); await page.getByRole("button", { name: "Étiquette prix" }).click(); await page.screenshot({ path: path.join(OUT, "etiquettes.png"), fullPage: true }); });
  await h.close();
  console.log(process.exitCode ? "ÉCHEC" : "TOUT PASSE");
})();
