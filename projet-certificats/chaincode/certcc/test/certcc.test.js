'use strict';

const { expect } = require('chai');
const sinon = require('sinon');
const CertificateContract = require('../lib/certcc');

// Faux registre en memoire + faux contexte Fabric : aucun reseau ni Docker necessaire.
function makeCtx(mspId, store) {
    const state = store || new Map();
    const stub = {
        getState: sinon.stub().callsFake(async (key) => {
            return state.has(key) ? Buffer.from(state.get(key)) : Buffer.alloc(0);
        }),
        putState: sinon.stub().callsFake(async (key, value) => {
            state.set(key, Buffer.from(value).toString('utf8'));
        }),
        getStateByRange: sinon.stub().callsFake(async () => {
            const entries = Array.from(state.entries()).sort((a, b) => a[0].localeCompare(b[0]));
            let i = 0;
            return {
                next: async () => {
                    if (i < entries.length) {
                        const [key, value] = entries[i++];
                        return { value: { key, value: Buffer.from(value) }, done: false };
                    }
                    return { value: undefined, done: true };
                },
                close: async () => {},
            };
        }),
    };
    return {
        stub,
        clientIdentity: { getMSPID: () => mspId },
        state,
    };
}

async function expectError(promise, prefix) {
    try {
        await promise;
    } catch (err) {
        expect(err.message).to.match(new RegExp(`^${prefix}`));
        return;
    }
    throw new Error(`Une erreur ${prefix} était attendue, mais aucune n'a été levée`);
}

const VALID = ['CERT-001', 'Amina Benali', 'Licence en informatique', 'Bien', '2026-06-30'];

describe('CertificateContract', () => {
    let contract;
    let org1;
    let org2;

    beforeEach(() => {
        contract = new CertificateContract();
        const shared = new Map();
        org1 = makeCtx('Org1MSP', shared);
        org2 = makeCtx('Org2MSP', shared);
    });

    describe('CreateCertificate', () => {
        it('Org1 cree un certificat (scenario 1)', async () => {
            const result = JSON.parse(await contract.CreateCertificate(org1, ...VALID));
            expect(result).to.deep.equal({
                docType: 'certificate',
                ID: 'CERT-001',
                etudiant: 'Amina Benali',
                diplome: 'Licence en informatique',
                mention: 'Bien',
                dateEmission: '2026-06-30',
                emetteur: 'Org1MSP',
                statut: 'VALIDE',
            });
            expect(org1.state.has('CERT-001')).to.equal(true);
        });

        it('Org2 ne peut pas creer (scenario 5)', async () => {
            await expectError(contract.CreateCertificate(org2, ...VALID), 'FORBIDDEN:');
            expect(org2.state.size).to.equal(0);
        });

        it('refuse un ID deja utilise (scenario 6)', async () => {
            await contract.CreateCertificate(org1, ...VALID);
            await expectError(contract.CreateCertificate(org1, ...VALID), 'ALREADY_EXISTS:');
        });

        it('refuse un champ obligatoire vide', async () => {
            await expectError(
                contract.CreateCertificate(org1, 'CERT-002', '', 'Licence', 'Bien', '2026-06-30'),
                'INVALID:'
            );
            await expectError(
                contract.CreateCertificate(org1, '  ', 'Amina', 'Licence', 'Bien', '2026-06-30'),
                'INVALID:'
            );
        });

        it('refuse une mention hors liste', async () => {
            await expectError(
                contract.CreateCertificate(org1, 'CERT-002', 'Amina', 'Licence', 'Excellent', '2026-06-30'),
                'INVALID:'
            );
        });

        it('accepte toutes les mentions de la liste', async () => {
            const mentions = ['Passable', 'Assez bien', 'Bien', 'Très bien'];
            for (let i = 0; i < mentions.length; i++) {
                const res = JSON.parse(
                    await contract.CreateCertificate(org1, `CERT-10${i}`, 'Amina', 'Licence', mentions[i], '2026-06-30')
                );
                expect(res.mention).to.equal(mentions[i]);
            }
        });

        it('refuse une date au mauvais format', async () => {
            await expectError(
                contract.CreateCertificate(org1, 'CERT-002', 'Amina', 'Licence', 'Bien', '30/06/2026'),
                'INVALID:'
            );
            await expectError(
                contract.CreateCertificate(org1, 'CERT-003', 'Amina', 'Licence', 'Bien', '2026-13-45'),
                'INVALID:'
            );
        });
    });

    describe('ReadCertificate', () => {
        it('Org1 consulte un certificat (scenario 2)', async () => {
            await contract.CreateCertificate(org1, ...VALID);
            const cert = JSON.parse(await contract.ReadCertificate(org1, 'CERT-001'));
            expect(cert.ID).to.equal('CERT-001');
        });

        it('Org2 voit le meme certificat (scenario 3)', async () => {
            await contract.CreateCertificate(org1, ...VALID);
            const fromOrg1 = await contract.ReadCertificate(org1, 'CERT-001');
            const fromOrg2 = await contract.ReadCertificate(org2, 'CERT-001');
            expect(fromOrg2).to.equal(fromOrg1);
        });

        it('refuse un ID inconnu (scenario 7)', async () => {
            await expectError(contract.ReadCertificate(org1, 'CERT-999'), 'NOT_FOUND:');
        });
    });

    describe('UpdateCertificateStatus', () => {
        it('Org1 revoque, Org2 voit REVOQUE (scenario 4)', async () => {
            await contract.CreateCertificate(org1, ...VALID);
            const updated = JSON.parse(await contract.UpdateCertificateStatus(org1, 'CERT-001', 'REVOQUE'));
            expect(updated.statut).to.equal('REVOQUE');

            const seenByOrg2 = JSON.parse(await contract.ReadCertificate(org2, 'CERT-001'));
            expect(seenByOrg2.statut).to.equal('REVOQUE');
        });

        it('Org2 ne peut pas modifier', async () => {
            await contract.CreateCertificate(org1, ...VALID);
            await expectError(contract.UpdateCertificateStatus(org2, 'CERT-001', 'REVOQUE'), 'FORBIDDEN:');
            const cert = JSON.parse(await contract.ReadCertificate(org1, 'CERT-001'));
            expect(cert.statut).to.equal('VALIDE');
        });

        it('refuse un statut different de REVOQUE', async () => {
            await contract.CreateCertificate(org1, ...VALID);
            await expectError(contract.UpdateCertificateStatus(org1, 'CERT-001', 'VALIDE'), 'INVALID:');
            await expectError(contract.UpdateCertificateStatus(org1, 'CERT-001', 'AUTRE'), 'INVALID:');
        });

        it('refuse un ID inconnu', async () => {
            await expectError(contract.UpdateCertificateStatus(org1, 'CERT-999', 'REVOQUE'), 'NOT_FOUND:');
        });

        it('un certificat revoque est definitif', async () => {
            await contract.CreateCertificate(org1, ...VALID);
            await contract.UpdateCertificateStatus(org1, 'CERT-001', 'REVOQUE');
            await expectError(contract.UpdateCertificateStatus(org1, 'CERT-001', 'REVOQUE'), 'INVALID:');
        });
    });

    describe('GetAllCertificates', () => {
        it('retourne un tableau vide si le registre est vide', async () => {
            const all = JSON.parse(await contract.GetAllCertificates(org1));
            expect(all).to.deep.equal([]);
        });

        it('retourne tous les certificats, pour Org1 comme pour Org2', async () => {
            await contract.CreateCertificate(org1, ...VALID);
            await contract.CreateCertificate(org1, 'CERT-002', 'Youssef Alami', 'Master en réseaux', 'Très bien', '2026-07-15');

            const fromOrg1 = JSON.parse(await contract.GetAllCertificates(org1));
            const fromOrg2 = JSON.parse(await contract.GetAllCertificates(org2));

            expect(fromOrg1).to.have.length(2);
            expect(fromOrg2).to.deep.equal(fromOrg1);
            expect(fromOrg1.map((c) => c.ID)).to.deep.equal(['CERT-001', 'CERT-002']);
        });
    });
});
