const express = require('express');
const cors = require('cors');
let fabricModule = null;

// Charger le module Fabric seulement en mode Fabric
if (process.env.MODE === 'fabric') {
  fabricModule = require('./fabric');
}

const app = express();
const PORT = 3000;

// Mode : 'dummy' pour les données factices, 'fabric' pour le vrai réseau
const MODE = process.env.MODE || 'dummy';

// Middleware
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

// Appliquer la validation à toutes les routes
app.use(validateOrg);

// Gestionnaire d'erreurs Fabric
const handleFabricError = (error) => {
  const message = error.message || error.toString();

  if (message.includes('FORBIDDEN:')) {
    return 403;
  } else if (message.includes('NOT_FOUND:')) {
    return 404;
  } else if (message.includes('ALREADY_EXISTS:')) {
    return 409;
  } else if (message.includes('INVALID:')) {
    return 400;
  }
  return 500;
};

// Routes
// POST /certificates - Créer un certificat
app.post('/certificates', async (req, res) => {
  const { id, etudiant, diplome, mention, dateEmission } = req.body;

  if (MODE === 'dummy') {
    // Mode données factices
    if (!id || !etudiant || !diplome || !mention || !dateEmission) {
      return res.status(400).json({ erreur: "INVALID: Tous les champs sont obligatoires" });
    }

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

    const dateRegex = /^\d{4}-\d{2}-\d{2}$/;
    if (!dateRegex.test(dateEmission)) {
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
    // Mode Fabric
    try {
      const { contract, gateway } = await fabricModule.connect(req.org);

      const result = await contract.submitTransaction(
        'CreateCertificate',
        id,
        etudiant,
        diplome,
        mention,
        dateEmission
      );

      await fabricModule.disconnect(gateway);
      const certificate = JSON.parse(result.toString());
      res.status(201).json(certificate);
    } catch (error) {
      const statusCode = handleFabricError(error);
      res.status(statusCode).json({ erreur: error.message || "Erreur lors de la création" });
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
    try {
      const { contract, gateway } = await fabricModule.connect(req.org);

      const result = await contract.evaluateTransaction('ReadCertificate', id);

      await fabricModule.disconnect(gateway);
      const certificate = JSON.parse(result.toString());
      res.status(200).json(certificate);
    } catch (error) {
      const statusCode = handleFabricError(error);
      res.status(statusCode).json({ erreur: error.message || "Erreur lors de la lecture" });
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
    try {
      const { contract, gateway } = await fabricModule.connect(req.org);

      const result = await contract.submitTransaction('UpdateCertificateStatus', id, statut);

      await fabricModule.disconnect(gateway);
      const certificate = JSON.parse(result.toString());
      res.status(200).json(certificate);
    } catch (error) {
      const statusCode = handleFabricError(error);
      res.status(statusCode).json({ erreur: error.message || "Erreur lors de la mise à jour" });
    }
  }
});

// GET /certificates - Lister tous les certificats
app.get('/certificates', async (req, res) => {
  if (MODE === 'dummy') {
    res.status(200).json(certificates);
  } else {
    try {
      const { contract, gateway } = await fabricModule.connect(req.org);

      const result = await contract.evaluateTransaction('GetAllCertificates');

      await fabricModule.disconnect(gateway);
      const allCertificates = JSON.parse(result.toString());
      res.status(200).json(allCertificates);
    } catch (error) {
      res.status(500).json({ erreur: error.message || "Erreur lors de la liste" });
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
