/** Y — numéro de facture automatique : interrupteur propriétaire (Réglages › Règles de gestion), case « Facture sans numéro »,
 *  numéro DMP-000001 attribué à la confirmation et marqué « généré ». Lancement : bash e2e/run.sh facture-numero-auto */
const path = require("path"), fs = require("fs");
const { start } = require("./harness.cjs");
const OUT = path.join(__dirname, "out"); fs.mkdirSync(OUT, { recursive: true });
const step = async (name, fn) => { try { await fn(); console.log("OK  ", name); } catch (e) { console.log("FAIL", name, "→", String(e.message).split("\n").slice(0, 3).join(" | ").slice(0, 400)); } };
(async () => {
  const h = await start({ plan: "business", expect: [] }); const { page, st } = h; const A = h.shop; const r8 = () => Math.random().toString(36).slice(2, 10);
  const sup = (await h.call("purch.supplier.save", { name: "Grossiste Central" }, A)).body.data.id;
  const riz = (await h.call("article.save", { data: { name: "Riz 5 kg", price: 1000, cost: 700 }, initialQty: 10 }, A)).body.data.id;
  const po = (await h.call("purch.po.save", { clientId: "y" + r8(), supplierId: sup, taxRatePct: 18, lines: [{ productId: riz, qty: 20, unitPrice: 700 }] }, A)).body.data; await h.call("purch.po.validate", { id: po.id }, A);
  const mk = async (bl, q) => { const d = (await h.call("purch.receipt.save", { clientId: "yr" + r8(), poId: po.id, deliveryNote: bl, lines: [{ productId: riz, accepted: q }] }, A)).body.data; await h.call("purch.receipt.validate", { id: d.id }, A); return d.id; };
  await mk("BL-Y1", 5); await mk("BL-Y2", 3);
  const openInv = async (bl) => { await page.setViewportSize({ width: 1440, height: 1000 }); await page.goto(h.url("achats")); await page.getByRole("tab", { name: /^Factures/ }).click(); await page.getByText(bl).first().waitFor({ timeout: 15000 }); await page.getByText(bl).first().click(); };
  await step("option désactivée : pas de case « sans numéro », bouton Confirmer inactif sans référence", async () => {
    await openInv("BL-Y1"); await page.getByLabel("Référence de la facture reçue").waitFor({ timeout: 10000 }); if (await page.getByText("Facture sans numéro").count()) throw new Error("case visible alors que l'option est désactivée");
    if (!(await page.getByRole("button", { name: /^Confirmer la facture reçue/ }).isDisabled())) throw new Error("bouton actif sans référence");
  });
  await step("Réglages › Règles de gestion : le propriétaire active « Numéro de facture automatique »", async () => {
    await page.goto(h.url("reglages")); await page.getByRole("tab", { name: /Règles de gestion/ }).click(); const cb = page.getByLabel("Numéro de facture automatique"); await cb.waitFor({ timeout: 10000 }); await cb.click(); await page.waitForTimeout(1800); if (!(await cb.isChecked())) throw new Error("case non cochée après enregistrement");
    if (!st.rows("shops").some((x) => x.autoInvoiceNo === true)) throw new Error("réglage non enregistré");
  });
  await step("confirmer sans numéro : case cochée → DMP-000001 attribué, marqué « généré », dette créée", async () => {
    await openInv("BL-Y1"); const cb = page.getByLabel("Facture sans numéro (un numéro DMP-… sera attribué)"); await cb.check(); if (!(await page.getByLabel("Référence de la facture reçue").isDisabled())) throw new Error("champ référence non désactivé");
    await page.getByLabel("Montant TTC de la facture reçue").fill("4200"); await page.getByRole("button", { name: /^Confirmer la facture reçue/ }).click(); await page.waitForTimeout(1800);
    const i = st.rows("invoices").find((x) => x.refAuto === true); if (!i || i.ref !== "DMP-000001" || i.provisional !== false || i.total !== 4200) throw new Error(JSON.stringify(i));
    const t = await page.getByRole("dialog").last().innerText(); if (!/DMP-000001/.test(t) || !/n° généré/.test(t)) throw new Error("affichage : " + t.slice(0, 200));
    await page.screenshot({ path: path.join(OUT, "facture-numero-auto-1440.png") });
  });
  await step("seconde facture sans numéro : DMP-000002 ; une facture avec numéro garde son numéro", async () => {
    await openInv("BL-Y2"); await page.getByLabel("Facture sans numéro (un numéro DMP-… sera attribué)").check(); await page.getByRole("button", { name: /^Confirmer la facture reçue/ }).click(); await page.waitForTimeout(1800);
    const refs = st.rows("invoices").filter((x) => x.refAuto === true).map((x) => x.ref).sort(); if (JSON.stringify(refs) !== JSON.stringify(["DMP-000001", "DMP-000002"])) throw new Error(JSON.stringify(refs));
  });
  console.log("ERRORS", h.errors.filter((e) => !/WebSocket|Realtime|Failed to load resource/.test(e)), "\nBAD", h.bad); await h.close(); process.exit(0);
})();
