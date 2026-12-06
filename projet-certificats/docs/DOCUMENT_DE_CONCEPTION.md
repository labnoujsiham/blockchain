# Document de conception : vérification de certificats de diplôme avec Hyperledger Fabric

Projet applicatif, équipe de 4 personnes (P1 réseau, P2 chaincode, P3 API, P4 interface et documentation).
Version de Fabric : 2.5.16. Référence commune : [`CONTRAT.md`](../CONTRAT.md).

> À compléter avant la remise : noms des membres, établissement, date, et les captures marquées **[À FAIRE]**.

---

## 1. Problème traité

Un diplôme papier ou PDF peut être falsifié. Pour vérifier qu'un diplôme est authentique, un employeur doit contacter l'université, ce qui est lent et dépend d'un seul acteur.

**Solution.** Les certificats sont enregistrés dans un registre partagé Hyperledger Fabric. L'université émet les certificats, l'employeur les vérifie directement, sans passer par elle.

## 2. Pourquoi Hyperledger Fabric

- **Traçabilité.** Un certificat enregistré ne peut pas être modifié ou effacé en cachette : chaque changement (création, révocation) est une transaction inscrite dans un bloc.
- **Pas d'acteur unique.** Une transaction doit être approuvée (endossée) par les deux organisations avant d'être validée. Aucune ne contrôle seule le registre.
- **Accès restreint.** Fabric est une blockchain permissionnée : seules les organisations identifiées participent au canal. Cela convient à des données personnelles (nom, diplôme), contrairement à une blockchain publique.
- **Règles métier communes.** Qui peut créer ou révoquer est appliqué par le chaincode, de la même façon pour tous.

## 3. Acteurs et cas d'usage

| Organisation | Rôle | Droits |
|---|---|---|
| Org1 (`Org1MSP`) | Université, émetteur | Créer un certificat, le révoquer, consulter |
| Org2 (`Org2MSP`) | Employeur, vérificateur | Consulter et vérifier. Ne peut rien créer ni modifier |

Cas d'usage :
1. L'université émet un certificat pour un étudiant.
2. L'employeur vérifie ce certificat avec son propre nœud et voit les mêmes données.
3. L'université révoque un certificat (erreur, fraude). L'employeur voit le nouveau statut.
4. L'employeur essaie d'émettre ou de modifier un certificat : le chaincode refuse.

## 4. Architecture

```
 Interface web (client/)  ──►  API REST (api/)  ──►  Fabric Gateway  ──►  Chaincode certcc
        P4                         P3                                         P2
                                     │
                                     ▼
        Réseau Fabric (network/) : peer0.org1 (7051), peer0.org2 (9051),
                                    orderer (7050), canal mychannel          P1
```

### 4.1 Réseau Fabric (P1)

| Composant | Nom | Port | Rôle |
|---|---|---|---|
| Peer Org1 | `peer0.org1.example.com` | 7051 | Héberge le registre, exécute le chaincode, endosse et valide (université) |
| Peer Org2 | `peer0.org2.example.com` | 9051 | Idem pour l'employeur |
| Orderer | `orderer.example.com` | 7050 | Ordonne les transactions et les regroupe en blocs |
| Canal | `mychannel` | | Espace privé et registre partagé par Org1 et Org2 |
| Chaincode | `certcc` (JavaScript) | | Logique métier déployée sur le canal |

Le réseau est le *Fabric Test Network*, démarré en une commande par `network/deploy.sh` (arrêt et nettoyage, démarrage, création du canal, déploiement du chaincode). Vérification : `docker ps` montre 3 conteneurs (2 peers, 1 orderer).

**Flux d'une transaction d'écriture** (création ou révocation) :
1. L'interface envoie la requête à l'API avec l'en-tête `X-Org`.
2. L'API se connecte avec l'identité de l'organisation (certificat, clé privée) et propose la transaction.
3. Les peers des deux organisations exécutent le chaincode et l'endossent (politique d'approbation).
4. L'orderer ordonne la transaction et l'inclut dans un bloc.
5. Les peers valident le bloc et mettent à jour leur registre.
6. L'API renvoie le résultat à l'interface.

Une lecture n'a pas besoin d'ordonnancement : elle interroge directement le peer de l'organisation (`evaluateTransaction`).

**[À FAIRE]** Insérer un schéma propre (Org1, Org2, 2 peers, 1 orderer, 1 canal) et la capture de `docker ps`.

### 4.2 Chaincode (P2) et modèle de données

Un seul type d'actif : le certificat, stocké sous la clé `ID`.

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

| Fonction | Qui peut l'appeler | Type | Rôle |
|---|---|---|---|
| `CreateCertificate` | Org1MSP seulement | écriture | Crée un certificat `VALIDE` |
| `ReadCertificate` | Org1MSP et Org2MSP | lecture | Lit un certificat |
| `UpdateCertificateStatus` | Org1MSP seulement | écriture | Passe le statut à `REVOQUE` |
| `GetAllCertificates` | Org1MSP et Org2MSP | lecture | Liste les certificats |

**Règles métier :**
1. Création refusée si l'ID existe déjà, si un champ est vide, si la mention n'est pas dans la liste ou si la date n'est pas une date valide au format `AAAA-MM-JJ`.
2. Seule `Org1MSP` peut créer ou modifier. Le chaincode lit l'identité de l'appelant (`ctx.clientIdentity.getMSPID()`), il ne se fie pas à un paramètre du client.
3. Seul le statut `REVOQUE` est accepté. Un certificat révoqué est définitif.
4. La lecture d'un ID inconnu est refusée.

**Erreurs.** Le chaincode préfixe ses messages, l'API en déduit le code HTTP :

| Préfixe | Signification | HTTP |
|---|---|---|
| `INVALID:` | Paramètre invalide, certificat déjà révoqué | 400 |
| `FORBIDDEN:` | Organisation non autorisée | 403 |
| `NOT_FOUND:` | Certificat inexistant | 404 |
| `ALREADY_EXISTS:` | ID déjà utilisé | 409 |

Des tests unitaires (`chaincode/certcc/test/certcc.test.js`) couvrent ces règles.

### 4.3 API REST (P3)

Node.js, Express et `@hyperledger/fabric-gateway`, port 3000. L'en-tête `X-Org` (`Org1` ou `Org2`) choisit l'identité utilisée pour parler à Fabric ; absent ou invalide, l'API répond 400.

| Méthode | URL | Fonction du chaincode | Méthode Gateway | Codes |
|---|---|---|---|---|
| `POST` | `/certificates` | `CreateCertificate` | `submitTransaction` | 201, 400, 403, 409 |
| `GET` | `/certificates/:id` | `ReadCertificate` | `evaluateTransaction` | 200, 404 |
| `PUT` | `/certificates/:id/status` | `UpdateCertificateStatus` | `submitTransaction` | 200, 400, 403, 404 |
| `GET` | `/certificates` | `GetAllCertificates` | `evaluateTransaction` | 200 |

L'API a deux modes : `npm start` (données en mémoire, pour développer l'interface) et `npm run start:fabric` (réseau réel). Les preuves de ce document viennent du mode réseau réel. Détail dans [`api/README.md`](../api/README.md).

### 4.4 Interface web (P4)

Fichier unique `client/index.html`, sans dépendance. Elle appelle l'API sur `http://localhost:3000` (adresse modifiable dans la page).

| Élément | Rôle |
|---|---|
| Sélecteur Université (Org1) / Employeur (Org2) | Choisit la valeur de `X-Org`. Changer d'organisation recharge la liste et relit le certificat affiché |
| Vérifier un certificat | `GET /certificates/:id` ; affiche le certificat, un cachet VALIDE ou RÉVOQUÉ et un verdict |
| Émettre un certificat | `POST /certificates` ; le formulaire reste actif pour Org2 afin de montrer le refus du chaincode (403) |
| Révoquer | `PUT /certificates/:id/status` avec confirmation en deux clics |
| Liste du registre | `GET /certificates` |
| Journal des requêtes | Chaque appel avec organisation, méthode, URL, code HTTP et message : sert de preuve |
| Mention « Lu par … depuis peer0.orgX… » | Montre depuis quel nœud le certificat a été lu |

## 5. Lancement

Ordre : Docker Desktop, puis `./network/deploy.sh`, puis `cd api && npm install && npm run start:fabric`, puis ouvrir `client/index.html`. Le détail (installation WSL 2, dépannage) est dans [`README.md`](../README.md).

## 6. Scénarios de test et preuves

Les sept scénarios de `CONTRAT.md` (section 8) ont été exécutés avec `curl` sur le réseau réel (script `run_scenarios.sh`). Les captures de P3 utilisent l'identifiant `CERT-002` ; dans les messages d'erreur, `chaincode response 500` est le préfixe ajouté par Fabric, l'API le convertit en code HTTP 400, 403, 404 ou 409 d'après le préfixe du chaincode.

| N° | Scénario | Résultat attendu | Résultat observé | Preuve |
|---|---|---|---|---|
| 1 | Org1 crée `CERT-002` | 201, `VALIDE`, `emetteur` = `Org1MSP` | Conforme | `api/fabric_docs/03_scenario1_create_201.png` |
| 2 | Org1 consulte `CERT-002` | 200, certificat affiché | Conforme | `api/fabric_docs/04_scenario2_org1_read_200.png` |
| 3 | Org2 consulte `CERT-002` | 200, même certificat (registre partagé) | Conforme | `api/fabric_docs/05_scenario3_org2_read_200.png` |
| 4a | Org1 révoque `CERT-002` | 200, `REVOQUE` | Conforme | `api/fabric_docs/06_scenario4a_org1_revoke_200.png` |
| 4b | Org2 consulte `CERT-002` | Org2 voit `REVOQUE` | Conforme | `api/fabric_docs/07_scenario4b_org2_read_revoque.png` |
| 5 | Org2 tente de créer (`CERT-002-B`) | 403 `FORBIDDEN` | Conforme | `api/fabric_docs/08_scenario5_org2_forbidden_403.png` |
| 6 | Org1 recrée le même ID `CERT-002` | 409 `ALREADY_EXISTS` | Conforme | `api/fabric_docs/09_scenario6_duplicate_409.png` |
| 7 | Consulter un ID inexistant | 404 `NOT_FOUND` | Conforme | `api/fabric_docs/10_scenario7_notfound_404.png` |

### Captures de l'API (réseau réel)

![Scénario 1 : Org1 crée un certificat](../api/fabric_docs/03_scenario1_create_201.png)

![Scénario 3 : Org2 consulte le même certificat](../api/fabric_docs/05_scenario3_org2_read_200.png)

![Scénario 4b : Org2 voit la révocation](../api/fabric_docs/07_scenario4b_org2_read_revoque.png)

![Scénario 5 : Org2 ne peut pas créer (403)](../api/fabric_docs/08_scenario5_org2_forbidden_403.png)

### Captures de l'interface (à faire sur le réseau réel)

Refaire les scénarios dans l'interface avec `npm run start:fabric` et enregistrer les captures dans `docs/captures/` :

| Capture | Ce qu'elle doit montrer |
|---|---|
| **[À FAIRE]** `ui_01_org1_cree.png` | Org1 choisie, certificat créé, journal avec `POST … 201` |
| **[À FAIRE]** `ui_02_org2_consulte.png` | Org2 choisie, même certificat, mention « Lu par Employeur (Org2) depuis peer0.org2… » |
| **[À FAIRE]** `ui_03_revocation.png` | Cachet RÉVOQUÉ vu par Org2 après la révocation par Org1 |
| **[À FAIRE]** `ui_04_org2_refuse.png` | Org2 essaie d'émettre : message « Refusé (403) » et ligne 403 dans le journal |
| **[À FAIRE]** `ui_05_introuvable.png` | Vérification d'un ID inconnu : « Introuvable (404) » |
| **[À FAIRE]** `docker_ps.png` | 3 conteneurs : 2 peers et 1 orderer |

## 7. Démonstration (10 minutes)

| Minutes | Présentateur | Contenu |
|---|---|---|
| 0 à 2 | P4 | Problème, cas d'usage, pourquoi Fabric |
| 2 à 4 | P1 | Architecture : 2 organisations, 2 peers, 1 orderer, canal (`docker ps`) |
| 4 à 6 | P2 | Chaincode et règles métier (tableau des droits) |
| 6 à 9 | P3 + P4 | Démo en direct dans l'interface : Org1 émet, Org2 vérifie, Org2 essaie d'émettre et est refusée, Org1 révoque, Org2 voit RÉVOQUÉ |
| 9 à 10 | P1 | Conclusion, limites, améliorations |

## 8. Limites et améliorations possibles

- Réseau de test avec un seul orderer : un vrai déploiement en aurait plusieurs.
- Les certificats sont régénérés à chaque démarrage du réseau, et les données repartent de zéro.
- L'API utilise l'identité `User1` de chaque organisation, sans authentification des utilisateurs de l'interface : n'importe qui peut choisir Org1 dans la page. Une version réelle ajouterait une connexion par utilisateur.
- Les données personnelles (nom de l'étudiant) sont lisibles par les deux organisations. On pourrait ne stocker qu'une empreinte (hash) du diplôme.
- Pas de réémission : un certificat révoqué est définitif, il faut en créer un nouveau avec un autre ID.
