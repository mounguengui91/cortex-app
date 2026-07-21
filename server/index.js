import express from "express";
import cors from "cors";
import dotenv from "dotenv";
import bcrypt from "bcryptjs";
import db from "./db.js";
import { signToken, authMiddleware, requireAdmin } from "./auth.js";

dotenv.config();

const TYPES = [
  "Acte de naissance",
  "Acte de mariage",
  "Jugement",
  "Titre foncier",
  "Dossier médical",
  "Correspondance administrative",
  "Autre",
];

const app = express();
app.use(cors());
app.use(express.json({ limit: "15mb" }));

function rowToDoc(row) {
  return {
    id: row.id,
    type_document: row.type_document,
    nom: row.nom,
    date: row.date,
    numero_acte: row.numero_acte,
    commune: row.commune,
    resume: row.resume,
    thumb: row.thumb,
    incomplet: !!row.incomplet,
    doublon_possible: !!row.doublon_possible,
    anonymise: !!row.anonymise,
    verifiedBy: row.verified_by,
    createdAt: row.created_at,
  };
}

function isIncomplete(d) {
  return !d.nom?.trim() || !d.date?.trim() || !d.numero_acte?.trim();
}

function findPossibleDuplicate(candidate, docs) {
  if (!candidate.nom?.trim()) return null;
  return (
    docs.find(
      (d) =>
        d.type_document === candidate.type_document &&
        d.nom.trim().toLowerCase() === candidate.nom.trim().toLowerCase() &&
        (candidate.numero_acte ? d.numero_acte === candidate.numero_acte : true)
    ) || null
  );
}

// ---- Auth ----

app.post("/api/auth/login", (req, res) => {
  const { username, password } = req.body || {};
  if (!username || !password) return res.status(400).json({ error: "Identifiant et mot de passe requis" });

  const user = db.prepare("SELECT * FROM users WHERE username = ?").get(username);
  if (!user || !bcrypt.compareSync(password, user.password_hash)) {
    return res.status(401).json({ error: "Identifiants incorrects" });
  }
  const token = signToken(user);
  res.json({ token, username: user.username, role: user.role });
});

app.get("/api/auth/me", authMiddleware, (req, res) => {
  res.json({ username: req.user.username, role: req.user.role });
});

// ---- Documents CRUD (SQLite) ----

app.get("/api/documents", authMiddleware, (req, res) => {
  const rows = db.prepare("SELECT * FROM documents ORDER BY created_at DESC").all();
  res.json(rows.map(rowToDoc));
});

app.post("/api/documents", authMiddleware, (req, res) => {
  const candidate = req.body || {};
  const existing = db.prepare("SELECT * FROM documents").all().map(rowToDoc);

  const entry = {
    id: Date.now().toString(36),
    type_document: candidate.type_document || "Autre",
    nom: candidate.nom || "",
    date: candidate.date || "",
    numero_acte: candidate.numero_acte || "",
    commune: candidate.commune || "",
    resume: candidate.resume || "",
    thumb: candidate.thumb || null,
    incomplet: isIncomplete(candidate) ? 1 : 0,
    doublon_possible: findPossibleDuplicate(candidate, existing) ? 1 : 0,
    anonymise: 0,
    verified_by: req.user.username,
    created_at: new Date().toISOString(),
  };

  db.prepare(
    `INSERT INTO documents
      (id, type_document, nom, date, numero_acte, commune, resume, thumb, incomplet, doublon_possible, anonymise, verified_by, created_at)
     VALUES
      (@id, @type_document, @nom, @date, @numero_acte, @commune, @resume, @thumb, @incomplet, @doublon_possible, @anonymise, @verified_by, @created_at)`
  ).run(entry);

  res.status(201).json(rowToDoc(entry));
});

// Only admins can anonymise or lift anonymisation.
app.patch("/api/documents/:id", authMiddleware, requireAdmin, (req, res) => {
  const row = db.prepare("SELECT * FROM documents WHERE id = ?").get(req.params.id);
  if (!row) return res.status(404).json({ error: "Document introuvable" });

  const anonymise = req.body?.anonymise ? 1 : 0;
  db.prepare("UPDATE documents SET anonymise = ? WHERE id = ?").run(anonymise, req.params.id);
  const updated = db.prepare("SELECT * FROM documents WHERE id = ?").get(req.params.id);
  res.json(rowToDoc(updated));
});

// Only admins can delete.
app.delete("/api/documents/:id", authMiddleware, requireAdmin, (req, res) => {
  db.prepare("DELETE FROM documents WHERE id = ?").run(req.params.id);
  res.json({ ok: true });
});

// ---- AI extraction (Claude vision) ----

app.post("/api/analyze", authMiddleware, async (req, res) => {
  const { base64 } = req.body || {};
  if (!base64) return res.status(400).json({ error: "Image manquante" });
  if (!process.env.ANTHROPIC_API_KEY) {
    return res.status(500).json({ error: "ANTHROPIC_API_KEY n'est pas définie côté serveur (fichier server/.env)" });
  }

  const prompt = `Tu es un système d'archivage administratif. Regarde ce document scanné et extrait les informations suivantes au format JSON STRICT, sans texte autour, sans balises markdown :
{
  "type_document": "un des types suivants : ${TYPES.join(", ")}",
  "nom": "nom principal de la personne concernée, ou du dossier",
  "date": "date au format JJ/MM/AAAA si visible, sinon chaîne vide",
  "numero_acte": "numéro d'acte, de dossier ou de référence si visible, sinon chaîne vide",
  "commune": "commune, ville ou administration d'origine si visible, sinon chaîne vide",
  "resume": "résumé en une phrase du contenu du document",
  "confiance": "haute, moyenne ou basse, selon la lisibilité du document"
}`;

  try {
    const response = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-api-key": process.env.ANTHROPIC_API_KEY,
        "anthropic-version": "2023-06-01",
      },
      body: JSON.stringify({
        model: "claude-sonnet-5",
        max_tokens: 1000,
        messages: [
          {
            role: "user",
            content: [
              { type: "image", source: { type: "base64", media_type: "image/jpeg", data: base64 } },
              { type: "text", text: prompt },
            ],
          },
        ],
      }),
    });

    if (!response.ok) {
      const errText = await response.text();
      console.error("Anthropic API error:", errText);
      return res.status(502).json({ error: "Erreur de l'API Claude", detail: errText });
    }

    const data = await response.json();
    const textBlock = (data.content || []).find((b) => b.type === "text");
    const raw = textBlock ? textBlock.text : "{}";
    const cleaned = raw.replace(/```json|```/g, "").trim();

    let fields;
    try {
      fields = JSON.parse(cleaned);
    } catch {
      fields = {
        type_document: "Autre",
        nom: "",
        date: "",
        numero_acte: "",
        commune: "",
        resume: "Extraction impossible, veuillez saisir manuellement.",
        confiance: "basse",
      };
    }
    res.json(fields);
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: "Erreur lors de l'appel à l'API Claude" });
  }
});

const PORT = process.env.PORT || 3001;
app.listen(PORT, () => {
  console.log(`Cortex API démarrée sur http://localhost:${PORT}`);
});
