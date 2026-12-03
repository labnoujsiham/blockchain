#!/bin/bash
# Charge les variables d'environnement pour agir comme Org1 ou Org2 avec la CLI peer.
# Ce script se lance avec "source" (et non "./"), sinon les variables ne restent pas dans votre terminal.
# Usage : source network/env-org.sh 1     (Org1, université)
#         source network/env-org.sh 2     (Org2, employeur)

FABRIC_SAMPLES="${FABRIC_SAMPLES:-$HOME/projet_blockchain/fabric-samples}"
TN="$FABRIC_SAMPLES/test-network"
ORG="${1:-1}"

if [ "$ORG" != "1" ] && [ "$ORG" != "2" ]; then
  echo "Usage : source network/env-org.sh 1|2"
  return 1 2>/dev/null || exit 1
fi

# Où trouver le programme peer et sa configuration
export PATH="$FABRIC_SAMPLES/bin:$PATH"
export FABRIC_CFG_PATH="$FABRIC_SAMPLES/config"

# Identité de l'organisation choisie
export CORE_PEER_TLS_ENABLED=true
export CORE_PEER_LOCALMSPID="Org${ORG}MSP"
export CORE_PEER_TLS_ROOTCERT_FILE="$TN/organizations/peerOrganizations/org${ORG}.example.com/peers/peer0.org${ORG}.example.com/tls/ca.crt"
export CORE_PEER_MSPCONFIGPATH="$TN/organizations/peerOrganizations/org${ORG}.example.com/users/Admin@org${ORG}.example.com/msp"

# Adresse du peer : 7051 pour Org1, 9051 pour Org2
if [ "$ORG" = "1" ]; then
  export CORE_PEER_ADDRESS=localhost:7051
else
  export CORE_PEER_ADDRESS=localhost:9051
fi

echo "Identité active : $CORE_PEER_LOCALMSPID ($CORE_PEER_ADDRESS)"
