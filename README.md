# Cortex

Plateforme d'archivage numérique intelligent pour les administrations (Gabon).
Scan → extraction automatique par IA (Claude) → vérification humaine → base de données recherchable → tableau de bord.

Projet en deux parties :
- **server/** — API Express : base de données **SQLite** (fichier unique, aucun serveur de BDD à installer), authentification par identifiant/mot de passe (JWT), et appel sécurisé à l'API Claude (ta clé ne quitte jamais le serveur).
- **client/** — Application React (Vite + Tailwind).

## 1. Prérequis

- [Node.js](https://nodejs.org) version 18 ou plus.
- Une clé API Anthropic : https://console.anthropic.com/settings/keys

## 2. Installation

Dans VS Code, ouvre un terminal à la racine du projet (`cortex-app/`) et lance :

```bash
npm run install:all
```

Cela installe les dépendances du serveur (Express, SQLite, JWT…), du client, et de l'outil qui les lance ensemble.
La base de données utilise le module SQLite intégré à Node.js (`node:sqlite`) — aucune compilation, aucune dépendance native, aucun besoin de Python ou d'outils de build.

## 3. Configuration

```bash
cp server/.env.example server/.env
```

Ouvre `server/.env` et renseigne :

```
ANTHROPIC_API_KEY=sk-ant-...
JWT_SECRET=une-longue-chaine-aleatoire-a-toi
PORT=3001
```

Ce fichier n'est jamais envoyé au client ni versionné (voir `.gitignore`).

## 4. Lancer le projet

Depuis la racine :

```bash
npm run dev
```

Cela démarre :
- le serveur API sur **http://localhost:3001** (crée automatiquement `server/data/cortex.db` au premier lancement)
- l'application web sur **http://localhost:5173**

Ouvre http://localhost:5173.

## 5. Connexion

Au premier démarrage, deux comptes sont créés automatiquement dans la base :

| Identifiant | Mot de passe | Rôle |
|---|---|---|
| `admin` | `admin123` | Administrateur |
| `agent` | `agent123` | Agent |

**Change ces mots de passe avant tout usage réel** (voir section 7). Ce sont des comptes de démonstration.

## 6. Utilisation

1. Onglet **Numériser** : importe une photo d'un document. L'IA propose les champs (type, nom, date, numéro d'acte, commune, résumé).
2. Vérifie/corrige, puis clique sur **Valider et archiver**.
3. Onglet **Documents** : recherche, filtre par documents incomplets ou doublons possibles, clique sur une fiche pour le détail.
4. Le profil **Administrateur** a en plus accès au tableau de bord, à l'anonymisation et à la suppression — ces actions sont aussi vérifiées côté serveur, pas seulement cachées côté écran.

## 7. Base de données et comptes

Les données vivent dans `server/data/cortex.db` (SQLite). Deux tables : `documents` et `users`.

Pour changer un mot de passe ou créer un nouveau compte, le plus simple pour l'instant est un petit script Node exécuté une fois (aucune interface d'administration des comptes n'existe encore) :

```js
// server/create-user.js — exemple, à exécuter avec: node server/create-user.js
import db from "./db.js";
import bcrypt from "bcryptjs";

db.prepare("INSERT INTO users (id, username, password_hash, role) VALUES (?,?,?,?)")
  .run("u_" + Date.now(), "nouveau_agent", bcrypt.hashSync("motdepasse", 10), "agent");
```

## 8. Prochaines étapes suggérées

- Écran d'administration des comptes utilisateurs (créer/désactiver un agent, changer un mot de passe) plutôt qu'un script.
- Migrer vers PostgreSQL si plusieurs administrations doivent utiliser le même serveur en production (SQLite convient très bien à un pilote ou un déploiement mono-site).
- Export PDF / impression des fiches.
- Déploiement : le serveur peut être hébergé sur un VPS ou un service comme Render/Railway (le fichier `.db` doit être sur un disque persistant) ; le client peut être buildé (`npm run build --prefix client`) et servi statiquement.
