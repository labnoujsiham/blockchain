# API REST - Vérification de certificats

API REST pour l'application de vérification de certificats de diplôme avec Hyperledger Fabric.

## Installation

```bash
npm install
```

## Démarrage

### Mode données factices (pour développement de l'interface)

```bash
npm start
```

Ce mode utilise des données en mémoire pour permettre à P4 de développer l'interface sans attendre le chaincode.

### Mode Fabric (réseau réel)

```bash
npm run start:fabric
```

Ce mode se connecte au vrai réseau Fabric. Le réseau doit être démarré avec `./network/deploy.sh` avant de lancer l'API.

## Configuration

Variables d'environnement :
- `MODE` : `dummy` (défaut) ou `fabric`
- `FABRIC_SAMPLES` : chemin vers fabric-samples (défaut : `~/projet_blockchain/fabric-samples`)

## Routes

Toutes les routes nécessitent l'en-tête `X-Org` avec la valeur `Org1` ou `Org2`.

### POST /certificates

Créer un nouveau certificat (Org1 uniquement).

**En-têtes :**
```
X-Org: Org1
Content-Type: application/json
```

**Corps :**
```json
{
  "id": "CERT-001",
  "etudiant": "Amina Benali",
  "diplome": "Licence en informatique",
  "mention": "Bien",
  "dateEmission": "2026-06-30"
}
```

**Réponse (201) :**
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

**Erreurs :**
- `400` : Paramètres invalides
- `403` : Org2 tente de créer
- `409` : ID déjà utilisé

### GET /certificates/:id

Lire un certificat.

**En-têtes :**
```
X-Org: Org1 ou Org2
```

**Réponse (200) :**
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

**Erreurs :**
- `404` : Certificat introuvable

### PUT /certificates/:id/status

Mettre à jour le statut d'un certificat (Org1 uniquement).

**En-têtes :**
```
X-Org: Org1
Content-Type: application/json
```

**Corps :**
```json
{
  "statut": "REVOQUE"
}
```

**Réponse (200) :**
```json
{
  "docType": "certificate",
  "ID": "CERT-001",
  "etudiant": "Amina Benali",
  "diplome": "Licence en informatique",
  "mention": "Bien",
  "dateEmission": "2026-06-30",
  "emetteur": "Org1MSP",
  "statut": "REVOQUE"
}
```

**Erreurs :**
- `400` : Paramètres invalides ou déjà révoqué
- `403` : Org2 tente de modifier
- `404` : Certificat introuvable

### GET /certificates

Lister tous les certificats.

**En-têtes :**
```
X-Org: Org1 ou Org2
```

**Réponse (200) :**
```json
[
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
]
```

## Exemples avec cURL

### Créer un certificat (Org1)
```bash
curl -X POST http://localhost:3000/certificates \
  -H "X-Org: Org1" \
  -H "Content-Type: application/json" \
  -d '{"id":"CERT-001","etudiant":"Amina Benali","diplome":"Licence en informatique","mention":"Bien","dateEmission":"2026-06-30"}'
```

### Lire un certificat (Org2)
```bash
curl -H "X-Org: Org2" http://localhost:3000/certificates/CERT-001
```

### Révoquer un certificat (Org1)
```bash
curl -X PUT http://localhost:3000/certificates/CERT-001/status \
  -H "X-Org: Org1" \
  -H "Content-Type: application/json" \
  -d '{"statut":"REVOQUE"}'
```

### Lister tous les certificats
```bash
curl -H "X-Org: Org1" http://localhost:3000/certificates
```

## Tests avec Postman

Importer les routes dans Postman et tester avec les en-têtes appropriés. Les scénarios de test sont définis dans CONTRAT.md section 8.
