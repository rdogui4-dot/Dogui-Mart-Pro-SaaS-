// Une vente envoyée après un changement de prix garde le prix payé par le client.
const { start } = require("./harness.cjs");
const step = async (name, fn) => { try { await fn(); console.log("OK  ", name); } catch (e) { console.log("FAIL", name, "→", e.message.split("\n")[0]); process.exitCode = 1; } };
const need = (ok, what) => { if (!ok) throw new Error(what); };
(async () => {
  for (const plan of ["pro", "free"]) {
    const h = await start({ plan, expect: [] }); const { call, shop, st } = h;
    const res = await call("entity.save", { table: "products", data: { name: "Sucre", price: 1000, cost: 700 } }, shop); const id = res.body.data.id;
    await st.create("stock_moves", "init", "t1", { tenantId: "t1", shopId: shop, productId: id, qty: 20, kind: "adjust", refId: "stock-initial", userId: "u1" });
    // le banc de test horodate en ordre strict, quelques millisecondes en avance : laisser passer ce décalage
    const price = async (p) => { await call("entity.save", { table: "products", id, data: { price: p } }, shop); await new Promise((r) => setTimeout(r, 300)); };
    const sale = async (cid, soldAt, paid, seenPrice) => { const r = await call("checkout", { clientId: cid, soldAt, lines: [{ productId: id, qty: 1, ...(seenPrice ? { seenPrice } : {}) }], payments: [{ method: "cash", amount: paid }] }, shop); last = r.body.data?.number; return r; };
    let last; const total = () => st.rows("sales").find((x) => x.number === last)?.total;
    const before = new Date().toISOString(); await new Promise((r) => setTimeout(r, 30));
    await price(1200);
    await step(`${plan} : hausse après la vente, le prix payé est gardé`, async () => { const r = await sale(`hausse-${plan}-0001`, before, 1000); need(r.status === 200, r.body.error); need(total() === 1000, "total " + total()); });
    await price(800);
    await step(`${plan} : baisse après la vente, le prix payé est gardé`, async () => { const r = await sale(`baisse-${plan}-0001`, before, 1000); need(r.status === 200 && total() === 1000, "total " + total()); });
    await step(`${plan} : catalogue pas à jour, prix affiché accepté et écart tracé`, async () => {
      const r = await sale(`cache-${plan}-000001`, new Date().toISOString(), 1200, 1200); need(r.status === 200 && total() === 1200, r.body.error || "total " + total());
      need(st.rows("audit_log").some((a) => a.action === "price.offline_gap"), "écart non tracé");
    });
    await step(`${plan} : prix inventé refusé`, async () => { const r = await sale(`faux-${plan}-0000001`, new Date().toISOString(), 1, 1); need(r.status === 402, "statut " + r.status); });
    await h.close();
  }
  console.log(process.exitCode ? "ÉCHEC" : "TOUT PASSE");
})();
