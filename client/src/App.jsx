import React, { useState, useEffect, useRef, useMemo } from "react";
import { BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, CartesianGrid } from "recharts";
import {
  ScanLine, Search, LayoutDashboard, ShieldCheck, Upload, CheckCircle2, Loader2,
  FileStack, LogOut, X, Landmark, AlertTriangle, Copy, Trash2, EyeOff, Eye, Info, User,
} from "lucide-react";
import {
  login, logout, fetchMe, getToken,
  fetchDocuments, createDocument, patchDocument, deleteDocument, analyzeImage,
} from "./lib/api";

// ---- design tokens ----
// ink: #16261D (deep forest ink)  parchment: #EFE8D6  gold: #B68A2E  clay: #7A3B2E  paper-line: #D8CDAF
const TYPES = ["Acte de naissance", "Acte de mariage", "Jugement", "Titre foncier", "Dossier médical", "Correspondance administrative", "Autre"];

function classNames(...a) { return a.filter(Boolean).join(" "); }

async function resizeImageToBase64(file, maxW = 1100, quality = 0.82) {
  const dataUrl = await new Promise((res, rej) => {
    const r = new FileReader();
    r.onload = () => res(r.result);
    r.onerror = rej;
    r.readAsDataURL(file);
  });
  const img = await new Promise((res, rej) => {
    const im = new Image();
    im.onload = () => res(im);
    im.onerror = rej;
    im.src = dataUrl;
  });
  const scale = Math.min(1, maxW / img.width);
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(img.width * scale);
  canvas.height = Math.round(img.height * scale);
  const ctx = canvas.getContext("2d");
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
  const outUrl = canvas.toDataURL("image/jpeg", quality);
  return { dataUrl: outUrl, base64: outUrl.split(",")[1], thumb: outUrl };
}

function isIncomplete(d) {
  return !d.nom?.trim() || !d.date?.trim() || !d.numero_acte?.trim();
}

function findPossibleDuplicate(candidate, docs) {
  if (!candidate.nom?.trim()) return null;
  return docs.find(d =>
    d.type_document === candidate.type_document &&
    d.nom.trim().toLowerCase() === candidate.nom.trim().toLowerCase() &&
    (candidate.numero_acte ? d.numero_acte === candidate.numero_acte : true)
  ) || null;
}

export default function App() {
  const [user, setUser] = useState(null); // { username, role } | null
  const [checkingSession, setCheckingSession] = useState(true);

  useEffect(() => {
    (async () => {
      if (getToken()) {
        try {
          const me = await fetchMe();
          setUser(me);
        } catch {
          logout();
        }
      }
      setCheckingSession(false);
    })();
  }, []);

  if (checkingSession) {
    return (
      <div className="min-h-screen flex items-center justify-center" style={{ background: "#EFE8D6" }}>
        <Loader2 className="animate-spin" style={{ color: "#B68A2E" }} />
      </div>
    );
  }

  if (!user) return <LoginScreen onLoggedIn={setUser} />;

  return <Archive user={user} onLogout={() => { logout(); setUser(null); }} />;
}

function LoginScreen({ onLoggedIn }) {
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  async function submit(e) {
    e.preventDefault();
    setError(""); setLoading(true);
    try {
      const data = await login(username, password);
      onLoggedIn({ username: data.username, role: data.role });
    } catch (e) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="min-h-screen flex items-center justify-center px-4" style={{ background: "#EFE8D6", fontFamily: "Georgia, 'Iowan Old Style', serif" }}>
      <div className="w-full max-w-sm">
        <div className="flex items-center gap-2 justify-center mb-6">
          <Landmark size={26} style={{ color: "#B68A2E" }} />
          <span className="text-2xl" style={{ color: "#16261D", fontWeight: 700 }}>Cortex</span>
        </div>
        <form onSubmit={submit} className="bg-white border rounded-md p-6 sans" style={{ borderColor: "#C9BC98" }}>
          <h1 className="text-base font-semibold mb-4" style={{ color: "#16261D" }}>Connexion</h1>
          {error && (
            <div className="flex items-start gap-2 text-xs bg-red-50 text-red-800 border border-red-200 rounded px-3 py-2 mb-3">
              <AlertTriangle size={13} className="mt-0.5 shrink-0" /> <span>{error}</span>
            </div>
          )}
          <label className="text-[11px] uppercase tracking-wide text-[#8a7d5c] block mb-1">Identifiant</label>
          <input value={username} onChange={e => setUsername(e.target.value)} autoFocus
            className="w-full border rounded px-2 py-1.5 text-sm mb-3" style={{ borderColor: "#C9BC98" }} />
          <label className="text-[11px] uppercase tracking-wide text-[#8a7d5c] block mb-1">Mot de passe</label>
          <input type="password" value={password} onChange={e => setPassword(e.target.value)}
            className="w-full border rounded px-2 py-1.5 text-sm mb-4" style={{ borderColor: "#C9BC98" }} />
          <button type="submit" disabled={loading}
            className="w-full flex items-center justify-center gap-2 rounded-md py-2.5 text-sm font-semibold"
            style={{ background: "#16261D", color: "#EFE8D6" }}>
            {loading ? <Loader2 size={16} className="animate-spin" /> : "Se connecter"}
          </button>
        </form>
        <p className="sans text-[11px] text-center mt-4" style={{ color: "#8a7d5c" }}>
          Comptes créés au premier démarrage : <span className="mono">admin / admin123</span> (administrateur), <span className="mono">agent / agent123</span> (agent).
        </p>
      </div>
    </div>
  );
}

function Archive({ user, onLogout }) {
  const role = user.role;
  const [tab, setTab] = useState("scan");
  const [docs, setDocs] = useState([]);
  const [loadingStore, setLoadingStore] = useState(true);
  const [query, setQuery] = useState("");
  const [preview, setPreview] = useState(null);
  const [analyzing, setAnalyzing] = useState(false);
  const [draft, setDraft] = useState(null);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);
  const [detailId, setDetailId] = useState(null);
  const [docFilter, setDocFilter] = useState("tous"); // tous | incomplets | doublons
  const fileInput = useRef(null);

  useEffect(() => {
    (async () => {
      try {
        const data = await fetchDocuments();
        setDocs(data);
      } catch (e) {
        setError("Impossible de joindre le serveur. Vérifie qu'il tourne bien sur le port 3001.");
      } finally {
        setLoadingStore(false);
      }
    })();
  }, []);

  async function handleFile(f) {
    setError(""); setSaved(false); setDraft(null);
    if (!f) return;
    const { dataUrl, base64, thumb } = await resizeImageToBase64(f);
    setPreview({ dataUrl, thumb });
    setAnalyzing(true);
    try {
      const fields = await analyzeImage(base64);
      setDraft({ ...fields, thumb });
    } catch (e) {
      setError(e.message || "L'analyse a échoué. Vérifie la connexion et réessaie.");
    } finally {
      setAnalyzing(false);
    }
  }

  async function saveDoc() {
    if (!draft) return;
    const { confiance, ...rest } = draft;
    try {
      const entry = await createDocument(rest);
      setDocs(prev => [entry, ...prev]);
      setSaved(true);
      setTimeout(() => { setPreview(null); setDraft(null); setSaved(false); }, 1400);
    } catch (e) {
      setError(e.message || "Impossible d'enregistrer le document.");
    }
  }

  async function deleteDoc(id) {
    try {
      await deleteDocument(id);
      setDocs(prev => prev.filter(d => d.id !== id));
      setDetailId(null);
    } catch (e) {
      setError(e.message);
    }
  }

  async function toggleAnonymise(id) {
    const current = docs.find(d => d.id === id);
    if (!current) return;
    try {
      const updated = await patchDocument(id, { anonymise: !current.anonymise });
      setDocs(prev => prev.map(d => d.id === id ? updated : d));
    } catch (e) {
      setError(e.message);
    }
  }

  const duplicateOfDraft = useMemo(() => draft ? findPossibleDuplicate(draft, docs) : null, [draft, docs]);
  const incompleteOfDraft = useMemo(() => draft ? isIncomplete(draft) : false, [draft]);

  const filtered = useMemo(() => {
    let base = docs;
    if (docFilter === "incomplets") base = base.filter(d => d.incomplet);
    if (docFilter === "doublons") base = base.filter(d => d.doublon_possible);
    if (!query.trim()) return base;
    const q = query.toLowerCase();
    return base.filter(d => [d.nom, d.numero_acte, d.commune, d.type_document, d.date].join(" ").toLowerCase().includes(q));
  }, [docs, query, docFilter]);

  const incompleteCount = useMemo(() => docs.filter(d => d.incomplet).length, [docs]);
  const duplicateCount = useMemo(() => docs.filter(d => d.doublon_possible).length, [docs]);
  const detailDoc = useMemo(() => docs.find(d => d.id === detailId) || null, [docs, detailId]);

  const statsByType = useMemo(() => {
    const m = {};
    docs.forEach(d => { m[d.type_document] = (m[d.type_document] || 0) + 1; });
    return Object.entries(m).map(([name, value]) => ({ name, value }));
  }, [docs]);

  const statsByYear = useMemo(() => {
    const m = {};
    docs.forEach(d => {
      const y = d.createdAt ? new Date(d.createdAt).getFullYear() : "—";
      m[y] = (m[y] || 0) + 1;
    });
    return Object.entries(m).map(([name, value]) => ({ name: String(name), value }));
  }, [docs]);

  return (
    <div className="min-h-screen w-full" style={{ background: "#EFE8D6", fontFamily: "Georgia, 'Iowan Old Style', serif" }}>
      <style>{`
        .mono { font-family: 'Courier New', ui-monospace, monospace; }
        .sans { font-family: -apple-system, Inter, Helvetica, Arial, sans-serif; }
        .card-tab::before {
          content: "";
          position: absolute; top: -10px; left: 18px;
          width: 46px; height: 14px;
          background: #E4DAC0;
          border: 1px solid #C9BC98;
          border-bottom: none;
          border-radius: 4px 4px 0 0;
        }
      `}</style>

      {/* Header */}
      <header style={{ background: "#16261D" }} className="text-[#EFE8D6] px-5 py-4 sticky top-0 z-20 shadow-md">
        <div className="flex items-center justify-between max-w-5xl mx-auto">
          <div className="flex items-center gap-2">
            <Landmark size={22} style={{ color: "#B68A2E" }} />
            <div>
              <div className="text-lg tracking-wide" style={{ fontWeight: 700 }}>Cortex</div>
              <div className="sans text-[10px] uppercase tracking-[0.15em] opacity-70 -mt-1">Archives numériques intelligentes</div>
            </div>
          </div>
          <div className="flex items-center gap-3">
            <div className="sans flex items-center gap-1.5 text-xs px-3 py-1.5 rounded-full border" style={{ borderColor: "#B68A2E", color: "#B68A2E" }}>
              <User size={13} /> {user.username} · {role === "admin" ? "Administrateur" : "Agent"}
            </div>
            <button onClick={onLogout} className="text-[#EFE8D6] opacity-70 hover:opacity-100" title="Se déconnecter">
              <LogOut size={16} />
            </button>
          </div>
        </div>
      </header>

      {/* Tabs */}
      <nav className="max-w-5xl mx-auto px-5 pt-4 flex gap-2 sans text-sm">
        {[
          { id: "scan", label: "Numériser", icon: ScanLine },
          { id: "docs", label: "Documents", icon: FileStack },
          ...(role === "admin" ? [{ id: "dash", label: "Tableau de bord", icon: LayoutDashboard }] : [])
        ].map(t => (
          <button
            key={t.id}
            onClick={() => setTab(t.id)}
            className={classNames("flex items-center gap-1.5 px-3.5 py-2 rounded-t-md border-b-2 transition-colors",
              tab === t.id ? "border-[#B68A2E] text-[#16261D] font-semibold" : "border-transparent text-[#6b5f43]")}
          >
            <t.icon size={15} /> {t.label}
          </button>
        ))}
      </nav>
      <div className="h-px max-w-5xl mx-auto" style={{ background: "#C9BC98" }} />

      <main className="max-w-5xl mx-auto px-5 py-6">
        {error && (
          <div className="sans flex items-start gap-2 text-sm bg-red-50 text-red-800 border border-red-200 rounded px-3 py-2 mb-4">
            <AlertTriangle size={14} className="mt-0.5 shrink-0" /> <span>{error}</span>
          </div>
        )}

        {/* SCAN TAB */}
        {tab === "scan" && (
          <div className="grid md:grid-cols-2 gap-6">
            <div>
              <h2 className="text-xl mb-1" style={{ color: "#16261D" }}>Numériser un document</h2>
              <p className="sans text-sm text-[#6b5f43] mb-4">Prends une photo ou importe un scan. L'IA propose les champs, tu les vérifies avant d'enregistrer.</p>

              <div
                onClick={() => fileInput.current?.click()}
                className="cursor-pointer border-2 border-dashed rounded-lg flex flex-col items-center justify-center gap-2 py-10 sans"
                style={{ borderColor: "#B68A2E", background: "#F5F0E1" }}
              >
                <Upload size={26} style={{ color: "#B68A2E" }} />
                <span className="text-sm text-[#16261D]">Importer une image du document</span>
                <span className="text-xs text-[#8a7d5c]">JPG, PNG — photo de téléphone acceptée</span>
                <input ref={fileInput} type="file" accept="image/*" className="hidden"
                  onChange={e => handleFile(e.target.files?.[0])} />
              </div>

              {preview && (
                <img src={preview.dataUrl} alt="aperçu" className="mt-4 rounded-md border w-full max-h-72 object-contain bg-white" style={{ borderColor: "#C9BC98" }} />
              )}
            </div>

            <div>
              <h2 className="text-xl mb-1" style={{ color: "#16261D" }}>Vérification</h2>
              <p className="sans text-sm text-[#6b5f43] mb-4">Contrôle les champs proposés avant mise à jour de la base.</p>

              {analyzing && (
                <div className="sans flex items-center gap-2 text-sm text-[#6b5f43] py-8 justify-center">
                  <Loader2 size={16} className="animate-spin" /> Analyse du document par l'IA…
                </div>
              )}

              {!analyzing && draft && (
                <div className="relative border rounded-md p-5 bg-white" style={{ borderColor: "#C9BC98" }}>
                  <span className={classNames("sans absolute -top-2.5 right-4 text-[10px] px-2 py-0.5 rounded-full",
                    draft.confiance === "haute" ? "bg-green-100 text-green-800" :
                    draft.confiance === "moyenne" ? "bg-amber-100 text-amber-800" : "bg-red-100 text-red-800")}>
                    Confiance {draft.confiance || "—"}
                  </span>

                  {duplicateOfDraft && (
                    <div className="sans flex items-start gap-2 text-xs bg-amber-50 text-amber-900 border border-amber-200 rounded px-3 py-2 mb-3">
                      <Copy size={14} className="mt-0.5 shrink-0" />
                      <span>Document similaire déjà archivé pour « {duplicateOfDraft.nom} ». Vérifie qu'il ne s'agit pas d'un doublon avant de valider.</span>
                    </div>
                  )}
                  {incompleteOfDraft && (
                    <div className="sans flex items-start gap-2 text-xs bg-red-50 text-red-900 border border-red-200 rounded px-3 py-2 mb-3">
                      <AlertTriangle size={14} className="mt-0.5 shrink-0" />
                      <span>Nom, date ou numéro d'acte manquant. Le document sera marqué « incomplet ».</span>
                    </div>
                  )}

                  <FieldRow label="Type de document">
                    <select value={draft.type_document} onChange={e => setDraft({ ...draft, type_document: e.target.value })} className="sans w-full border rounded px-2 py-1.5 text-sm" style={{ borderColor: "#C9BC98" }}>
                      {TYPES.map(t => <option key={t} value={t}>{t}</option>)}
                    </select>
                  </FieldRow>
                  <FieldRow label="Nom / dossier">
                    <input value={draft.nom} onChange={e => setDraft({ ...draft, nom: e.target.value })} className="sans w-full border rounded px-2 py-1.5 text-sm" style={{ borderColor: "#C9BC98" }} />
                  </FieldRow>
                  <div className="grid grid-cols-2 gap-3">
                    <FieldRow label="Date">
                      <input value={draft.date} onChange={e => setDraft({ ...draft, date: e.target.value })} placeholder="JJ/MM/AAAA" className="sans w-full border rounded px-2 py-1.5 text-sm" style={{ borderColor: "#C9BC98" }} />
                    </FieldRow>
                    <FieldRow label="N° acte / dossier">
                      <input value={draft.numero_acte} onChange={e => setDraft({ ...draft, numero_acte: e.target.value })} className="sans w-full border rounded px-2 py-1.5 text-sm mono" style={{ borderColor: "#C9BC98" }} />
                    </FieldRow>
                  </div>
                  <FieldRow label="Commune / administration">
                    <input value={draft.commune} onChange={e => setDraft({ ...draft, commune: e.target.value })} className="sans w-full border rounded px-2 py-1.5 text-sm" style={{ borderColor: "#C9BC98" }} />
                  </FieldRow>
                  <FieldRow label="Résumé">
                    <textarea value={draft.resume} onChange={e => setDraft({ ...draft, resume: e.target.value })} rows={2} className="sans w-full border rounded px-2 py-1.5 text-sm" style={{ borderColor: "#C9BC98" }} />
                  </FieldRow>

                  <button onClick={saveDoc} disabled={saved}
                    className="sans w-full mt-2 flex items-center justify-center gap-2 rounded-md py-2.5 text-sm font-semibold"
                    style={{ background: saved ? "#2f6f4f" : "#16261D", color: "#EFE8D6" }}>
                    {saved ? <><CheckCircle2 size={16} /> Enregistré dans les archives</> : <><ShieldCheck size={16} /> Valider et archiver</>}
                  </button>
                </div>
              )}

              {!analyzing && !draft && (
                <div className="sans text-sm text-[#8a7d5c] border rounded-md py-10 text-center" style={{ borderColor: "#C9BC98" }}>
                  En attente d'un document à analyser.
                </div>
              )}
            </div>
          </div>
        )}

        {/* DOCS TAB */}
        {tab === "docs" && (
          <div>
            <div className="flex items-center gap-2 mb-5 sticky top-[105px] z-10 bg-[#EFE8D6] py-1">
              <div className="flex-1 flex items-center gap-2 border rounded-full px-3.5 py-2 bg-white" style={{ borderColor: "#C9BC98" }}>
                <Search size={15} style={{ color: "#8a7d5c" }} />
                <input value={query} onChange={e => setQuery(e.target.value)} placeholder="Rechercher par nom, date, numéro d'acte, commune…"
                  className="sans flex-1 outline-none text-sm bg-transparent" />
                {query && <X size={14} className="cursor-pointer" style={{ color: "#8a7d5c" }} onClick={() => setQuery("")} />}
              </div>
              <span className="sans text-xs text-[#8a7d5c] whitespace-nowrap">{filtered.length} document{filtered.length > 1 ? "s" : ""}</span>
            </div>

            <div className="flex gap-2 mb-4 sans text-xs">
              {[
                { id: "tous", label: `Tous (${docs.length})` },
                { id: "incomplets", label: `Incomplets (${incompleteCount})` },
                { id: "doublons", label: `Doublons possibles (${duplicateCount})` },
              ].map(f => (
                <button key={f.id} onClick={() => setDocFilter(f.id)}
                  className="px-3 py-1 rounded-full border"
                  style={docFilter === f.id
                    ? { background: "#16261D", color: "#EFE8D6", borderColor: "#16261D" }
                    : { color: "#6b5f43", borderColor: "#C9BC98" }}>
                  {f.label}
                </button>
              ))}
            </div>

            {loadingStore && <p className="sans text-sm text-[#8a7d5c]">Chargement…</p>}
            {!loadingStore && filtered.length === 0 && (
              <p className="sans text-sm text-[#8a7d5c] text-center py-12">Aucun document pour ce filtre.</p>
            )}

            <div className="grid sm:grid-cols-2 gap-5 mt-2">
              {filtered.map(d => (
                <div key={d.id} onClick={() => setDetailId(d.id)}
                  className="relative card-tab bg-white border rounded-md p-4 mt-3 cursor-pointer hover:shadow-md transition-shadow" style={{ borderColor: "#C9BC98" }}>
                  <div className="flex items-center justify-between">
                    <div className="sans text-[10px] uppercase tracking-wide" style={{ color: "#B68A2E" }}>{d.type_document}</div>
                    <div className="flex gap-1">
                      {d.incomplet && <AlertTriangle size={13} className="text-red-500" title="Incomplet" />}
                      {d.doublon_possible && <Copy size={13} className="text-amber-600" title="Doublon possible" />}
                    </div>
                  </div>
                  <div className="text-base font-semibold" style={{ color: "#16261D" }}>
                    {d.anonymise ? "Nom anonymisé" : (d.nom || "Sans nom")}
                  </div>
                  <div className="sans text-xs text-[#6b5f43] mt-1 space-y-0.5">
                    {d.date && <div>Date : {d.date}</div>}
                    {d.numero_acte && <div className="mono">Réf : {d.numero_acte}</div>}
                    {d.commune && <div>Origine : {d.commune}</div>}
                  </div>
                  {d.resume && <p className="sans text-xs text-[#4a4433] mt-2 italic">« {d.resume} »</p>}
                </div>
              ))}
            </div>
          </div>
        )}

        {/* DASHBOARD TAB */}
        {tab === "dash" && role === "admin" && (
          <div>
            <h2 className="text-xl mb-4" style={{ color: "#16261D" }}>Tableau de bord</h2>
            <div className="grid sm:grid-cols-3 gap-4 mb-8">
              <StatCard label="Documents archivés" value={docs.length} />
              <StatCard label="Types distincts" value={statsByType.length} />
              <StatCard label="Dernier ajout" value={docs[0] ? new Date(docs[0].createdAt).toLocaleDateString("fr-FR") : "—"} small />
            </div>
            <div className="grid md:grid-cols-2 gap-6">
              <ChartBlock title="Répartition par type de document" data={statsByType} />
              <ChartBlock title="Documents ajoutés par année" data={statsByYear} />
            </div>
          </div>
        )}
      </main>

      {detailDoc && (
        <div className="fixed inset-0 z-30 flex items-center justify-center p-4" style={{ background: "rgba(22,38,29,0.55)" }} onClick={() => setDetailId(null)}>
          <div className="bg-white rounded-md max-w-md w-full p-5 relative" style={{ border: "1px solid #C9BC98" }} onClick={e => e.stopPropagation()}>
            <button onClick={() => setDetailId(null)} className="absolute top-3 right-3 text-[#8a7d5c]"><X size={18} /></button>
            <div className="sans text-[10px] uppercase tracking-wide" style={{ color: "#B68A2E" }}>{detailDoc.type_document}</div>
            <h3 className="text-xl font-semibold mb-2" style={{ color: "#16261D" }}>
              {detailDoc.anonymise ? "Nom anonymisé" : (detailDoc.nom || "Sans nom")}
            </h3>
            {detailDoc.thumb && <img src={detailDoc.thumb} className="rounded border mb-3 max-h-48 w-full object-contain bg-[#F5F0E1]" style={{ borderColor: "#C9BC98" }} />}
            <div className="sans text-sm text-[#4a4433] space-y-1 mb-3">
              {detailDoc.date && <div>Date : {detailDoc.date}</div>}
              {detailDoc.numero_acte && <div className="mono">Réf : {detailDoc.numero_acte}</div>}
              {detailDoc.commune && <div>Origine : {detailDoc.commune}</div>}
              <div>Vérifié par : {detailDoc.verifiedBy}</div>
              <div>Archivé le : {new Date(detailDoc.createdAt).toLocaleDateString("fr-FR")}</div>
            </div>
            {detailDoc.resume && <p className="sans text-sm italic text-[#4a4433] mb-4">« {detailDoc.resume} »</p>}
            {(detailDoc.incomplet || detailDoc.doublon_possible) && (
              <div className="sans flex items-start gap-2 text-xs bg-amber-50 text-amber-900 border border-amber-200 rounded px-3 py-2 mb-4">
                <Info size={14} className="mt-0.5 shrink-0" />
                <span>{detailDoc.incomplet ? "Document incomplet. " : ""}{detailDoc.doublon_possible ? "Doublon possible avec une autre entrée." : ""}</span>
              </div>
            )}
            {role === "admin" && (
              <div className="flex gap-2">
                <button onClick={() => toggleAnonymise(detailDoc.id)}
                  className="sans flex-1 flex items-center justify-center gap-1.5 text-xs border rounded-md py-2" style={{ borderColor: "#C9BC98", color: "#16261D" }}>
                  {detailDoc.anonymise ? <><Eye size={13} /> Lever l'anonymisation</> : <><EyeOff size={13} /> Anonymiser</>}
                </button>
                <button onClick={() => deleteDoc(detailDoc.id)}
                  className="sans flex-1 flex items-center justify-center gap-1.5 text-xs border rounded-md py-2 text-red-700" style={{ borderColor: "#f0c2c2" }}>
                  <Trash2 size={13} /> Supprimer
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      <footer className="sans text-center text-[11px] py-6" style={{ color: "#8a7d5c" }}>
        Cortex — base de données SQLite locale : server/data/cortex.db
      </footer>
    </div>
  );
}

function FieldRow({ label, children }) {
  return (
    <div className="mb-3">
      <label className="sans text-[11px] uppercase tracking-wide text-[#8a7d5c] block mb-1">{label}</label>
      {children}
    </div>
  );
}

function StatCard({ label, value, small }) {
  return (
    <div className="bg-white border rounded-md px-4 py-4" style={{ borderColor: "#C9BC98" }}>
      <div className={classNames("font-semibold", small ? "text-lg" : "text-2xl")} style={{ color: "#16261D" }}>{value}</div>
      <div className="sans text-xs text-[#8a7d5c] mt-1">{label}</div>
    </div>
  );
}

function ChartBlock({ title, data }) {
  return (
    <div className="bg-white border rounded-md p-4" style={{ borderColor: "#C9BC98" }}>
      <div className="sans text-sm mb-3 text-[#16261D] font-medium">{title}</div>
      {data.length === 0 ? (
        <p className="sans text-xs text-[#8a7d5c]">Pas encore de données.</p>
      ) : (
        <ResponsiveContainer width="100%" height={220}>
          <BarChart data={data} margin={{ left: -20 }}>
            <CartesianGrid stroke="#E4DAC0" vertical={false} />
            <XAxis dataKey="name" tick={{ fontSize: 10 }} interval={0} angle={-20} textAnchor="end" height={50} />
            <YAxis allowDecimals={false} tick={{ fontSize: 11 }} />
            <Tooltip />
            <Bar dataKey="value" fill="#B68A2E" radius={[3, 3, 0, 0]} />
          </BarChart>
        </ResponsiveContainer>
      )}
    </div>
  );
}
