// `axios.request`, tel que server/lib/romans/bibliotheques.js s'en sert : la
// demande part à l'app, qui la fait par le client natif du téléphone.
'use strict';
const attente = new Map();
let prochain = 1;

/** Le corps en octets, avec le type que `fetch` lui donnerait. */
async function corpsDe(data, entetes) {
    if (data === undefined || data === null) return null;
    const r = new Request('https://x.invalid/', { method: 'POST', body: data });
    const type = typeof data === 'string' ? 'application/x-www-form-urlencoded' : r.headers.get('content-type');
    if (type && !Object.keys(entetes).some((k) => k.toLowerCase() === 'content-type')) entetes['Content-Type'] = type;
    return self.Buffer.from(await r.arrayBuffer()).toString('base64');
}

async function request({ url, method, headers, data, timeout }) {
    const entetes = { ...headers }, id = prochain++, corps = await corpsDe(data, entetes);
    const m = await new Promise((ok, non) => {
        attente.set(id, { ok, non });
        self.postMessage({ type: 'demande', id, url, method, headers: entetes, corps, timeout });
    });
    return { status: m.status, headers: m.headers, data: self.Buffer.from(m.donnees, 'base64'), request: { res: { responseUrl: m.url } } };
}
function recevoir(m) {
    const a = attente.get(m.id);
    if (!a) return;
    attente.delete(m.id);
    if (m.erreur) a.non(Object.assign(new Error(m.erreur.message), { code: m.erreur.code, status: m.erreur.status }));
    else a.ok(m);
}
module.exports = { request, recevoir };
