// L'adaptateur lit le fichier de l'extension ; ici, l'app a donné son texte.
'use strict';
let code = '';
module.exports = { poser(t) { code = t; }, readFileSync: () => code };
