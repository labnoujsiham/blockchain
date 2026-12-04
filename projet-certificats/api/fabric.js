const { connect, signers } = require('@hyperledger/fabric-gateway');
const grpc = require('@grpc/grpc-js');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

// Configuration par défaut
const FABRIC_SAMPLES = process.env.FABRIC_SAMPLES || path.join(process.env.HOME || process.env.USERPROFILE, 'projet_blockchain', 'fabric-samples');
const CHANNEL_NAME = 'mychannel';
const CHAINCODE_NAME = 'certcc';

// Configuration des organisations
const orgConfig = {
  Org1: {
    mspId: 'Org1MSP',
    peerEndpoint: 'localhost:7051',
    peerName: 'peer0.org1.example.com',
    tlsRootCertPath: path.join(FABRIC_SAMPLES, 'test-network', 'organizations', 'peerOrganizations', 'org1.example.com', 'peers', 'peer0.org1.example.com', 'tls', 'ca.crt'),
    certPath: path.join(FABRIC_SAMPLES, 'test-network', 'organizations', 'peerOrganizations', 'org1.example.com', 'users', 'User1@org1.example.com', 'msp', 'signcerts'),
    keyPath: path.join(FABRIC_SAMPLES, 'test-network', 'organizations', 'peerOrganizations', 'org1.example.com', 'users', 'User1@org1.example.com', 'msp', 'keystore')
  },
  Org2: {
    mspId: 'Org2MSP',
    peerEndpoint: 'localhost:9051',
    peerName: 'peer0.org2.example.com',
    tlsRootCertPath: path.join(FABRIC_SAMPLES, 'test-network', 'organizations', 'peerOrganizations', 'org2.example.com', 'peers', 'peer0.org2.example.com', 'tls', 'ca.crt'),
    certPath: path.join(FABRIC_SAMPLES, 'test-network', 'organizations', 'peerOrganizations', 'org2.example.com', 'users', 'User1@org2.example.com', 'msp', 'signcerts'),
    keyPath: path.join(FABRIC_SAMPLES, 'test-network', 'organizations', 'peerOrganizations', 'org2.example.com', 'users', 'User1@org2.example.com', 'msp', 'keystore')
  }
};

/**
 * Trouve le premier fichier correspondant à un pattern dans un dossier
 */
function findFirstFile(dir, pattern) {
  const files = fs.readdirSync(dir);
  const match = files.find(f => f.match(pattern));
  if (!match) {
    throw new Error(`Aucun fichier correspondant à ${pattern} trouvé dans ${dir}`);
  }
  return path.join(dir, match);
}

/**
 * Crée une nouvelle identité depuis les certificats (Buffer brut Uint8Array requis)
 */
async function newIdentity(org) {
  const config = orgConfig[org];
  const certPath = findFirstFile(config.certPath, /\.pem$/);
  const credentials = fs.readFileSync(certPath);

  return {
    mspId: config.mspId,
    credentials
  };
}

/**
 * Crée un signataire depuis la clé privée
 */
async function newSigner(org) {
  const config = orgConfig[org];
  const keyPath = findFirstFile(config.keyPath, /_sk$/);
  const privateKey = fs.readFileSync(keyPath);

  const privateKeyObject = crypto.createPrivateKey(privateKey);
  return signers.newPrivateKeySigner(privateKeyObject);
}

/**
 * Connecte au réseau Fabric pour une organisation donnée
 */
async function connectToGateway(org) {
  console.log('[Fabric] Tentative de connexion pour', org);
  console.log('[Fabric] FABRIC_SAMPLES:', FABRIC_SAMPLES);

  const config = orgConfig[org];
  console.log('[Fabric] Config:', config);

  // Charger le certificat TLS du peer
  const tlsRootCert = fs.readFileSync(config.tlsRootCertPath);

  // Créer l'identité et le signataire
  const identity = await newIdentity(org);
  const signer = await newSigner(org);

  // Créer la connexion gRPC avec TLS
  const tlsCredentials = grpc.credentials.createSsl(tlsRootCert);
  const client = new grpc.Client(config.peerEndpoint, tlsCredentials, {
    'grpc.ssl_target_name_override': config.peerName,
  });

  // Connecter via Gateway
  const gateway = connect({
    client,
    identity,
    signer,
    evaluateOptions: () => ({
      deadline: Date.now() + 5000,
    }),
    submitOptions: () => ({
      deadline: Date.now() + 5000,
    }),
  });

  // Récupérer le réseau et le contrat
  const network = gateway.getNetwork(CHANNEL_NAME);
  const contract = network.getContract(CHAINCODE_NAME);

  return { gateway, client, contract };
}

/**
 * Déconnecte du réseau et ferme le client gRPC
 */
async function disconnect(gateway, client) {
  if (gateway) {
    gateway.close();
  }
  if (client) {
    client.close();
  }
}

module.exports = {
  connect: connectToGateway,
  disconnect,
  CHANNEL_NAME,
  CHAINCODE_NAME
};