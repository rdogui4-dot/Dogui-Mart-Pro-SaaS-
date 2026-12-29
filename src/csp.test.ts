import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
/** W-a : la politique de sécurité du site doit autoriser le temps réel Appwrite (WebSocket), sans ouvrir d'autre hôte. */
describe("CSP du site (vite.config.ts)", () => {
  const src = readFileSync(new URL("../vite.config.ts", import.meta.url), "utf8");
  const connect = /"connect-src ([^"]+)"/.exec(src)?.[1] ?? "";
  it("autorise le WebSocket sécurisé d'Appwrite, hôtes précis seulement", () => {
    expect(connect).toContain("wss://*.appwrite.io");
    const hosts = connect.split(" ").filter((t) => /^wss?:\/\//.test(t) && !/localhost|127\.0\.0\.1/.test(t));
    expect(hosts.every((h) => h.startsWith("wss://") && /appwrite\.io$/.test(h))).toBe(true);
  });
  it("aucun joker général (https: seul, wss: seul, *) dans connect-src", () => { for (const t of connect.split(" ")) expect(["*", "https:", "wss:", "ws:", "http:", "data:"]).not.toContain(t); });
});
