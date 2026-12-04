'use strict';

const { Contract } = require('fabric-contract-api');

const ORG_EMETTEUR = 'Org1MSP';
const MENTIONS = ['Passable', 'Assez bien', 'Bien', 'Très bien'];
const STATUT_VALIDE = 'VALIDE';
const STATUT_REVOQUE = 'REVOQUE';

class CertificateContract extends Contract {

    // ---------- Fonctions du contrat (voir CONTRAT.md, section 4) ----------

    /**
     * Cree un certificat. Org1MSP seulement.
     * Retourne le certificat cree (JSON sous forme de texte).
     */
    async CreateCertificate(ctx, id, etudiant, diplome, mention, dateEmission) {
        const mspId = this._requireIssuer(ctx, 'seule Org1MSP peut créer un certificat');

        this._requireNotEmpty('id', id);
        this._requireNotEmpty('etudiant', etudiant);
        this._requireNotEmpty('diplome', diplome);
        this._requireNotEmpty('mention', mention);
        this._requireNotEmpty('dateEmission', dateEmission);

        if (!MENTIONS.includes(mention)) {
            throw new Error(`INVALID: mention doit valoir ${MENTIONS.join(', ')}`);
        }
        if (!this._isValidDate(dateEmission)) {
            throw new Error('INVALID: dateEmission doit être au format AAAA-MM-JJ');
        }

        if (await this._exists(ctx, id)) {
            throw new Error(`ALREADY_EXISTS: le certificat ${id} existe déjà`);
        }

        const certificate = {
            docType: 'certificate',
            ID: id,
            etudiant: etudiant,
            diplome: diplome,
            mention: mention,
            dateEmission: dateEmission,
            emetteur: mspId,
            statut: STATUT_VALIDE,
        };

        await ctx.stub.putState(id, Buffer.from(JSON.stringify(certificate)));
        return JSON.stringify(certificate);
    }

    /**
     * Lit un certificat. Org1MSP et Org2MSP.
     */
    async ReadCertificate(ctx, id) {
        this._requireNotEmpty('id', id);
        const certificate = await this._load(ctx, id);
        return JSON.stringify(certificate);
    }

    /**
     * Change le statut d'un certificat (REVOQUE seulement). Org1MSP seulement.
     */
    async UpdateCertificateStatus(ctx, id, nouveauStatut) {
        this._requireIssuer(ctx, 'seule Org1MSP peut modifier un certificat');

        this._requireNotEmpty('id', id);
        this._requireNotEmpty('nouveauStatut', nouveauStatut);

        if (nouveauStatut !== STATUT_REVOQUE) {
            throw new Error(`INVALID: nouveauStatut doit valoir ${STATUT_REVOQUE}`);
        }

        const certificate = await this._load(ctx, id);

        if (certificate.statut === STATUT_REVOQUE) {
            throw new Error(`INVALID: le certificat ${id} est déjà révoqué et ne peut plus être modifié`);
        }

        certificate.statut = STATUT_REVOQUE;
        await ctx.stub.putState(id, Buffer.from(JSON.stringify(certificate)));
        return JSON.stringify(certificate);
    }

    /**
     * Retourne tous les certificats (tableau JSON). Org1MSP et Org2MSP.
     */
    async GetAllCertificates(ctx) {
        const results = [];
        const iterator = await ctx.stub.getStateByRange('', '');
        try {
            let res = await iterator.next();
            while (!res.done) {
                if (res.value && res.value.value && res.value.value.length > 0) {
                    const text = Buffer.from(res.value.value).toString('utf8');
                    try {
                        const record = JSON.parse(text);
                        if (record.docType === 'certificate') {
                            results.push(record);
                        }
                    } catch (err) {
                        // valeur qui n'est pas du JSON : on l'ignore
                    }
                }
                res = await iterator.next();
            }
        } finally {
            await iterator.close();
        }
        return JSON.stringify(results);
    }

    // ---------- Fonctions internes (le prefixe _ les cache de l'API du contrat) ----------

    _requireIssuer(ctx, message) {
        const mspId = ctx.clientIdentity.getMSPID();
        if (mspId !== ORG_EMETTEUR) {
            throw new Error(`FORBIDDEN: ${message}`);
        }
        return mspId;
    }

    _requireNotEmpty(name, value) {
        if (value === undefined || value === null || String(value).trim() === '') {
            throw new Error(`INVALID: le champ ${name} est obligatoire`);
        }
    }

    _isValidDate(value) {
        if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) {
            return false;
        }
        const date = new Date(`${value}T00:00:00Z`);
        return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
    }

    async _exists(ctx, id) {
        const data = await ctx.stub.getState(id);
        return !!data && data.length > 0;
    }

    async _load(ctx, id) {
        const data = await ctx.stub.getState(id);
        if (!data || data.length === 0) {
            throw new Error(`NOT_FOUND: le certificat ${id} n'existe pas`);
        }
        return JSON.parse(Buffer.from(data).toString('utf8'));
    }
}

module.exports = CertificateContract;
