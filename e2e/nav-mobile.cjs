// Au téléphone : longues rangées d'onglets en liste déroulante, quatre chiffres visibles ; au grand écran, rien n'est replié.
const { start } = require("./harness.cjs");
const step = async (name, fn) => { try { await fn(); console.log("OK  ", name); } catch (e) { console.log("FAIL", name, "→", e.message.split("\n")[0]); process.exitCode = 1; } };
const need = (ok, what) => { if (!ok) throw new Error(what); };
(async () => {
  const h = await start({ plan: "pro", expect: [] }); const { page } = h;
  const menu = page.getByRole("combobox", { name: "Section" }), more = page.locator("[data-kpimore]");
  const open = async (r) => { await page.goto(h.url(r)); await page.waitForTimeout(1500); };
  await step("téléphone : onglets repliés, la liste s'ouvre, le choix la referme", async () => {
    await open("finance"); await menu.first().waitFor();
    need(!(await page.getByRole("tab", { name: "Trésorerie", exact: true }).isVisible()), "onglet visible avant ouverture");
    await menu.first().evaluate((b) => b.click()); await page.getByRole("tab", { name: "Trésorerie", exact: true }).evaluate((t) => t.click()); await page.waitForTimeout(600);
    need((await menu.first().getAttribute("aria-expanded")) === "false", "liste restée ouverte");
    need((await menu.first().innerText()).includes("Trésorerie"), "section choisie non affichée : " + (await menu.first().innerText()));
  });
  await step("téléphone : quatre chiffres, puis « Voir plus »", async () => {
    await open("finance"); await more.first().waitFor();
    const shown = () => more.first().evaluate((b) => [...b.previousElementSibling.children].filter((c) => c.offsetParent).length);
    need((await shown()) === 4, "chiffres visibles : " + (await shown())); await more.first().click(); need((await shown()) > 4, "le reste ne s'affiche pas");
  });
  await step("grand écran : onglets visibles, ni liste ni « Voir plus »", async () => {
    await page.setViewportSize({ width: 1366, height: 800 }); await open("finance");
    need(await page.getByRole("tab", { name: "Trésorerie", exact: true }).first().isVisible(), "onglet masqué");
    need(!(await menu.first().isVisible().catch(() => false)) && !(await more.first().isVisible().catch(() => false)), "repli visible au grand écran");
  });
  await h.close();
  console.log(process.exitCode ? "ÉCHEC" : "TOUT PASSE");
})();
