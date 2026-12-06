# Vérification de certificats de diplôme avec Hyperledger Fabric

Application distribuée où une **université (Org1)** émet des certificats de diplôme et un **employeur (Org2)** les vérifie, dans un registre partagé Hyperledger Fabric 2.5.16.

Le détail du cas d'usage, du modèle de données, des fonctions du chaincode et des routes de l'API est dans [`CONTRAT.md`](CONTRAT.md).

## Architecture

```
 Interface web (client/)  ──►  API REST (api/)  ──►  Chaincode certcc (chaincode/certcc/)
        P4                         P3                      P2
                                     │
                                     ▼
              Réseau Fabric (network/) : peer0.org1 (7051), peer0.org2 (9051),
                                          orderer (7050), canal mychannel
                                          P1
```

| Dossier | Contenu | Responsable |
|---|---|---|
| `network/` | Scripts du réseau (`deploy.sh`, `env-org.sh`) | P1 |
| `chaincode/certcc/` | Contrat intelligent (JavaScript) | P2 |
| `api/` | API REST Node.js (Express + Fabric Gateway) | P3 |
| `client/` | Interface web | P4 |
| `docs/` | Document de conception, captures, preuves | Tous |

## 1. Prérequis

| Outil | Rôle |
|---|---|
| Windows 11 avec **WSL 2 (Ubuntu)**, ou Linux, ou macOS | Les scripts Fabric sont faits pour Linux |
| **Docker Desktop** (ou Docker + Docker Compose sous Linux) | Fait tourner les nœuds du réseau |
| Git, cURL, jq | Téléchargements et lecture de JSON |
| Node.js (version LTS) | Chaincode, API, interface |

> **Windows :** n'utilisez pas Git Bash ni PowerShell pour lancer le réseau. Les programmes Fabric Windows (`.exe`) peuvent être bloqués par **Smart App Control**. Tout se fait dans **Ubuntu (WSL 2)**.

## 2. Installation (une seule fois, sur votre PC)

### 2.1 Windows : installer WSL et Ubuntu

Dans **PowerShell** :
```
wsl --install -d Ubuntu
```
Redémarrez le PC si demandé, puis créez un nom d'utilisateur et un mot de passe dans Ubuntu.

### 2.2 Activer Docker dans Ubuntu

1. Lancez **Docker Desktop** et attendez « Engine running ».
2. **Settings → Resources → WSL integration** : activez **Ubuntu**, puis **Apply & restart**.
3. Si besoin, dans PowerShell : `wsl --set-default Ubuntu`, puis `wsl --shutdown`.
4. Dans Ubuntu, vérifiez :
   ```
   docker ps
   ```
   Un tableau vide (avec l'en-tête `CONTAINER ID ...`) signifie que Docker fonctionne. Le message « command not found » signifie que l'intégration n'est pas activée.

### 2.3 Installer les outils et Fabric (dans Ubuntu)

```bash
sudo apt update && sudo apt install -y curl git jq
mkdir -p ~/projet_blockchain && cd ~/projet_blockchain
curl -sSLO https://raw.githubusercontent.com/hyperledger/fabric/main/scripts/install-fabric.sh
chmod +x install-fabric.sh
./install-fabric.sh --fabric-version 2.5.16 docker binary samples
```

Cela télécharge les images Docker, les programmes Fabric (`peer`, `configtxgen`...) et le dossier `fabric-samples`. Prévoyez du temps et une bonne connexion.

Vérification :
```bash
~/projet_blockchain/fabric-samples/bin/peer version
```
Elle doit afficher `Version: v2.5.16`.

> **Important :** travaillez toujours dans le dossier Linux (`~/projet_blockchain`), jamais sous `/mnt/c/...`. C'est plus rapide et cela évite les problèmes de permissions et de fins de ligne.

### 2.4 Récupérer le projet

```bash
cd ~/projet_blockchain
git clone <URL-DU-DEPOT> <nom-du-depot>
cd <nom-du-depot>
chmod +x network/*.sh
```

Si Git vous prévient de fins de ligne Windows (`\r`) dans les scripts :
```bash
git config --global core.autocrlf false
sed -i 's/\r$//' network/*.sh
```

## 3. Lancer le réseau

Docker Desktop doit être démarré. Depuis la racine du dépôt :

```bash
./network/deploy.sh
```

Ce script enchaîne : arrêt et nettoyage de l'ancien réseau, démarrage des 3 nœuds, création du canal `mychannel`, puis déploiement du chaincode `certcc` (dossier `chaincode/certcc/`).

Vérifiez les conteneurs :
```bash
docker ps
```
Vous devez voir **3 conteneurs** : `peer0.org1.example.com`, `peer0.org2.example.com` et `orderer.example.com`.

**Si `chaincode/certcc/` n'existe pas encore** (P2 n'a pas fini), testez avec l'exemple officiel :
```bash
CC_NAME=basic CC_PATH=$HOME/projet_blockchain/fabric-samples/asset-transfer-basic/chaincode-javascript ./network/deploy.sh
```

Variables modifiables : `FABRIC_SAMPLES` (chemin de `fabric-samples`), `CC_NAME`, `CC_PATH`, `CC_LANG`.

**Arrêter le réseau :**
```bash
cd ~/projet_blockchain/fabric-samples/test-network && ./network.sh down
```

> Le réseau est **effacé** à chaque `./network/deploy.sh` : les certificats et les données repartent de zéro.

## 4. Tester le réseau et le chaincode avec la CLI

`env-org.sh` charge d'un coup toutes les variables d'environnement d'une organisation :

```bash
source network/env-org.sh 1     # agir comme Org1 (université)
source network/env-org.sh 2     # agir comme Org2 (employeur)
```

**Org1 crée un certificat** (écriture, approuvée par les deux organisations) :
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
Résultat attendu : `Chaincode invoke successful. result: status:200`.

**Org2 consulte le même certificat** (preuve du registre partagé) :
```bash
source network/env-org.sh 2
peer chaincode query -C mychannel -n certcc -c '{"function":"ReadCertificate","Args":["CERT-001"]}'
```

**Org2 tente de créer un certificat** : le chaincode doit refuser (`FORBIDDEN`). Même commande `invoke` que ci-dessus, après `source network/env-org.sh 2`.

## 5. Lancer l'API (P3)

```bash
cd api
npm install
npm start
```
L'API écoute sur `http://localhost:3000`.

**Deux modes disponibles :**
- **Mode dummy** (défaut) : utilise des données en mémoire pour le développement de l'interface. Permet à P4 de commencer sans attendre le chaincode.
- **Mode Fabric** : se connecte au vrai réseau Fabric. Le réseau doit être démarré avec `./network/deploy.sh` avant.

Pour utiliser le mode Fabric :
```bash
npm run start:fabric
```

Exemple avec cURL (mode dummy) :
```bash
curl -X POST http://localhost:3000/certificates \
  -H "X-Org: Org1" -H "Content-Type: application/json" \
  -d '{"id":"CERT-002","etudiant":"Youssef Alami","diplome":"Master en réseaux","mention":"Très bien","dateEmission":"2026-07-10"}'

curl -H "X-Org: Org2" http://localhost:3000/certificates/CERT-002
```

Voir `api/README.md` pour la documentation complète des routes et des exemples.

## 6. Lancer l'interface (P4)

L'interface est un seul fichier, sans installation : `client/index.html`.

```bash
# Option 1 : ouvrir le fichier dans le navigateur (double-clic sur client/index.html)
# Option 2 : la servir en local (depuis le dossier client/)
cd client
python3 -m http.server 8080      # puis ouvrir http://localhost:8080
```

L'API doit tourner sur `http://localhost:3000` (modifiable dans le champ « API » en haut de la page). L'interface propose :
- un sélecteur **Université (Org1)** / **Employeur (Org2)** qui envoie l'en-tête `X-Org` ;
- la vérification d'un certificat par son identifiant ;
- l'émission d'un certificat et la révocation (le refus de l'API est affiché si Org2 essaie) ;
- la liste des certificats du registre ;
- un **journal des requêtes** (méthode, URL, organisation, code HTTP), utile pour les captures de preuves.

## 7. Ordre de démarrage

1. Docker Desktop démarré
2. `./network/deploy.sh` (réseau et chaincode)
3. `cd api && npm start` (API)
4. Interface (client)

## 8. Dépannage

| Problème | Cause | Solution |
|---|---|---|
| `docker: command not found` dans Ubuntu | Intégration WSL de Docker désactivée | Docker Desktop → Settings → Resources → WSL integration → activer Ubuntu, puis `wsl --shutdown` |
| `failed to connect to the docker API` | Docker Desktop non démarré | Lancer Docker Desktop, attendre « Engine running » |
| `\r: command not found` | Fins de ligne Windows dans les scripts | `sed -i 's/\r$//' network/*.sh` |
| `Peer binary and configuration files not found` | `peer version` échoue (binaires absents ou non Linux) | Refaire l'étape 2.3 dans Ubuntu |
| `jq: command not found` | `jq` absent | `sudo apt install -y jq`, puis relancer `./network/deploy.sh` |
| `Could not resolve host`, `unexpected EOF` | Coupure de connexion pendant un téléchargement | Vérifier la connexion et relancer la commande |
| `Permission denied` sur `peer.exe` | Smart App Control bloque les `.exe` Windows | Utiliser Ubuntu (WSL 2) et les binaires Linux |
| `no such volume` ou `can't cd to /data` lors de `down` | Le script supprime des volumes qui n'existent pas encore | Sans gravité, ignorer |
| `404 - namespace basic is not defined` lors du déploiement | Le script vérifie si le chaincode existe déjà | Normal au premier déploiement |
| Un changement du chaincode n'est pas pris en compte | L'ancien chaincode est toujours déployé | Relancer `./network/deploy.sh` (le réseau repart de zéro) |

## 9. Livrables

- **Code source :** ce dépôt (`network/`, `chaincode/`, `api/`, `client/`)
- **Document de conception et preuves :** dossier `docs/`
- **Contrat de l'équipe :** [`CONTRAT.md`](CONTRAT.md)