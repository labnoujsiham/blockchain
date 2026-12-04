# Partie P3 : API REST et intégration Hyperledger Fabric

## 1. Rôle de la partie P3

La partie P3 relie le réseau Hyperledger Fabric (canal `mychannel`, chaincode `certcc`) à l'interface web de la partie P4. Elle expose une API REST en Node.js avec Express, qui utilise le SDK officiel `@hyperledger/fabric-gateway` pour envoyer des transactions au réseau.

Chaque requête indique l'organisation qui agit grâce à l'en-tête `X-Org` (`Org1` ou `Org2`). L'API utilise alors l'identité de cette organisation (certificat, clé privée, peer) pour parler à Fabric.

```text
Client web (P4)  ->  API Express (P3)  ->  Fabric Gateway  ->  peer Org1 (7051) / peer Org2 (9051)  ->  chaincode certcc
```

## 2. Contenu du dossier `api/`

```text
api/
├── fabric.js        Connexion gRPC/TLS, identités Org1 et Org2, Gateway Fabric
├── server.js        Serveur Express, routes REST, vérification de X-Org, gestion des erreurs
├── package.json     Dépendances (@hyperledger/fabric-gateway, @grpc/grpc-js, express, cors)
├── fabric_docs/     Captures d'écran des tests sur le réseau réel
└── README.md        Ce document
```

## 3. Installation et lancement

Prérequis : le réseau de test est démarré (`./network/deploy.sh`) avec `mychannel` et `certcc` déployé, et Node.js 18 ou plus est installé.

```bash
cd api
npm install
MODE=fabric npm start      # mode réseau réel (Hyperledger Fabric)
npm start                  # mode simulation (données en mémoire, pour tester l'interface)
```

L'API écoute sur `http://localhost:3000`. Le chemin du réseau est configurable avec la variable d'environnement `FABRIC_SAMPLES`.

Démarrage de l'API en mode réseau réel :

![Démarrage de l'API sur le port 3000](./fabric_docs/02_api_start.png)

*Figure 1 : l'API démarre et se connecte au réseau Fabric.*

## 4. Routes de l'API

| Méthode | URL | Qui peut l'appeler | Fonction du chaincode | Codes HTTP |
|---|---|---|---|---|
| `POST` | `/certificates` | Org1 seulement | `CreateCertificate` | 201, 400, 403, 409 |
| `GET` | `/certificates/:id` | Org1 et Org2 | `ReadCertificate` | 200, 404 |
| `PUT` | `/certificates/:id/status` | Org1 seulement | `UpdateCertificateStatus` | 200, 400, 403, 404 |
| `GET` | `/certificates` | Org1 et Org2 | `GetAllCertificates` | 200 |

Les écritures (`POST`, `PUT`) utilisent `submitTransaction` (endossement puis ordonnancement). Les lectures (`GET`) utilisent `evaluateTransaction`.

## 5. Gestion des erreurs

Le chaincode préfixe ses messages d'erreur. L'API lit ce préfixe et renvoie le code HTTP correspondant, avec un corps `{ "erreur": "message" }`.

| Préfixe du chaincode | Code HTTP |
|---|---|
| `INVALID:` | 400 |
| `FORBIDDEN:` | 403 |
| `NOT_FOUND:` | 404 |
| `ALREADY_EXISTS:` | 409 |
| autre erreur | 500 |

Un en-tête `X-Org` absent ou invalide donne aussi une erreur 400.

## 6. Preuves de fonctionnement (réseau réel)

Les sept scénarios du fichier `CONTRAT.md` (section 8) ont été exécutés avec `curl` sur le réseau actif.

### Scénario 1 : Org1 crée un certificat (HTTP 201)

Org1 soumet `CreateCertificate`. Le certificat est enregistré avec `emetteur: "Org1MSP"` et `statut: "VALIDE"`.

![Scénario 1 : création du certificat par Org1](./fabric_docs/03_scenario1_create_201.png)

*Figure 2 : création du certificat par Org1 (201).*

### Scénario 2 : Org1 consulte le certificat (HTTP 200)

![Scénario 2 : lecture par Org1](./fabric_docs/04_scenario2_org1_read_200.png)

*Figure 3 : lecture du certificat par Org1 (200).*

### Scénario 3 : Org2 consulte le même certificat (HTTP 200)

Org2 lit le certificat depuis son propre peer (`peer0.org2.example.com:9051`). Le résultat est identique : c'est la preuve que le registre est partagé entre les deux organisations.

![Scénario 3 : lecture par Org2](./fabric_docs/05_scenario3_org2_read_200.png)

*Figure 4 : lecture du même certificat par Org2 (200).*

### Scénario 4 : Org1 révoque le certificat, Org2 voit le changement

Org1 passe le statut à `REVOQUE` (HTTP 200).

![Scénario 4a : révocation par Org1](./fabric_docs/06_scenario4a_org1_revoke_200.png)

*Figure 5 : révocation du certificat par Org1 (200).*

Org2 relit le certificat et voit `statut: "REVOQUE"`.

![Scénario 4b : Org2 voit la révocation](./fabric_docs/07_scenario4b_org2_read_revoque.png)

*Figure 6 : Org2 voit le statut REVOQUE (200).*

### Scénario 5 : Org2 tente de créer un certificat (HTTP 403)

Le chaincode refuse la transaction : seule Org1MSP peut créer un certificat. L'API renvoie 403.

![Scénario 5 : création refusée pour Org2](./fabric_docs/08_scenario5_org2_forbidden_403.png)

*Figure 7 : création refusée pour Org2 (403 FORBIDDEN).*

### Scénario 6 : création avec un ID déjà utilisé (HTTP 409)

![Scénario 6 : identifiant déjà existant](./fabric_docs/09_scenario6_duplicate_409.png)

*Figure 8 : doublon refusé (409 ALREADY_EXISTS).*

### Scénario 7 : consultation d'un ID inexistant (HTTP 404)

![Scénario 7 : certificat introuvable](./fabric_docs/10_scenario7_notfound_404.png)

*Figure 9 : certificat introuvable (404 NOT_FOUND).*

## 7. Conclusion

L'API P3 remplit son rôle : elle sépare les identités des deux organisations, applique les droits définis dans le chaincode, traduit les erreurs métier en codes HTTP, et permet à l'interface P4 de lire et d'écrire dans le registre Fabric.