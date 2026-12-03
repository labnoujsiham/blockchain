# CONTRAT DU PROJET

> **Règle d'or : ce fichier est la référence commune. On ne le modifie pas sans prévenir le groupe.**
> Toute modification : message dans le groupe, puis mise à jour de ce fichier (avec la date en bas).

Projet : application distribuée de vérification de certificats de diplôme, avec Hyperledger Fabric 2.5.16.

---

## 1. Cas d'usage

**Problème.** Un diplôme papier ou PDF peut être falsifié, et un employeur doit contacter l'université pour vérifier qu'un diplôme est authentique. C'est lent et ça dépend d'un seul acteur.

**Solution.** Les certificats sont enregistrés dans un registre partagé Hyperledger Fabric. L'université les émet, l'employeur les vérifie directement.

| Organisation | Rôle | Droits |
|---|---|---|
| **Org1** | Université (émetteur) | Créer un certificat, changer son statut (révoquer), consulter |
| **Org2** | Employeur (vérificateur) | Consulter et vérifier un certificat. **Ne peut rien créer ni modifier** |

**Pourquoi une blockchain permissionnée (Fabric) ?**
- Un certificat enregistré ne peut plus être modifié ou effacé en cachette : chaque changement est tracé dans un bloc.
- Aucun acteur seul ne contrôle le registre : une transaction doit être approuvée (endossée) par les deux organisations.
- Seules les organisations autorisées accèdent aux données (canal privé, identités vérifiées), ce qui convient à des données personnelles.
- Les règles métier (qui peut créer, qui peut révoquer) sont appliquées par le chaincode, identiques pour tous.

---

## 2. Noms fixes (à ne pas changer)

| Élément | Valeur |
|---|---|
| Version de Fabric | 2.5.16 (fabric-ca 1.5.17) |
| Canal | `mychannel` |
| Nom du chaincode | `certcc` |
| Langage du chaincode | JavaScript (Node.js) |
| Organisations (MSP) | `Org1MSP` (Université), `Org2MSP` (Employeur) |
| Peers | `peer0.org1.example.com` (port 7051), `peer0.org2.example.com` (port 9051) |
| Orderer | `orderer.example.com` (port 7050) |
| Langage de l'API | Node.js avec Express et `@hyperledger/fabric-gateway` |
| Port de l'API | `3000` |
| Environnement de travail | Ubuntu (WSL 2 sous Windows) |

---

## 3. Modèle de données (un actif : le certificat)

Le registre stocke un certificat par clé `ID`, au format JSON :

```json
{
  "docType": "certificate",
  "ID": "CERT-001",
  "etudiant": "Amina Benali",
  "diplome": "Licence en informatique",
  "mention": "Bien",
  "dateEmission": "2026-06-30",
  "emetteur": "Org1MSP",
  "statut": "VALIDE"
}
```

| Champ | Type | Obligatoire | Description |
|---|---|---|---|
| `docType` | string | auto | Toujours `"certificate"` (rempli par le chaincode) |
| `ID` | string | oui | Identifiant unique, format conseillé `CERT-001` |
| `etudiant` | string | oui | Nom complet de l'étudiant |
| `diplome` | string | oui | Intitulé du diplôme |
| `mention` | string | oui | `Passable`, `Assez bien`, `Bien` ou `Très bien` |
| `dateEmission` | string | oui | Date au format `AAAA-MM-JJ` |
| `emetteur` | string | auto | MSP de l'organisation qui crée le certificat (lu depuis l'identité de l'appelant, jamais envoyé par le client) |
| `statut` | string | auto | `VALIDE` à la création, puis `REVOQUE` si révoqué |

---

## 4. Fonctions du chaincode `certcc`

Toutes les valeurs passées au chaincode sont des **chaînes de caractères**. Les fonctions qui retournent des données renvoient du **JSON sous forme de texte**.

| Fonction | Paramètres (dans l'ordre) | Qui peut l'appeler | Type | Résultat |
|---|---|---|---|---|
| `CreateCertificate` | `id`, `etudiant`, `diplome`, `mention`, `dateEmission` | **Org1MSP seulement** | invoke (écrit) | le certificat créé (JSON) |
| `ReadCertificate` | `id` | Org1MSP et Org2MSP | query (lit) | le certificat (JSON) |
| `UpdateCertificateStatus` | `id`, `nouveauStatut` | **Org1MSP seulement** | invoke (écrit) | le certificat modifié (JSON) |
| `GetAllCertificates` | aucun | Org1MSP et Org2MSP | query (lit) | liste de certificats (tableau JSON) |

### Règles métier

1. **Création :** refusée si l'`ID` existe déjà, si un champ obligatoire est vide, si `mention` n'est pas dans la liste, ou si `dateEmission` n'a pas le format `AAAA-MM-JJ`. Le statut initial est `VALIDE`.
2. **Droits :** `CreateCertificate` et `UpdateCertificateStatus` ne sont autorisées qu'à `Org1MSP`. Le chaincode lit l'organisation de l'appelant avec son identité (MSP ID) ; il ne se fie jamais à un paramètre envoyé par le client.
3. **Mise à jour :** `nouveauStatut` doit valoir `REVOQUE`. Un certificat `REVOQUE` est définitif : il ne peut plus être modifié.
4. **Lecture :** `ReadCertificate` refuse un `ID` inconnu.

### Codes d'erreur (pour que P2 et P3 se comprennent)

Le chaincode lève ses erreurs avec un **préfixe fixe** dans le message. L'API s'en sert pour choisir le code HTTP.

| Préfixe du message | Signification | Code HTTP renvoyé par l'API |
|---|---|---|
| `INVALID:` | Paramètre manquant ou invalide, ou modification interdite (certificat déjà révoqué) | 400 |
| `FORBIDDEN:` | Organisation non autorisée pour cette action | 403 |
| `NOT_FOUND:` | Certificat inexistant | 404 |
| `ALREADY_EXISTS:` | `ID` déjà utilisé | 409 |

Exemple de message : `FORBIDDEN: seule Org1MSP peut créer un certificat`.

---

## 5. Routes de l'API REST

URL de base : `http://localhost:3000`. Format : JSON dans les deux sens.

**Choix de l'organisation :** l'en-tête `X-Org` est obligatoire, avec la valeur `Org1` ou `Org2`. L'API utilise alors l'identité de cette organisation pour parler à Fabric. Si l'en-tête est absent ou invalide, l'API répond 400.

| Méthode | URL | Corps de la requête | Réponse en cas de succès |
|---|---|---|---|
| `POST` | `/certificates` | `{ "id", "etudiant", "diplome", "mention", "dateEmission" }` | `201` + le certificat créé |
| `GET` | `/certificates/:id` | aucun | `200` + le certificat |
| `PUT` | `/certificates/:id/status` | `{ "statut": "REVOQUE" }` | `200` + le certificat modifié |
| `GET` | `/certificates` | aucun | `200` + tableau de certificats |

**Correspondance route / chaincode :**

| Route | Fonction du chaincode | Méthode Gateway |
|---|---|---|
| `POST /certificates` | `CreateCertificate` | `submitTransaction` |
| `GET /certificates/:id` | `ReadCertificate` | `evaluateTransaction` |
| `PUT /certificates/:id/status` | `UpdateCertificateStatus` | `submitTransaction` |
| `GET /certificates` | `GetAllCertificates` | `evaluateTransaction` |

**Erreurs :** corps `{ "erreur": "message lisible" }` avec les codes `400`, `403`, `404`, `409` du tableau de la section 4, et `500` pour toute autre erreur.

**Exemple :**
```
POST http://localhost:3000/certificates
X-Org: Org1
Content-Type: application/json

{ "id": "CERT-001", "etudiant": "Amina Benali", "diplome": "Licence en informatique",
  "mention": "Bien", "dateEmission": "2026-06-30" }
```

---

## 6. Structure du dépôt Git

```
.
├── CONTRAT.md        contrat commun (ce fichier)
├── README.md         installation et lancement
├── network/          P1 : scripts du réseau (deploy.sh, env-org.sh)
├── chaincode/
│   └── certcc/       P2 : chaincode (package.json, index.js, lib/, tests)
├── api/              P3 : API Express + Fabric Gateway
├── client/           P4 : interface web
└── docs/             tous : document de conception, captures, preuves
```

- Chacun ne modifie que **son propre dossier**.
- Une branche par personne : `feature/network`, `feature/chaincode`, `feature/api`, `feature/client`. Merge régulier vers `main`.
- Le dossier `fabric-samples/` n'est **pas** dans le dépôt (très lourd, il est dans `.gitignore`). Chacun l'installe sur son PC (voir `README.md`).

---

## 7. Identités et certificats (pour l'API de P3)

Le réseau est lancé **sur le PC de chacun** avec `network/deploy.sh`. Les certificats sont **régénérés à chaque démarrage** du réseau : on ne les copie donc jamais dans le dépôt ni dans un message. L'API lit les certificats du réseau **local** de la personne qui la lance, à partir d'un chemin de base configurable.

Chemin de base du réseau (variable d'environnement `FABRIC_SAMPLES`, par défaut `~/projet_blockchain/fabric-samples`) :

```
<FABRIC_SAMPLES>/test-network/organizations/peerOrganizations/org1.example.com/
```

| Élément | Org1 | Org2 |
|---|---|---|
| Dossier de base | `.../org1.example.com` | `.../org2.example.com` |
| Certificat utilisateur | `users/User1@org1.example.com/msp/signcerts/` (un fichier `.pem`) | `users/User1@org2.example.com/msp/signcerts/` |
| Clé privée | `users/User1@org1.example.com/msp/keystore/` (un fichier) | `users/User1@org2.example.com/msp/keystore/` |
| Certificat TLS du peer | `peers/peer0.org1.example.com/tls/ca.crt` | `peers/peer0.org2.example.com/tls/ca.crt` |
| Adresse du peer | `localhost:7051` | `localhost:9051` |
| Nom d'hôte du peer (TLS) | `peer0.org1.example.com` | `peer0.org2.example.com` |
| MSP ID | `Org1MSP` | `Org2MSP` |

Modèle de référence pour P3 : `fabric-samples/asset-transfer-basic/application-gateway-typescript`.

**P3 lance l'API dans Ubuntu** (par exemple avec VS Code et l'extension WSL), pour accéder directement à ces fichiers.

---

## 8. Scénarios de test communs (preuves de fonctionnement)

| N° | Scénario | Résultat attendu |
|---|---|---|
| 1 | Org1 crée `CERT-001` | Succès, statut `VALIDE`, `emetteur` = `Org1MSP` |
| 2 | Org1 consulte `CERT-001` | Le certificat s'affiche |
| 3 | **Org2 consulte `CERT-001`** | Le même certificat (preuve du registre partagé) |
| 4 | Org1 révoque `CERT-001`, puis Org2 le consulte | Org2 voit `statut = REVOQUE` |
| 5 | **Org2 tente de créer un certificat** | Refusé (`FORBIDDEN`, HTTP 403) |
| 6 | Org1 crée un second certificat avec le même `ID` | Refusé (`ALREADY_EXISTS`, HTTP 409) |
| 7 | Consulter un `ID` inexistant | Refusé (`NOT_FOUND`, HTTP 404) |

---

## 9. Validation par l'équipe

Chacun coche sa partie après relecture, puis le contrat est figé.

- [ ] **P1** : sections 1, 2, 6, 7
- [ ] **P2** : sections 3 et 4 (modèle de données, fonctions, règles, codes d'erreur)
- [ ] **P3** : sections 5 et 7 (routes, correspondance avec le chaincode, certificats)
- [ ] **P4** : sections 1, 5 et 8 (cas d'usage, routes, scénarios)

Dernière mise à jour : 3 décembre 2026