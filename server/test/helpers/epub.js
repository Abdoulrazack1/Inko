// Un EPUB d'essai, fabriqué à la volée : deux fichiers, trois chapitres, une image.
'use strict';
const zlib = require('zlib');
const { png } = require('../../../test/helpers/archives');
const PNG = png([10, 120, 200]);

/** Archive ZIP. `fichiers` : [[chemin, contenu]]. */
function zipDe(fichiers) {
    const parties = [], repertoire = [];
    let decalage = 0;
    for (const [nom, contenu] of fichiers) {
        const n = Buffer.from(nom), brut = Buffer.from(contenu), comp = zlib.deflateRawSync(brut);
        const commun = Buffer.alloc(26);
        commun.writeUInt16LE(20, 0); commun.writeUInt16LE(0x0800, 2); commun.writeUInt16LE(8, 4);
        commun.writeUInt32LE(zlib.crc32(brut) >>> 0, 10); commun.writeUInt32LE(comp.length, 14); commun.writeUInt32LE(brut.length, 18); commun.writeUInt16LE(n.length, 22);
        const tete = Buffer.concat([Buffer.from([0x50, 0x4b, 3, 4]), commun, n, comp]);
        const fin = Buffer.alloc(14); fin.writeUInt32LE(decalage, 10);
        repertoire.push(Buffer.concat([Buffer.from([0x50, 0x4b, 1, 2, 20, 0]), commun, fin, n]));
        parties.push(tete); decalage += tete.length;
    }
    const rep = Buffer.concat(repertoire), fin = Buffer.alloc(22);
    fin.writeUInt32LE(0x06054b50, 0); fin.writeUInt16LE(fichiers.length, 8); fin.writeUInt16LE(fichiers.length, 10); fin.writeUInt32LE(rep.length, 12); fin.writeUInt32LE(decalage, 16);
    return Buffer.concat([...parties, rep, fin]);
}

function livre({ protege = false, sommaire = true, corps = null } = {}) {
    const page = (b) => `<?xml version="1.0" encoding="utf-8"?><!DOCTYPE html><html xmlns="http://www.w3.org/1999/xhtml"><head><title>x</title><script src="a.js"/><style>p{color:red}</style></head><body><div class="tout">${b}</div></body></html>`;
    return zipDe([
        ['mimetype', 'application/epub+zip'],
        ...(protege ? [['META-INF/license.lcpl', '{}']] : []),
        ['META-INF/container.xml', '<container><rootfiles><rootfile full-path="OEBPS/livre.opf" media-type="application/oebps-package+xml"/></rootfiles></container>'],
        ['OEBPS/livre.opf', `<package xmlns:dc="http://purl.org/dc/elements/1.1/"><metadata><dc:title>Le titre</dc:title><dc:creator>Une Autrice</dc:creator><dc:language>fr-FR</dc:language><dc:date>1901-05</dc:date><dc:description>&lt;p&gt;Du livre&lt;/p&gt;</dc:description><meta name="cover" content="img"/></metadata>
          <manifest><item id="p1" href="textes/un%20.xhtml" media-type="application/xhtml+xml"/><item id="p2" href="textes/deux.xhtml" media-type="application/xhtml+xml"/><item id="p3" href="textes/trois.xhtml" media-type="application/xhtml+xml"/>
          <item id="img" href="images/carte.png" media-type="image/png"/>${sommaire ? '<item id="nav" href="nav.xhtml" properties="nav" media-type="application/xhtml+xml"/>' : ''}</manifest>
          <spine><itemref idref="p1"/><itemref idref="p2"/><itemref idref="p3"/><itemref idref="absent"/></spine></package>`],
        ['OEBPS/nav.xhtml', page('<nav epub:type="landmarks"><a href="textes/deux.xhtml">Repère</a></nav><nav epub:type="toc"><ol><li><a href="textes/un%20.xhtml#c1">Chapitre premier</a></li><li><a href="textes/un%20.xhtml#c2">Chapitre II</a></li><li><a href="textes/un%20.xhtml#c2">Doublon</a></li><li><a href="textes/trois.xhtml">Chapitre III</a></li></ol></nav>')],
        ['OEBPS/textes/un .xhtml', page(corps || `<h1>Le titre</h1><h2><a id="c1"/>Chapitre premier</h2><p onclick="alert(1)">Un <em>début</em>, l&rsquo;&eacute;t&eacute;&nbsp;! <a href="javascript:alert(2)">lien</a></p>
          <h2 id="c2">Chapitre II</h2><div class="para">Deuxième texte</div><p><img src="../images/carte.png" alt="Une &lt;carte&gt;" onerror="alert(3)"/><img src="https://espion.exemple/x.png"/></p><script>alert(4)</script>`)],
        ['OEBPS/textes/deux.xhtml', page('<p>Suite dans un autre fichier</p><iframe src="https://espion.exemple"></iframe>')],
        ['OEBPS/textes/trois.xhtml', page('<h2>Chapitre III</h2><p>Troisième</p>')],
        ['OEBPS/images/carte.png', PNG], ['OEBPS/images/autre.png', PNG],
    ]);
}

module.exports = { zipDe, livre, PNG };
