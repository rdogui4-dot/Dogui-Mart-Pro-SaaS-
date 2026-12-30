import { describe, expect, it } from "vitest";
import { almost, customerInText, parseOrder, readSegment, replyText, segments, type Entry } from "./order-text";

const e = (key: string, name: string, extra: Partial<Entry> = {}): Entry => ({ key, productId: key, name, units: [], ...extra });
const catalog = [e("riz5", "Riz parfumé 5 kg"), e("riz25", "Riz brisé 25 kg"), e("huile", "Huile Dinor 1 L", { units: ["carton"], sku: "HD1" }), e("sucre", "Sucre en poudre", { unit: "kg" }),
  e("oeuf", "Œuf"), e("savon", "Savon de Marseille"), e("allu", "Boîte d'allumettes"), e("coca", "Coca-Cola 33 cl"), e("tom", "Concentré de tomate")];
const read = (t: string) => parseOrder(t, catalog);
const one = (t: string) => read(t).lines[0]!;

describe("import de commande par texte", () => {
  it("quantités écrites de plusieurs façons ; la contenance reste dans le nom", () => {
    for (const t of ["2 huile dinor", "huile dinor x2", "x2 huile dinor", "huile dinor : 2", "deux huiles Dinor", "2x Huile DINOR 1L", "2 huile dinor 1 litre"]) expect([t, one(t).key, one(t).qty]).toEqual([t, "huile", 2]);
    expect(one("une douzaine d'œufs")).toMatchObject({ key: "oeuf", qty: 12 }); expect(one("demi douzaine d'oeufs").qty).toBe(6);
    expect(one("riz parfumé 5kg")).toMatchObject({ key: "riz5", qty: 1 }); expect(one("3 riz 25 kg")).toMatchObject({ key: "riz25", qty: 3 });
    expect(one("2 kg de sucre")).toMatchObject({ key: "sucre", qty: 2 }); expect(one("coca cola 33cl 6")).toMatchObject({ key: "coca", qty: 6 });
  });
  it("découpe un message ; salutations ignorées ; prix du client ignoré", () => {
    const r = read("Bonjour patron\n- 2 savons à 500 F, 1,5 kg de sucre et 3 coca\nMerci beaucoup");
    expect(r.lines.map((l) => [l.key, l.qty])).toEqual([["savon", 2], ["sucre", 1.5], ["coca", 3]]); expect(r.ignored).toHaveLength(2);
    expect(segments("1) riz\n2) sel et poivre et 2 savons")).toEqual(["riz", "sel et poivre", "2 savons"]);
    expect(readSegment("je veux 4 savons svp")).toMatchObject({ qty: 4, tokens: ["savon"] });
  });
  it("jamais de supposition : ambigu, faute, inconnu, carton non défini", () => {
    expect(one("2 riz")).toMatchObject({ status: "choose", key: "", candidates: ["riz5", "riz25"] });
    expect(one("2 savon marseile")).toMatchObject({ status: "choose", key: "", candidates: ["savon"] });
    expect(one("2 bananes")).toMatchObject({ status: "missing", candidates: [] });
    expect(one("3 riz basmati")).toMatchObject({ status: "choose", key: "" });
    expect(one("2 cartons de savon")).toMatchObject({ status: "choose", unit: "" });
    expect(one("2 cartons d'huile")).toMatchObject({ status: "sure", key: "huile", unit: "carton", qty: 2 });
    expect(one("2 boites d'allumettes")).toMatchObject({ key: "allu", qty: 2 });
    expect(one("HD1")).toMatchObject({ status: "sure", key: "huile" });
    expect(almost("tomate", "tomtae")).toBe(true); expect(almost("riz", "ris")).toBe(false);
  });
  it("surnom retenu : il l'emporte ; oublié si l'article n'existe plus", () => {
    const nicks = [{ phrase: "petit riz", key: "riz5" }, { phrase: "bissap", key: "disparu" }];
    expect(parseOrder("2 le petit riz", catalog, nicks).lines[0]).toMatchObject({ status: "sure", key: "riz5", qty: 2, note: "Surnom retenu" });
    expect(parseOrder("petits riz", catalog, nicks).lines[0]!.key).toBe("riz5");
    expect(parseOrder("2 bissap", catalog, nicks).lines[0]!.status).toBe("missing");
  });
  it("numéro de téléphone : retrouve le client, n'est pas un article ; un code-barres reste lu", () => {
    const clients = [{ $id: "awa", phone: "77 123 45 67" }, { $id: "ba", phone: "+221700000000" }];
    for (const t of ["2 savons\n+221 77 123 45 67", "771234567\n2 savons", "2 savons 77.123.45.67"]) { expect(read(t).lines.map((l) => l.key)).toEqual(["savon"]); expect(customerInText(t, clients)?.$id).toBe("awa"); }
    expect(customerInText("2 savons", clients)).toBeUndefined();
    expect(parseOrder("6001234567890", [e("x", "X", { barcode: "6001234567890" })]).lines[0]!.key).toBe("x");
  });
  it("réponse à copier : total indicatif, stock à confirmer, indisponibles", () => {
    const text = replyText("Chez Awa", [{ name: "Savon", qty: "3", unit: "", amount: 900 }, { name: "Huile", qty: "1", unit: "Carton", amount: 18000 }], ["2 bananes"], ["Riz"], (n) => `${n} F`);
    expect(text).toBe("Bonjour, voici votre commande :\n- 3 × Savon : 900 F\n- 1 carton de Huile : 18000 F\nTotal indicatif : 18900 F\nQuantité à confirmer (stock) : Riz\nNon disponible ou à préciser : 2 bananes\nMerci. Chez Awa");
  });
});
