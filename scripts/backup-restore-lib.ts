/** Restauration d'essai EN MÉMOIRE (aucune écriture dans Appwrite) + contrôle de la chaîne du journal de sécurité de chaque commerce. */
import { MemoryStore } from "../functions/dmp-api/src/memory-store";
import { readJournal } from "../functions/dmp-api/src/security-log";
import { cleanRow, type Dump } from "./backup-lib";

export type RestoreReport = { ok: boolean; problems: string[]; restored: Record<string, number>; journals: { tenantId: string; events: number; intact: boolean; detail: string }[] };
export async function restoreToMemory(dump: Dump): Promise<{ store: MemoryStore; report: RestoreReport }> {
  const store = new MemoryStore(); const problems: string[] = []; const restored: Record<string, number> = {};
  for (const [table, rows] of Object.entries(dump)) {
    let n = 0;
    for (const r of rows) {
      const id = String(r.$id ?? ""); if (!id) { problems.push(`${table} : ligne sans identifiant`); continue; }
      try { if (await store.create(table, id, String(r.tenantId ?? ""), cleanRow(r))) n++; else problems.push(`${table} : identifiant en double (${id.slice(0, 12)})`); }
      catch (e) { problems.push(`${table} : ligne refusée (${String((e as Error).message).slice(0, 60)})`); }
    }
    restored[table] = n; if (n !== rows.length) problems.push(`${table} : ${n}/${rows.length} lignes restaurées`);
  }
  const journals: RestoreReport["journals"] = [];
  const tenants = new Set<string>(); for (const r of dump.security_events ?? []) tenants.add(String(r.tenantId)); for (const r of dump.security_heads ?? []) tenants.add(String(r.tenantId));
  for (const tenantId of [...tenants].sort()) {
    const j = await readJournal(store, tenantId); journals.push({ tenantId, events: j.rows.length, intact: j.chain.ok, detail: j.chain.ok ? "chaîne intacte" : j.chain.problems.slice(0, 2).join(" ; ") });
    if (!j.chain.ok) problems.push(`journal de sécurité rompu pour le commerce ${tenantId.slice(0, 12)}`);
  }
  return { store, report: { ok: problems.length === 0, problems, restored, journals } };
}
