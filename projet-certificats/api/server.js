const express = require('express');
const cors = require('cors');
let fabricModule = null;

// Charger le module Fabric seulement en mode Fabric
if (process.env.MODE === 'fabric') {
  console.log('[Server] Chargement du module Fabric...');
  fabricModule = require('./fabric');
  console.log('[Server] Module Fabric chargé:', !!fabricModule);
}

const app = express();
const PORT = 3000;
const MODE = process.env.MODE || 'dummy';

app.use(cors());
app.use(express.json());

// Stockage temporaire (données factices pour P4)
let certificates = [];

// Validation de l'en-tête X-Org
const validateOrg = (req, res, next) => {
  const org = req.header('X-Org');
  if (!org || (org !== 'Org1' && org !== 'Org2')) {
    return res.status(400).json({ erreur: "En-tête X-Org manquant ou invalide (doit être 'Org1' ou 'Org2')" });
  }
  req.org = org;
  next();
};

app.use(validateOrg);

// Extraction du message d'erreur réel depuis gRPC / Fabric Gateway (error.details)
const extractFabricErrorMessage = (error) => {
  if (error.details && Array.isArray(error.details) && error.details.length > 0) {
    return error.details.map(d => d.message).join(' | ');
  }
  return error.message || error.toString();
};

// Mapping des erreurs Fabric vers les codes HTTP
const handleFabricError = (error) => {
  const message = extractFabricErrorMessage(error);
  if (message.includes('FORBIDDEN:')) return 403;
  if (message.includes('NOT_FOUND:')) return 404;
  if (message.includes('ALREADY_EXISTS:')) return 409;
  if (message.includes('INVALID:')) return 400;
  return 500;
};

// POST /certificates - Créer un certificat
app.post('/certificates', async (req, res) => {
  const { id, etudiant, diplome, mention, dateEmission } = req.body;

  if (!id || !etudiant || !diplome || !mention || !dateEmission) {
    return res.status(400).json({ erreur: "INVALID: Tous les champs sont obligatoires" });
  }

  if (MODE === 'dummy') {
    if (certificates.find(c => c.ID === id)) {
      return res.status(409).json({ erreur: "ALREADY_EXISTS: Cet ID existe déjà" });
    }
    if (req.org !== 'Org1') {
      return res.status(403).json({ erreur: "FORBIDDEN: Seule Org1 peut créer un certificat" });
    }
    const mentionsValides = ['Passable', 'Assez bien', 'Bien', 'Très bien'];
    if (!mentionsValides.includes(mention)) {
      return res.status(400).json({ erreur: "INVALID: Mention invalide" });
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dateEmission)) {
      return res.status(400).json({ erreur: "INVALID: Format de date invalide (attendu: AAAA-MM-JJ)" });
    }

    const newCertificate = {
      docType: "certificate",
      ID: id,
      etudiant,
      diplome,
      mention,
      dateEmission,
      emetteur: "Org1MSP",
      statut: "VALIDE"
    };

    certificates.push(newCertificate);
    res.status(201).json(newCertificate);
  } else {
    let conn;
    try {
      conn = await fabricModule.connect(req.org);
      const result = await conn.contract.submitTransaction(
        'CreateCertificate',
        String(id),
        String(etudiant),
        String(diplome),
        String(mention),
        String(dateEmission)
      );
      const certificate = JSON.parse(Buffer.from(result).toString('utf8'));
      res.status(201).json(certificate);
    } catch (error) {
      const statusCode = handleFabricError(error);
      res.status(statusCode).json({ erreur: extractFabricErrorMessage(error) });
    } finally {
      if (conn) await fabricModule.disconnect(conn.gateway, conn.client);
    }
  }
});

// GET /certificates/:id - Lire un certificat
app.get('/certificates/:id', async (req, res) => {
  const { id } = req.params;

  if (MODE === 'dummy') {
    const certificate = certificates.find(c => c.ID === id);
    if (!certificate) {
      return res.status(404).json({ erreur: "NOT_FOUND: Certificat introuvable" });
    }
    res.status(200).json(certificate);
  } else {
    let conn;
    try {
      conn = await fabricModule.connect(req.org);
      const result = await conn.contract.evaluateTransaction('ReadCertificate', String(id));
      const certificate = JSON.parse(Buffer.from(result).toString('utf8'));
      res.status(200).json(certificate);
    } catch (error) {
      const statusCode = handleFabricError(error);
      res.status(statusCode).json({ erreur: extractFabricErrorMessage(error) });
    } finally {
      if (conn) await fabricModule.disconnect(conn.gateway, conn.client);
    }
  }
});

// PUT /certificates/:id/status - Mettre à jour le statut
app.put('/certificates/:id/status', async (req, res) => {
  const { id } = req.params;
  const { statut } = req.body;

  if (!statut) {
    return res.status(400).json({ erreur: "INVALID: Le champ 'statut' est obligatoire" });
  }
  if (req.org !== 'Org1') {
    return res.status(403).json({ erreur: "FORBIDDEN: Seule Org1 peut modifier un certificat" });
  }

  if (MODE === 'dummy') {
    const certificate = certificates.find(c => c.ID === id);
    if (!certificate) {
      return res.status(404).json({ erreur: "NOT_FOUND: Certificat introuvable" });
    }
    if (statut !== 'REVOQUE') {
      return res.status(400).json({ erreur: "INVALID: Seul le statut REVOQUE est autorisé" });
    }
    if (certificate.statut === 'REVOQUE') {
      return res.status(400).json({ erreur: "INVALID: Ce certificat est déjà révoqué" });
    }
    certificate.statut = statut;
    res.status(200).json(certificate);
  } else {
    let conn;
    try {
      conn = await fabricModule.connect(req.org);
      const result = await conn.contract.submitTransaction(
        'UpdateCertificateStatus',
        String(id),
        String(statut)
      );
      const certificate = JSON.parse(Buffer.from(result).toString('utf8'));
      res.status(200).json(certificate);
    } catch (error) {
      const statusCode = handleFabricError(error);
      res.status(statusCode).json({ erreur: extractFabricErrorMessage(error) });
    } finally {
      if (conn) await fabricModule.disconnect(conn.gateway, conn.client);
    }
  }
});

// GET /certificates - Lister tous les certificats
app.get('/certificates', async (req, res) => {
  if (MODE === 'dummy') {
    res.status(200).json(certificates);
  } else {
    let conn;
    try {
      conn = await fabricModule.connect(req.org);
      const result = await conn.contract.evaluateTransaction('GetAllCertificates');
      const allCertificates = JSON.parse(Buffer.from(result).toString('utf8'));
      res.status(200).json(allCertificates);
    } catch (error) {
      res.status(500).json({ erreur: extractFabricErrorMessage(error) });
    } finally {
      if (conn) await fabricModule.disconnect(conn.gateway, conn.client);
    }
  }
});

// Démarrage du serveur
app.listen(PORT, () => {
  console.log(`API démarrée sur http://localhost:${PORT}`);
  console.log(`Mode: ${MODE === 'dummy' ? 'DONNÉES FACTICES (P4 peut commencer l\'interface)' : 'FABRIC (réseau réel)'}`);
  if (MODE === 'dummy') {
    console.log('Pour passer en mode Fabric: MODE=fabric npm start');
  }
});