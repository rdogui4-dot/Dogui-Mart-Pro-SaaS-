import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
/** W-c : l'écran d'abonnement complet (formules, reçus, QR de paiement) ne doit être importé que par la page Réglages, chargée à la demande ; le reste de l'application n'utilise que la partie légère (subscription-core). */
const walk = (d: string): string[] => readdirSync(d).flatMap((f) => { const p = join(d, f); return statSync(p).isDirectory() ? walk(p) : /\.tsx?$/.test(f) && !/\.test\./.test(f) ? [p] : []; });
describe("poids du premier affichage", () => {
  it("seule la page Réglages importe l'écran d'abonnement complet", () => {
    const heavy = walk(join(__dirname)).filter((f) => /from "(@\/routes|\.)\/subscription"/.test(readFileSync(f, "utf8"))).map((f) => f.replace(/\\/g, "/").replace(/.*\/src\//, ""));
    expect(heavy).toEqual(["routes/settings.tsx"]);
  });
  it("la partie légère n'importe pas la bibliothèque de QR code", () => { expect(readFileSync(join(__dirname, "routes/subscription-core.tsx"), "utf8")).not.toMatch(/qrcode/); });
});
