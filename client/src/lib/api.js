let authToken = typeof window !== "undefined" ? localStorage.getItem("cortex_token") : null;

function authHeaders() {
  return authToken ? { Authorization: `Bearer ${authToken}` } : {};
}

export function setToken(token) {
  authToken = token;
  if (token) localStorage.setItem("cortex_token", token);
  else localStorage.removeItem("cortex_token");
}

export function getToken() {
  return authToken;
}

export async function login(username, password) {
  const res = await fetch("/api/auth/login", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ username, password }),
  });
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new Error(body.error || "Connexion impossible");
  }
  const data = await res.json();
  setToken(data.token);
  return data; // { token, username, role }
}

export function logout() {
  setToken(null);
}

export async function fetchMe() {
  const res = await fetch("/api/auth/me", { headers: authHeaders() });
  if (!res.ok) throw new Error("Session expirée");
  return res.json(); // { username, role }
}

export async function fetchDocuments() {
  const res = await fetch("/api/documents", { headers: authHeaders() });
  if (!res.ok) throw new Error("Impossible de charger les documents");
  return res.json();
}

export async function createDocument(payload) {
  const res = await fetch("/api/documents", {
    method: "POST",
    headers: { "Content-Type": "application/json", ...authHeaders() },
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new Error(body.error || "Impossible d'enregistrer le document");
  }
  return res.json();
}

export async function patchDocument(id, payload) {
  const res = await fetch(`/api/documents/${id}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json", ...authHeaders() },
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new Error(body.error || "Impossible de mettre à jour le document");
  }
  return res.json();
}

export async function deleteDocument(id) {
  const res = await fetch(`/api/documents/${id}`, { method: "DELETE", headers: authHeaders() });
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new Error(body.error || "Impossible de supprimer le document");
  }
  return res.json();
}

export async function analyzeImage(base64) {
  const res = await fetch("/api/analyze", {
    method: "POST",
    headers: { "Content-Type": "application/json", ...authHeaders() },
    body: JSON.stringify({ base64 }),
  });
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new Error(body.error || "Échec de l'analyse IA");
  }
  return res.json();
}
