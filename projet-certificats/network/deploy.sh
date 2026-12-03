#!/bin/bash
# Lance tout le réseau en une commande : arrêt, démarrage, canal, chaincode.
# Usage : ./network/deploy.sh
# Variables modifiables : FABRIC_SAMPLES, CC_NAME, CC_PATH, CC_LANG

# Arrête le script dès qu'une commande échoue
set -e

# Dossier du projet (le dossier au-dessus de network/)
PROJECT_DIR="$(cd "$(dirname "$0")/.." && pwd)"

# Valeurs par défaut (une variable déjà définie dans le terminal garde sa valeur)
FABRIC_SAMPLES="${FABRIC_SAMPLES:-$HOME/projet_blockchain/fabric-samples}"
CC_NAME="${CC_NAME:-certcc}"
CC_PATH="${CC_PATH:-$PROJECT_DIR/chaincode/certcc}"
CC_LANG="${CC_LANG:-javascript}"

# Contrôles avant de commencer
if [ ! -d "$FABRIC_SAMPLES/test-network" ]; then
  echo "Erreur : $FABRIC_SAMPLES/test-network introuvable. Installez Fabric (README, étape 2.3)."
  exit 1
fi
if [ ! -d "$CC_PATH" ]; then
  echo "Erreur : chaincode introuvable : $CC_PATH"
  echo "Astuce : pour tester le réseau avec l'exemple officiel :"
  echo "  CC_NAME=basic CC_PATH=$FABRIC_SAMPLES/asset-transfer-basic/chaincode-javascript ./network/deploy.sh"
  exit 1
fi
if ! docker ps > /dev/null 2>&1; then
  echo "Erreur : Docker n'est pas accessible. Lancez Docker Desktop et activez l'intégration WSL (README, étape 2.2)."
  exit 1
fi

cd "$FABRIC_SAMPLES/test-network"

echo "==> 1/3 Arrêt et nettoyage de l'ancien réseau"
./network.sh down

echo "==> 2/3 Démarrage du réseau et création du canal mychannel"
./network.sh up createChannel -c mychannel

echo "==> 3/3 Déploiement du chaincode $CC_NAME"
./network.sh deployCC -ccn "$CC_NAME" -ccp "$CC_PATH" -ccl "$CC_LANG"

echo ""
echo "Réseau prêt : canal mychannel, chaincode $CC_NAME."
echo "Vérifiez avec : docker ps   (3 conteneurs attendus)"
