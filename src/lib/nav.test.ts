import { describe, expect, it, vi } from "vitest";
vi.mock("@/lib/appwrite", () => ({ client: {}, account: {}, teams: {}, tables: {}, storage: {}, functions: {}, ID: { unique: () => "x" }, Query: {}, DATABASE_ID: "dmp", realtime: {} })); // la navigation ne parle pas au serveur
import { KIT_MODULES, activeModuleId, kitModulesFor, KIT_GROUPS, PINNED_MODULES } from "./nav";
import { modulesFor } from "@/domain/access";

const owner = { role: "owner" as const, modules: [] };
const cashier = { role: "cashier" as const, modules: modulesFor("cashier") };

describe("navigation plate du kit (K1)", () => {
  it("21 modules, noms et ordre des maquettes", () => {
    expect(KIT_MODULES.map((m) => m.label)).toEqual(["Tableau de bord", "Caisse (Ventes)", "Articles & Catalogue", "Stocks & Inventaires", "Inventaires (Silent Count)", "Démarque", "Étiquettes", "Gestion Tarifaire", "Achats & Fournisseurs", "Dépenses", "Clients (CRM)", "Finance (FinI)", "ICompta", "IProj-Invest", "Rapports & Analyses", "MASTER DOGUI", "Promotions & Offres", "Équipe & Permissions", "Security Guardian", "Paramètres", "Abonnement & Facturation"]);
  });
  it("propriétaire Pro : tous les modules", () => { expect(kitModulesFor(owner, "pro")).toHaveLength(21); });
  it("formule Starter : les modules hors formule ne sont pas proposés", () => {
    const ids = kitModulesFor(owner, "starter").map((m) => m.id);
    expect(ids).not.toContain("reports"); expect(ids).not.toContain("articles"); expect(ids).not.toContain("expenses");
  });
  it("caissier : ni paramètres, ni équipe, ni abonnement, ni MASTER ; tableau de bord → accueil sans droit aux rapports", () => {
    const ms = kitModulesFor(cashier, "pro"); const ids = ms.map((m) => m.id);
    for (const x of ["settings", "team", "billing", "master", "security"]) expect(ids).not.toContain(x);
    expect(ids).toContain("pos");
    const dash = ms.find((m) => m.id === "dashboard"); if (dash) expect(dash.to).toBe(cashier.modules.includes("reports") ? "/activite" : "/accueil");
  });
  it("module actif : Équipe et Abonnement distingués de Paramètres par l'onglet ; sous-pages rattachées", () => {
    expect(activeModuleId("/reglages", "?onglet=equipe")).toBe("team");
    expect(activeModuleId("/reglages", "?onglet=abonnement")).toBe("billing");
    expect(activeModuleId("/reglages", "")).toBe("settings");
    expect(activeModuleId("/caisse-pro", "")).toBe("pos");
    expect(activeModuleId("/bundles", "")).toBe("articles");
    expect(activeModuleId("/accueil", "")).toBe("dashboard"); expect(activeModuleId("/securite", "")).toBe("security");
  });
});

describe("titre de page (W-a)", () => {
  it("un titre distinct par page ; l'accueil garde le nom de l'application", async () => {
    const { pageTitle, APP_NAME } = await import("./nav");
    expect(pageTitle("/accueil")).toBe(APP_NAME); expect(pageTitle("/")).toBe(APP_NAME);
    expect(pageTitle("/pos")).toBe("Caisse — Dogui Mart Pro"); expect(pageTitle("/caisse-pro")).toBe("Caisse Pro — Dogui Mart Pro");
    expect(pageTitle("/stock/")).toBe("Stock — Dogui Mart Pro"); expect(pageTitle("/espace/vendre")).toBe("Vendre — Dogui Mart Pro");
    expect(pageTitle("/inconnue")).toBe(APP_NAME);
    const paths = ["/pos", "/ventes", "/avoirs", "/caisse", "/stock", "/articles", "/bundles", "/inventaire", "/achats", "/depenses", "/activite", "/pilotage", "/master", "/finance", "/icompta", "/investissements", "/reglages", "/securite", "/clients", "/promotions", "/plus"];
    expect(new Set(paths.map(pageTitle)).size).toBe(paths.length);
  });
});

describe("barre latérale groupée", () => {
  it("chaque module du kit apparaît exactement une fois (épinglé ou dans un groupe)", () => {
    const placed = [...PINNED_MODULES, ...KIT_GROUPS.flatMap((g) => g.modules)];
    expect([...placed].sort()).toEqual(KIT_MODULES.map((m) => m.id).sort());
  });
});
