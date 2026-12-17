import { useEffect, useState, type ReactNode } from "react";
import { db } from "../db/adapter";

export function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  useEffect(() => { const f = (e: KeyboardEvent) => e.key === "Escape" && onClose(); window.addEventListener("keydown", f); return () => window.removeEventListener("keydown", f); }, [onClose]);
  return <div className="overlay" onMouseDown={(e) => e.target === e.currentTarget && onClose()}><div className="modal"><div className="row spread"><h2>{title}</h2><button className="btn ghost sm" onClick={onClose}>Close</button></div>{children}</div></div>;
}
export const Field = ({ label, children, span }: { label: string; children: ReactNode; span?: number }) => <label className="f" style={span ? { gridColumn: `span ${span}` } : undefined}>{label}{children}</label>;
export const Badge = ({ kind, children }: { kind?: "warn" | "urgent" | "grey" | "ok"; children: ReactNode }) => <span className={`badge ${kind ?? ""}`}>{children}</span>;
export const Empty = ({ children }: { children: ReactNode }) => <div className="empty">{children}</div>;

let toastSet: ((s: string) => void) | null = null;
export const toast = (s: string) => toastSet?.(s);
export function Toaster() {
  const [t, setT] = useState("");
  useEffect(() => { toastSet = (s) => { setT(s); setTimeout(() => setT(""), 3500); }; return () => { toastSet = null; }; }, []);
  return t ? <div className="toast">{t}</div> : null;
}

// --- data hook with a global refresh counter ---
const listeners = new Set<() => void>();
export const refreshAll = () => listeners.forEach((l) => l());
export function useData<T>(fn: () => Promise<T>, deps: any[] = []): [T | undefined, () => void] {
  const [v, setV] = useState<T>();
  const [n, setN] = useState(0);
  useEffect(() => { const l = () => setN((x) => x + 1); listeners.add(l); return () => { listeners.delete(l); }; }, []);
  useEffect(() => { let off = false; fn().then((r) => !off && setV(r)).catch((e) => toast(String(e))); return () => { off = true; }; }, [n, ...deps]);
  return [v, () => setN((x) => x + 1)];
}
export async function guard(fn: () => Promise<any>, ok?: string) {
  try { const r = await fn(); if (ok) toast(ok); refreshAll(); return r; } catch (e: any) { toast(e?.message ?? String(e)); }
}

// --- file drop: Tauri paths when desktop, plain File names in browser preview ---
export function useFileDrop(onFiles: (paths: string[]) => void) {
  const [hot, setHot] = useState(false);
  useEffect(() => {
    let un: (() => void) | undefined;
    if (db().kind === "tauri") {
      import("@tauri-apps/api/webview").then(async ({ getCurrentWebview }) => {
        un = await getCurrentWebview().onDragDropEvent((e) => {
          const t = e.payload.type;
          if (t === "over" || t === "enter") setHot(true);
          else if (t === "leave") setHot(false);
          else if (t === "drop") { setHot(false); onFiles(e.payload.paths); }
        });
      });
    }
    return () => un?.();
  }, [onFiles]);
  const props = db().kind === "memory"
    ? { onDragOver: (e: any) => { e.preventDefault(); setHot(true); }, onDragLeave: () => setHot(false),
        onDrop: (e: any) => { e.preventDefault(); setHot(false); onFiles(Array.from<File>(e.dataTransfer.files).map((f) => f.name)); } }
    : {};
  return { hot, props };
}

export function download(name: string, bytes: Uint8Array) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([bytes as BlobPart], { type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document" }));
  a.download = name; a.click();
}
