export const cad = (cents?: number | null) =>
  cents == null ? "—" : (cents / 100).toLocaleString("en-CA", { style: "currency", currency: "CAD" });
export const toCents = (s: string | number | null | undefined): number | null => {
  if (s == null || s === "") return null;
  const n = typeof s === "number" ? s : parseFloat(String(s).replace(/[^0-9.\-]/g, ""));
  return Number.isFinite(n) ? Math.round(n * 100) : null;
};
export const fromCents = (c?: number | null) => (c == null ? "" : String(c / 100));
export const nowIso = () => new Date().toISOString().replace(/\.\d{3}Z$/, "Z");
export const today = () => nowIso().slice(0, 10);
export const addDays = (iso: string, days: number) => {
  const d = new Date(iso.length === 10 ? iso + "T00:00:00Z" : iso);
  d.setUTCDate(d.getUTCDate() + days);
  return iso.length === 10 ? d.toISOString().slice(0, 10) : d.toISOString().replace(/\.\d{3}Z$/, "Z");
};
export const addHours = (iso: string, h: number) =>
  new Date(new Date(iso).getTime() + h * 3600_000).toISOString().replace(/\.\d{3}Z$/, "Z");
export const fmtDate = (iso?: string | null) => (iso ? iso.slice(0, 10) : "—");
export const hoursSince = (iso: string, now = Date.now()) => (now - new Date(iso).getTime()) / 3600_000;
/** Windows-safe file/folder name. */
export const safeName = (s: string) =>
  s.replace(/[<>:"/\\|?*\x00-\x1f]/g, "").replace(/[. ]+$/g, "").replace(/\s+/g, " ").trim().slice(0, 80) || "Untitled";
export const pad = (n: number, w = 4) => String(n).padStart(w, "0");
