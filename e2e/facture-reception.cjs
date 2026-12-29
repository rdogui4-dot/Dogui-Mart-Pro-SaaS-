/** X-b — une réception validée crée une facture « à confirmer » : badge sur l'onglet Factures, lien depuis la réception, confirmation avec la vraie facture,
 *  bouton « Créer la facture » pour une ancienne réception. Lancement : bash e2e/run.sh facture-reception */
const path = require("path"), fs = require("fs");
const { start } = require("./harness.cjs");
const OUT = path.join(__dirname, "out"); fs.mkdirSync(OUT, { recursive: true });
const step = async (name, fn) => { try { await fn(); console.log("OK  ", name); } catch (e) { console.log("FAIL", name, "→", String(e.message).split("\n").slice(0, 3).join(" | ").slice(0, 400)); } };
(async () => {
  const h = await start({ plan: "business", expect: [] }); const { page, st } = h; const A = h.shop; const r8 = () => Math.random().toString(36).slice(2, 10);
  const sup = (await h.call("purch.supplier.save", { name: "Grossiste Central", leadDays: 4 }, A)).body.data.id;
  const riz = (await h.call("article.save", { data: { name: "Riz 5 kg", price: 1000, cost: 700 }, initialQty: 10 }, A)).body.data.id;
  const po = (await h.call("purch.po.save", { clientId: "xb" + r8(), supplierId: sup, taxRatePct: 18, lines: [{ productId: riz, qty: 20, unitPrice: 700 }] }, A)).body.data; await h.call("purch.po.validate", { id: po.id }, A);
  const mk = async (bl, q) => { const d = (await h.call("purch.receipt.save", { clientId: "xbr" + r8(), poId: po.id, deliveryNote: bl, lines: [{ productId: riz, accepted: q }] }, A)).body.data; return d.id; };
  const open = async (bl) => { await page.setViewportSize({ width: 1440, height: 1000 }); await page.goto(h.url("achats")); await page.getByRole("heading", { name: /Achats & Fournisseurs/ }).waitFor({ timeout: 15000 }); await page.getByRole("tab", { name: /^Réceptions/ }).click(); await page.waitForTimeout(600); await page.getByText(bl).first().waitFor({ timeout: 10000 }); };
  const r1 = await mk("BL-X1", 5); const live = () => st.rows("invoices").filter((i) => i.poId === po.id && i.status !== "void");
  await step("valider la réception depuis l'écran crée la facture : 5 × 700 + TVA 18 % = 4 130 F, sans écriture comptable", async () => {
    await open("BL-X1"); await page.getByText("BL-X1").first().click(); const sh = page.getByRole("dialog").last(); await sh.getByRole("button", { name: /Valider \(crée le stock\)/ }).click();
    await page.getByRole("button", { name: /^(Confirmer|Valider|Oui)/ }).last().click(); await page.waitForTimeout(1800);
    const l = live(); if (l.length !== 1 || l[0].total !== 4130 || l[0].provisional !== true || l[0].receiptId !== r1) throw new Error(JSON.stringify(l)); if (st.rows("journal_entries").length) throw new Error("écriture comptable créée");
    const t = await sh.innerText(); if (!/À confirmer avec la facture du fournisseur/.test(t) || !/4\s?130/.test(t)) throw new Error("lien facture absent : " + t.slice(0, 300));
  });
  await step("onglet Factures : badge 1 ; la facture est « À confirmer » ; confirmation avec la vraie référence crée la dette", async () => {
    await page.goto(h.url("achats")); await page.getByRole("tab", { name: /^Factures/ }).waitFor({ timeout: 15000 }); const tab = await page.getByRole("tab", { name: /^Factures/ }).innerText(); if (!/1/.test(tab)) throw new Error("badge : " + tab);
    await page.getByRole("tab", { name: /^Factures/ }).click(); await page.getByText("BL-X1").first().waitFor({ timeout: 10000 }); if (!(await page.getByText("À confirmer", { exact: true }).count())) throw new Error("état À confirmer non affiché"); await page.getByText("BL-X1").first().click();
    await page.getByLabel("Référence de la facture reçue").fill("FA-777"); await page.getByLabel("Montant TTC de la facture reçue").fill("4200"); await page.getByRole("button", { name: /^Confirmer/ }).last().click(); await page.waitForTimeout(1800);
    const i = live()[0]; if (i.provisional !== false || i.total !== 4200 || !st.rows("journal_entries").length) throw new Error(JSON.stringify(i));
  });
  await step("ancienne réception validée sans facture : bouton « Créer la facture », une seule fois", async () => {
    const r2 = await mk("BL-X2", 3); await h.call("purch.receipt.validate", { id: r2 }, A); const inv = st.rows("invoices").find((i) => i.receiptId === r2); await st.remove("invoices", inv.$id);
    await open("BL-X2"); await page.getByText("BL-X2").first().click(); const sh = page.getByRole("dialog").last(); await sh.getByRole("button", { name: "Créer la facture" }).click(); await page.waitForTimeout(1500);
    if (st.rows("invoices").filter((i) => i.receiptId === r2).length !== 1) throw new Error("facture non créée"); if (await sh.getByRole("button", { name: "Créer la facture" }).count()) throw new Error("bouton encore visible");
    await page.screenshot({ path: path.join(OUT, "facture-reception-1440.png") });
  });
  console.log("ERRORS", h.errors.filter((e) => !/WebSocket|Realtime|Failed to load resource/.test(e)), "\nBAD", h.bad); await h.close(); process.exit(0);
})();
