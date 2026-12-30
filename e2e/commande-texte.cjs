// « Coller une commande » : lire un message, vérifier ligne par ligne, ajouter au panier, hors ligne aussi.
const path = require("path"), fs = require("fs");
const { start } = require("./harness.cjs");
const OUT = path.join(__dirname, "out"); fs.mkdirSync(OUT, { recursive: true });
const step = async (name, fn) => { try { await fn(); console.log("OK  ", name); } catch (e) { console.log("FAIL", name, "→", e.message.split("\n")[0]); process.exitCode = 1; } };
const need = (ok, what) => { if (!ok) throw new Error(what); };
(async () => {
  const h = await start({ plan: "business", expect: [] }); const { page, call, shop } = h;
  for (const [name, price] of [["Riz parfumé 5 kg", 3000], ["Riz brisé 25 kg", 12000], ["Huile Dinor 1 L", 1500], ["Savon de Marseille", 300]]) await call("article.save", { data: { name, price, cost: 100 }, initialQty: 20 }, shop);
  const noOverflow = async () => need(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), "débordement");
  const open = async () => { await page.getByRole("button", { name: "Coller une commande" }).click(); await page.getByLabel("Message du client").fill("Bonjour patron\n2 huile dinor\nsavon x3\n1 riz\n2 bananes\nMerci"); await page.getByRole("button", { name: "Lire le message" }).click(); };
  await step("lecture : sûres cochées, ambiguë à choisir, introuvable signalée", async () => {
    await page.goto(h.url("pos")); await page.getByText("Huile Dinor 1 L").first().waitFor(); await open();
    await page.getByText("Article introuvable").waitFor(); await page.getByRole("button", { name: "Ajouter 2 ligne(s) au panier" }).waitFor(); await noOverflow();
    await page.screenshot({ path: path.join(OUT, "commande-texte.png") });
  });
  await step("choisir le riz puis ajouter : panier au prix du catalogue", async () => {
    const select = page.getByRole("combobox", { name: "Article de la ligne 3" }); await select.selectOption(await select.locator("option", { hasText: "parfumé" }).getAttribute("value"));
    await page.getByRole("button", { name: "Ajouter 3 ligne(s) au panier" }).click(); await page.getByText("3 ligne(s) ajoutée(s) au panier", { exact: false }).waitFor();
    await page.getByRole("button", { name: /Valider|Encaisser/ }).first().waitFor(); const body = (await page.locator("body").innerText()).replace(/\s/g, " ");
    need(body.includes("À payer 6 900 FCFA"), "total attendu 6 900");
  });
  await step("hors ligne : la lecture marche toujours", async () => {
    await page.context().setOffline(true); await open(); await page.getByRole("button", { name: "Ajouter 2 ligne(s) au panier" }).waitFor(); await page.context().setOffline(false);
  });
  await step("surnom retenu puis appliqué et effaçable", async () => {
    const paste = async (t) => { await page.goto(h.url("pos")); await page.getByText("Huile Dinor 1 L").first().waitFor(); await page.getByRole("button", { name: "Coller une commande" }).click(); await page.getByLabel("Message du client").fill(t); await page.getByRole("button", { name: "Lire le message" }).click(); };
    await paste("2 bissap"); const select = page.getByRole("combobox", { name: "Article de la ligne 1" }); await select.selectOption(await select.locator("option", { hasText: "Savon" }).getAttribute("value"));
    await page.getByLabel("Retenir « bissap » pour cet article").check(); await noOverflow(); await page.screenshot({ path: path.join(OUT, "commande-surnom.png") });
    await page.getByRole("button", { name: "Ajouter 1 ligne(s) au panier" }).click(); await page.getByText("1 ligne(s) ajoutée(s)", { exact: false }).waitFor();
    for (let i = 0; i < 50 && !(await call("order.alias.list", {}, shop)).body.data.items.length; i++) await page.waitForTimeout(100);
    await paste("3 bissap"); await page.getByText("Surnom retenu").waitFor();
    await page.getByRole("button", { name: "Modifier le message" }).click(); await page.getByText("Surnoms retenus (1)").click(); await page.getByRole("button", { name: "Effacer le surnom bissap" }).click();
    await page.getByText("Surnoms retenus (1)").waitFor({ state: "detached" });
  });
  await step("réponse à copier et mise en attente au nom du client", async () => {
    await call("entity.save", { table: "customers", data: { name: "Awa Diop", phone: "771234567" } }, shop);
    await page.goto(h.url("pos")); await page.evaluate(() => localStorage.clear()).catch(() => {}); await page.goto(h.url("pos")); await page.getByText("Huile Dinor 1 L").first().waitFor();
    await page.getByRole("button", { name: "Coller une commande" }).click(); await page.getByLabel("Message du client").fill("2 huile dinor\n3 bananes\n+221 77 123 45 67"); await page.getByRole("button", { name: "Lire le message" }).click();
    need((await page.getByRole("combobox", { name: "Client (facultatif)" }).locator("option:checked").innerText()).includes("Awa Diop"), "client non reconnu");
    await page.getByRole("button", { name: "Préparer la réponse" }).click(); const reply = (await page.getByLabel("Réponse à envoyer").inputValue()).replace(/\s/g, " ");
    need(reply.includes("Total indicatif : 3 000 FCFA") && reply.includes("3 bananes"), reply); await noOverflow(); await page.screenshot({ path: path.join(OUT, "commande-reponse.png") });
    await page.getByRole("dialog", { name: "Coller une commande" }).getByRole("button", { name: "Mettre en attente" }).click(); await page.getByText("Panier mis en attente", { exact: false }).waitFor();
    need((await page.getByText("Panier mis en attente", { exact: false }).innerText()).includes("Awa Diop"), "nom du client");
  });
  await h.close();
  console.log(process.exitCode ? "ÉCHEC" : "TOUT PASSE");
})();
