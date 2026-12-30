// Article abîmé : prix réduit sur fiche avec code, vente à la caisse ; photo facultative sur une perte.
const path = require("path"), fs = require("fs");
const { start } = require("./harness.cjs");
const OUT = path.join(__dirname, "out"); fs.mkdirSync(OUT, { recursive: true });
const step = async (name, fn) => { try { await fn(); console.log("OK  ", name); } catch (e) { console.log("FAIL", name, "→", e.message.split("\n")[0]); process.exitCode = 1; } };
const need = (ok, what) => { if (!ok) throw new Error(what); };
(async () => {
  const h = await start({ plan: "pro", expect: [] }); const { page, st, call, shop } = h;
  const id = (await call("article.save", { data: { name: "Riz parfumé 5 kg", price: 3000, cost: 2000 }, initialQty: 10 }, shop)).body.data.id;
  const noOverflow = async () => need(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), "débordement");
  const pick = async (label) => { const opt = page.locator("option", { hasText: "Riz parfumé" }); await opt.first().waitFor({ state: "attached" }); await page.getByRole("combobox", { name: label }).selectOption(await opt.first().getAttribute("value")); };
  await step("mettre deux sacs abîmés en vente et imprimer l'étiquette", async () => {
    await page.goto(h.url("pertes")); await page.getByRole("combobox", { name: "Section" }).click(); await page.getByRole("button", { name: "Abîmés" }).click(); await pick("Article abîmé");
    await page.getByLabel("Exemplaires abîmés").fill("2"); await page.getByLabel("Prix réduit (FCFA)").fill("1500"); await page.getByRole("button", { name: "Mettre en vente" }).click();
    await page.getByText("Riz parfumé 5 kg × 2").waitFor(); await noOverflow(); await page.screenshot({ path: path.join(OUT, "abimes.png"), fullPage: true });
    const [file] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Étiquette" }).click()]); need(file.suggestedFilename().endsWith(".pdf"), "pdf");
  });
  await step("caisse : l'article abîmé s'ajoute à part, au prix de sa fiche", async () => {
    await page.goto(h.url("pos")); await page.getByText("Articles abîmés à prix réduit (1)").click(); await page.getByRole("button", { name: /Riz parfumé 5 kg · 1.500/ }).click();
    await page.getByText("Abîmé −1", { exact: false }).waitFor(); await noOverflow();
  });
  await step("perte avec photo : la photo est enregistrée et affichée", async () => {
    await page.goto(h.url("pertes")); await pick("Article perdu"); await page.getByLabel("Quantité perdue").fill("1"); await page.getByRole("combobox", { name: "Motif" }).selectOption("casse");
    const png = await page.evaluate(() => { const c = document.createElement("canvas"); c.width = c.height = 40; const g = c.getContext("2d"); g.fillStyle = "#c33"; g.fillRect(0, 0, 40, 40); return c.toDataURL("image/png").split(",")[1]; });
    await page.getByLabel("Photo (facultative)").setInputFiles({ name: "p.png", mimeType: "image/png", buffer: Buffer.from(png, "base64") });
    await page.getByRole("button", { name: "Enregistrer la perte" }).click(); await page.getByText("Perte enregistrée :", { exact: false }).waitFor({ timeout: 8000 }).catch(async () => { throw new Error("écran : " + (await page.locator("[role=alert], [role=status]").allInnerTexts()).join(" | ")); });
    const got = (await call("loss.list", {}, shop)).body; need(!!got.data?.items?.[0]?.photo, "photo absente " + JSON.stringify(got).slice(0, 300) + " / " + st.rows("audit_log").filter((r) => r.action.startsWith("loss")).map((r) => r.action + " " + r.shopId + " " + r.$createdAt).join(";")); await noOverflow();
  });
  await h.close();
  console.log(process.exitCode ? "ÉCHEC" : "TOUT PASSE");
})();
