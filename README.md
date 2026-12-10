# Vérification de certificats de diplôme avec Hyperledger Fabric

Application distribuée (équipe de 4 personnes : **P1** réseau, **P2** chaincode, **P3** API, **P4** interface) où une **université (`Org1`)** émet des certificats de diplôme et un **employeur (`Org2`)** les vérifie, dans un registre partagé **Hyperledger Fabric 2.5.16**.

---

## 1. Problème traité et choix de Hyperledger Fabric

### Problème et solution
Un diplôme papier ou PDF peut être falsifié. Pour vérifier son authenticité, un employeur doit contacter l'université, ce qui est lent et dépend d'un seul acteur.

Avec cette application, les certificats sont enregistrés dans un registre partagé Hyperledger Fabric : **l'université émet les certificats, l'employeur les vérifie directement**, sans intermédiaire.

### Pourquoi Hyperledger Fabric ?
- **Traçabilité :** un certificat enregistré ne peut pas être modifié ou effacé en cachette ; chaque action (création, révocation) est une transaction inscrite dans un bloc.
- **Pas d'acteur unique :** une transaction d'écriture doit être approuvée (endossée) par les deux organisations avant d'être validée. Aucune ne contrôle seule le registre.
- **Accès restreint :** Fabric est une blockchain permissionnée ; seules les organisations identifiées participent au canal (`mychannel`), ce qui convient à des données personnelles (nom, diplôme).
- **Règles métier communes :** les droits (qui peut créer ou révoquer) sont appliqués par le chaincode, de la même façon pour tous.

### Acteurs et cas d'usage

| Organisation | Rôle | Droits |
|---|---|---|
| **Org1 (`Org1MSP`)** | Université (émetteur) | Créer un certificat, le révoquer, consulter |
| **Org2 (`Org2MSP`)** | Employeur (vérificateur) | Consulter et vérifier. **Ne peut rien créer ni modifier** |

1. L'université émet un certificat pour un étudiant.
2. L'employeur vérifie ce certificat depuis son propre nœud et voit les mêmes données.
3. L'université révoque un certificat (erreur, fraude) ; l'employeur voit immédiatement le nouveau statut `REVOQUE`.
4. L'employeur essaie d'émettre ou de modifier un certificat : le chaincode refuse (`403 FORBIDDEN`).

---

## 2. Architecture et structure du dépôt

```text
Interface web (client/)  ──►  API REST (api/)  ──►  Fabric Gateway  ──►  Chaincode certcc
       P4                         P3                                         P2
                                    │
                                    ▼
       Réseau Fabric (network/) : peer0.org1 (7051), peer0.org2 (9051),
                                   orderer (7050), canal mychannel          P1
```

```text
.
├── README.md                          Ce document (contrat technique, conception, installation, API, preuves)
├── documents/                         Rapports, présentations et guides de soutenance
└── projet-certificats/                Code source du projet
    ├── run_scenarios.sh               Script de test automatisé des scénarios
    ├── network/                       P1 : scripts du réseau (deploy.sh, env-org.sh, status.sh)
    ├── chaincode/certcc/              P2 : contrat intelligent JavaScript (index.js, lib/certcc.js)
    ├── api/                           P3 : API REST Node.js (server.js, fabric.js, fabric_docs/)
    └── client/                        P4 : interface web (index.html)
```

- **Branches Git par partie :** `feature/network`, `feature/chaincode`, `feature/api`, `feature/client` (mergées vers `main`).
- Le dossier `fabric-samples/` n'est **pas** dans le dépôt (exclu via `.gitignore`).

### Paramètres fixes du projet

| Élément | Valeur |
|---|---|
| Version de Fabric | `2.5.16` (`fabric-ca 1.5.17`) |
| Canal | `mychannel` |
| Nom du chaincode | `certcc` (JavaScript / Node.js) |
| Organisations (MSP) | `Org1MSP` (Université), `Org2MSP` (Employeur) |
| Peers | `peer0.org1.example.com` (`7051`), `peer0.org2.example.com` (`9051`) |
| Orderer | `orderer.example.com` (`7050`) |
| API REST | Node.js + Express + `@hyperledger/fabric-gateway` (port `3000`) |
| Environnement | Ubuntu (WSL 2 sous Windows) |

---

## 3. Composants techniques

### 3.1 Réseau Fabric (P1)

| Composant | Nom | Port | Rôle |
|---|---|---|---|
| Peer Org1 | `peer0.org1.example.com` | 7051 | Héberge le registre, exécute le chaincode, endosse et valide (université) |
| Peer Org2 | `peer0.org2.example.com` | 9051 | Idem pour l'employeur |
| Orderer | `orderer.example.com` | 7050 | Ordonne les transactions et les regroupe en blocs |
| Canal | `mychannel` | — | Espace privé et registre partagé par Org1 et Org2 |
| Chaincode | `certcc` (JavaScript) | — | Logique métier déployée sur le canal |

**Flux d'une transaction d'écriture** (création ou révocation) :
1. L'interface envoie la requête à l'API avec l'en-tête `X-Org`.
2. L'API se connecte avec l'identité de l'organisation (certificat, clé privée) et propose la transaction.
3. Les peers des deux organisations exécutent le chaincode et l'endossent (politique d'approbation).
4. L'orderer ordonne la transaction et l'inclut dans un bloc.
5. Les peers valident le bloc et mettent à jour leur registre.
6. L'API renvoie le résultat à l'interface.

Une lecture (`GET`) n'a pas besoin d'ordonnancement : elle interroge directement le peer de l'organisation (`evaluateTransaction`).

### 3.2 Chaincode `certcc` et modèle de données (P2)

Un seul type d'actif : le certificat, stocké sous la clé `ID` au format JSON :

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

| Champ | Type | Origine | Description |
|---|---|---|---|
| `docType` | texte | automatique | Toujours `certificate` |
| `ID` | texte | client | Identifiant unique (ex. `CERT-001`) |
| `etudiant` | texte | client | Nom complet |
| `diplome` | texte | client | Intitulé du diplôme |
| `mention` | texte | client | `Passable`, `Assez bien`, `Bien`, `Très bien` |
| `dateEmission` | texte | client | Format `AAAA-MM-JJ` |
| `emetteur` | texte | automatique | MSP de l'appelant, lu par le chaincode (jamais envoyé par le client) |
| `statut` | texte | automatique | `VALIDE` à la création, puis `REVOQUE` |

Toutes les valeurs passées au chaincode sont des **chaînes de caractères** :

| Fonction | Paramètres (dans l'ordre) | Qui peut l'appeler | Type | Rôle |
|---|---|---|---|---|
| `CreateCertificate` | `id`, `etudiant`, `diplome`, `mention`, `dateEmission` | `Org1MSP` seulement | écriture | Crée un certificat `VALIDE` |
| `ReadCertificate` | `id` | `Org1MSP` et `Org2MSP` | lecture | Lit un certificat |
| `UpdateCertificateStatus` | `id`, `nouveauStatut` | `Org1MSP` seulement | écriture | Passe le statut à `REVOQUE` |
| `GetAllCertificates` | aucun | `Org1MSP` et `Org2MSP` | lecture | Liste les certificats |

**Règles métier :**
1. Création refusée si l'ID existe déjà, si un champ est vide, si `mention` n'est pas dans la liste ou si `dateEmission` n'est pas une date valide au format `AAAA-MM-JJ`.
2. Seule `Org1MSP` peut créer ou modifier. Le chaincode lit l'identité de l'appelant (`ctx.clientIdentity.getMSPID()`), sans jamais faire confiance à un paramètre du client.
3. Seul le statut `REVOQUE` est accepté. Un certificat révoqué est définitif.
4. La lecture d'un ID inconnu est refusée.

### 3.3 API REST et intégration Fabric (P3)

La partie P3 relie le réseau Hyperledger Fabric (canal `mychannel`, chaincode `certcc`) à l'interface web (P4). Elle expose une API REST en **Node.js + Express 5** utilisant le SDK officiel `@hyperledger/fabric-gateway`.

Chaque requête indique l'organisation qui agit via l'en-tête `X-Org` (`Org1` ou `Org2`). L'API charge alors l'identité correspondante (certificat, clé privée, peer) pour communiquer avec Fabric en gRPC/TLS.

```text
projet-certificats/api/
├── fabric.js        Connexion gRPC/TLS, identités Org1 et Org2, Gateway Fabric
├── server.js        Serveur Express, routes REST, vérification de X-Org, gestion des erreurs
├── package.json     Dépendances (@hyperledger/fabric-gateway, @grpc/grpc-js, express, cors)
└── fabric_docs/     Captures d'écran des tests sur le réseau réel
```

#### Routes de l'API

| Méthode | URL | Corps de la requête | Qui peut l'appeler | Fonction du chaincode | Méthode Gateway | Codes HTTP |
|---|---|---|---|---|---|---|
| `POST` | `/certificates` | `{ "id", "etudiant", "diplome", "mention", "dateEmission" }` | Org1 seulement | `CreateCertificate` | `submitTransaction` | 201, 400, 403, 409 |
| `GET` | `/certificates/:id` | aucun | Org1 et Org2 | `ReadCertificate` | `evaluateTransaction` | 200, 404 |
| `PUT` | `/certificates/:id/status` | `{ "statut": "REVOQUE" }` | Org1 seulement | `UpdateCertificateStatus` | `submitTransaction` | 200, 400, 403, 404 |
| `GET` | `/certificates` | aucun | Org1 et Org2 | `GetAllCertificates` | `evaluateTransaction` | 200 |

#### Identités et certificats (Fabric Gateway)

Les certificats sont régénérés à chaque démarrage du réseau et ne sont jamais versionnés dans Git. L'API les lit depuis `FABRIC_SAMPLES` (par défaut `~/projet_blockchain/fabric-samples/test-network/organizations/peerOrganizations/`) :

| Élément | Org1 | Org2 |
|---|---|---|
| Dossier de base | `.../org1.example.com` | `.../org2.example.com` |
| Certificat utilisateur | `users/User1@org1.example.com/msp/signcerts/` (`.pem`) | `users/User1@org2.example.com/msp/signcerts/` (`.pem`) |
| Clé privée | `users/User1@org1.example.com/msp/keystore/` | `users/User1@org2.example.com/msp/keystore/` |
| Certificat TLS du peer | `peers/peer0.org1.example.com/tls/ca.crt` | `peers/peer0.org2.example.com/tls/ca.crt` |
| Adresse du peer | `localhost:7051` | `localhost:9051` |
| Nom d'hôte TLS | `peer0.org1.example.com` | `peer0.org2.example.com` |
| MSP ID | `Org1MSP` | `Org2MSP` |

#### Gestion des erreurs

Le chaincode préfixe ses messages d'erreur (ex. `FORBIDDEN: seule Org1MSP peut créer un certificat`). L'API extrait ce préfixe et renvoie le code HTTP correspondant avec un corps `{ "erreur": "message" }`. Un en-tête `X-Org` absent ou invalide renvoie aussi `400`.

| Préfixe du chaincode | Signification | Code HTTP |
|---|---|---|
| `INVALID:` | Paramètre invalide, certificat déjà révoqué | 400 |
| `FORBIDDEN:` | Organisation non autorisée | 403 |
| `NOT_FOUND:` | Certificat inexistant | 404 |
| `ALREADY_EXISTS:` | ID déjà utilisé | 409 |
| autre erreur | Erreur interne | 500 |

### 3.4 Interface web (P4)

Fichier unique `projet-certificats/client/index.html`, sans dépendance. Elle appelle l'API sur `http://localhost:3000` (adresse modifiable dans la page).

| Élément | Rôle |
|---|---|
| Sélecteur Université (`Org1`) / Employeur (`Org2`) | Choisit la valeur de `X-Org` ; changer d'organisation recharge la liste et relit le certificat affiché |
| Vérifier un certificat | `GET /certificates/:id` ; affiche le certificat, un cachet `VALIDE` ou `RÉVOQUÉ` et un verdict |
| Émettre un certificat | `POST /certificates` ; le formulaire reste actif pour Org2 afin de démontrer le refus du chaincode (`403`) |
| Révoquer | `PUT /certificates/:id/status` avec confirmation en deux clics |
| Liste du registre | `GET /certificates` |
| Journal des requêtes | Chaque appel avec organisation, méthode, URL, code HTTP et message |

---

## 4. Prérequis et installation

| Outil | Rôle |
|---|---|
| Windows 11 avec **WSL 2 (Ubuntu)**, Linux ou macOS | Les scripts Fabric sont faits pour Linux |
| **Docker Desktop** (ou Docker + Docker Compose sous Linux) | Fait tourner les nœuds du réseau |
| Git, cURL, jq | Téléchargements et lecture de JSON |
| Node.js (version 18+ / LTS) | Chaincode, API, interface |

> **Windows :** n'utilisez pas Git Bash ni PowerShell pour lancer le réseau. Les programmes Fabric Windows (`.exe`) peuvent être bloqués par **Smart App Control**. Tout se fait dans **Ubuntu (WSL 2)**.

### 4.1 Windows : installer WSL et Ubuntu

Dans **PowerShell** :
```powershell
wsl --install -d Ubuntu
```
Redémarrez le PC si demandé, puis créez un nom d'utilisateur et un mot de passe dans Ubuntu.

### 4.2 Activer Docker dans Ubuntu

1. Lancez **Docker Desktop** et attendez « Engine running ».
2. **Settings → Resources → WSL integration** : activez **Ubuntu**, puis **Apply & restart**.
3. Si besoin, dans PowerShell : `wsl --set-default Ubuntu`, puis `wsl --shutdown`.
4. Dans Ubuntu, vérifiez avec `docker ps` (un tableau vide signifie que Docker fonctionne).

### 4.3 Installer les outils et Fabric 2.5.16 (dans Ubuntu)

```bash
sudo apt update && sudo apt install -y curl git jq
mkdir -p ~/projet_blockchain && cd ~/projet_blockchain
curl -sSLO https://raw.githubusercontent.com/hyperledger/fabric/main/scripts/install-fabric.sh
chmod +x install-fabric.sh
./install-fabric.sh --fabric-version 2.5.16 docker binary samples
```

Vérification :
```bash
~/projet_blockchain/fabric-samples/bin/peer version
```
Elle doit afficher `Version: v2.5.16`.

> **Important :** travaillez toujours dans le dossier Linux (`~/projet_blockchain`), jamais sous `/mnt/c/...`.

### 4.4 Récupérer le projet

```bash
cd ~/projet_blockchain
git clone <URL-DU-DEPOT> <nom-du-depot>
cd <nom-du-depot>/projet-certificats
chmod +x network/*.sh
```

Si Git vous prévient de fins de ligne Windows (`\r`) dans les scripts :
```bash
git config --global core.autocrlf false
sed -i 's/\r$//' network/*.sh
```

---

## 5. Lancement du projet

### Ordre de démarrage complet
1. Démarrer **Docker Desktop**.
2. Lancer le réseau Fabric et déployer le chaincode `certcc` (depuis `projet-certificats/`) :
   ```bash
   ./network/deploy.sh
   ```
   Vérifier avec `docker ps` : vous devez voir **3 conteneurs** (`peer0.org1.example.com`, `peer0.org2.example.com`, `orderer.example.com`).
   *(Variables modifiables : `FABRIC_SAMPLES`, `CC_NAME`, `CC_PATH`, `CC_LANG`. Pour arrêter : `cd ~/projet_blockchain/fabric-samples/test-network && ./network.sh down`.)*
3. Lancer l'API REST :
   ```bash
   cd projet-certificats/api
   npm install
   MODE=fabric npm start      # mode réseau réel (ou : npm run start:fabric)
   # npm start                # mode simulation (données en mémoire, pour tester l'UI)
   ```
   L'API écoute sur `http://localhost:3000`. Le chemin du réseau est configurable via `FABRIC_SAMPLES`.

   ![Démarrage de l'API sur le port 3000](./projet-certificats/api/fabric_docs/02_api_start.png)

   *Figure 1 : l'API démarre et se connecte au réseau Fabric.*
4. Ouvrir l'interface web `projet-certificats/client/index.html` dans un navigateur (ou via `cd projet-certificats/client && python3 -m http.server 8080`).

### Tester le réseau et le chaincode avec la CLI (optionnel)

```bash
source network/env-org.sh 1     # agir comme Org1 (université)
source network/env-org.sh 2     # agir comme Org2 (employeur)
```

```bash
source network/env-org.sh 1
TN=$HOME/projet_blockchain/fabric-samples/test-network
peer chaincode invoke -o localhost:7050 --ordererTLSHostnameOverride orderer.example.com --tls \
  --cafile $TN/organizations/ordererOrganizations/example.com/orderers/orderer.example.com/msp/tlscacerts/tlsca.example.com-cert.pem \
  -C mychannel -n certcc \
  --peerAddresses localhost:7051 --tlsRootCertFiles $TN/organizations/peerOrganizations/org1.example.com/peers/peer0.org1.example.com/tls/ca.crt \
  --peerAddresses localhost:9051 --tlsRootCertFiles $TN/organizations/peerOrganizations/org2.example.com/peers/peer0.org2.example.com/tls/ca.crt \
  -c '{"function":"CreateCertificate","Args":["CERT-001","Amina Benali","Licence en informatique","Bien","2026-06-30"]}'
```

---

## 6. Preuves de fonctionnement (réseau réel)

Les sept scénarios de test communs ont été exécutés avec `curl` sur le réseau actif (script `projet-certificats/run_scenarios.sh`).

| N° | Scénario | Résultat attendu | Résultat observé |
|---|---|---|---|
| 1 | Org1 crée `CERT-002` | `201`, `VALIDE`, `emetteur` = `Org1MSP` | Conforme |
| 2 | Org1 consulte `CERT-002` | `200`, certificat affiché | Conforme |
| 3 | Org2 consulte `CERT-002` | `200`, même certificat (registre partagé) | Conforme |
| 4a | Org1 révoque `CERT-002` | `200`, `REVOQUE` | Conforme |
| 4b | Org2 consulte `CERT-002` | `200`, Org2 voit `REVOQUE` | Conforme |
| 5 | Org2 tente de créer (`CERT-002-B`) | `403 FORBIDDEN` | Conforme |
| 6 | Org1 recrée le même ID `CERT-002` | `409 ALREADY_EXISTS` | Conforme |
| 7 | Consulter un ID inexistant | `404 NOT_FOUND` | Conforme |

### Scénario 1 : Org1 crée un certificat (HTTP 201)
![Scénario 1 : création du certificat par Org1](./projet-certificats/api/fabric_docs/03_scenario1_create_201.png)

### Scénario 2 : Org1 consulte le certificat (HTTP 200)
![Scénario 2 : lecture par Org1](./projet-certificats/api/fabric_docs/04_scenario2_org1_read_200.png)

### Scénario 3 : Org2 consulte le même certificat (HTTP 200)
Org2 lit le certificat depuis son propre peer (`peer0.org2.example.com:9051`), prouvant que le registre est partagé.
![Scénario 3 : lecture par Org2](./projet-certificats/api/fabric_docs/05_scenario3_org2_read_200.png)

### Scénario 4 : Org1 révoque le certificat, Org2 voit le changement
![Scénario 4a : révocation par Org1](./projet-certificats/api/fabric_docs/06_scenario4a_org1_revoke_200.png)
![Scénario 4b : Org2 voit la révocation](./projet-certificats/api/fabric_docs/07_scenario4b_org2_read_revoque.png)

### Scénario 5 : Org2 tente de créer un certificat (HTTP 403)
![Scénario 5 : création refusée pour Org2](./projet-certificats/api/fabric_docs/08_scenario5_org2_forbidden_403.png)

### Scénario 6 : création avec un ID déjà utilisé (HTTP 409)
![Scénario 6 : identifiant déjà existant](./projet-certificats/api/fabric_docs/09_scenario6_duplicate_409.png)

### Scénario 7 : consultation d'un ID inexistant (HTTP 404)
![Scénario 7 : certificat introuvable](./projet-certificats/api/fabric_docs/10_scenario7_notfound_404.png)

---

## 7. Dépannage

| Problème | Cause | Solution |
|---|---|---|
| `docker: command not found` dans Ubuntu | Intégration WSL de Docker désactivée | Docker Desktop → Settings → Resources → WSL integration → activer Ubuntu, puis `wsl --shutdown` |
| `failed to connect to the docker API` | Docker Desktop non démarré | Lancer Docker Desktop, attendre « Engine running » |
| `\r: command not found` | Fins de ligne Windows dans les scripts | `sed -i 's/\r$//' network/*.sh` |
| `Peer binary and configuration files not found` | `peer version` échoue (binaires absents ou non Linux) | Refaire l'étape 4.3 dans Ubuntu |
| `jq: command not found` | `jq` absent | `sudo apt install -y jq`, puis relancer `./network/deploy.sh` |
| `Permission denied` sur `peer.exe` | Smart App Control bloque les `.exe` Windows | Utiliser Ubuntu (WSL 2) et les binaires Linux |
| `no such volume` ou `can't cd to /data` lors de `down` | Le script supprime des volumes inexistants | Sans gravité, ignorer |
| `404 - namespace basic is not defined` | Le script vérifie si le chaincode existe déjà | Normal au premier déploiement |
| Un changement du chaincode n'est pas pris en compte | L'ancien chaincode est toujours déployé | Relancer `./network/deploy.sh` (le réseau repart de zéro) |

---

## 8. Limites et améliorations possibles

- **Orderer unique :** le réseau de test utilise un seul orderer ; un déploiement en production en utiliserait plusieurs (Raft).
- **Persistance :** avec `deploy.sh`, les certificats cryptographiques sont régénérés et les données repartent de zéro à chaque redémarrage.
- **Authentification utilisateur :** l'API utilise l'identité `User1` de chaque organisation ; une version de production ajouterait une authentification par utilisateur devant l'interface.
- **Confidentialité :** les données personnelles (nom de l'étudiant) sont lisibles par les deux organisations ; on pourrait ne stocker qu'une empreinte (hash) du diplôme sur la chaîne.
- **Révocation définitive :** pas de réémission sur un même ID ; il faut créer un nouveau certificat avec un nouvel identifiant.
