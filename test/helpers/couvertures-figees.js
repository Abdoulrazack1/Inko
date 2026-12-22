// Huit couvertures dessinées, toujours les mêmes, pour les captures : un aplat
// avec un rond ne disait rien d'une page dont les couvertures font l'image.
// Des formes seulement, aucun texte : une police changerait d'une machine à l'autre.
'use strict';

/** Une suite de nombres entre 0 et 1, la même à chaque fois pour une graine. */
function hasard(graine) {
    let x = graine * 9301 + 49297;
    return () => (x = (x * 1103515245 + 12345) % 2147483648) / 2147483648;
}
const n = (v) => Math.round(v * 10) / 10;
const serie = (combien, f) => Array.from({ length: combien }, (_, i) => f(i)).join('');
const degrade = (id, ...arrets) => `<linearGradient id="${id}" x1="0" y1="0" x2="0" y2="1">${arrets.map(([o, c]) => `<stop offset="${o}" stop-color="${c}"/>`).join('')}</linearGradient>`;
const etoiles = (graine, combien, haut, couleur) => { const h = hasard(graine); return serie(combien, () => `<circle cx="${n(h() * 300)}" cy="${n(h() * haut)}" r="${n(.5 + h() * 1.3)}" fill="${couleur}" opacity="${n(.3 + h() * .7)}"/>`); };
/** Une crête de montagne ou une vague, fermée par le bas de l'image. */
function crete(graine, base, ampleur, pas, couleur, courbe) {
    const h = hasard(graine); let d = `M0 450V${base}`, x = 0;
    while (x < 300) { const x2 = x + pas * (.7 + h() * .6), y = base - ampleur * (h() - .3); d += courbe ? `Q${n((x + x2) / 2)} ${n(y - ampleur * .4)} ${n(x2)} ${n(y)}` : `L${n(x2)} ${n(y)}`; x = x2; }
    return `<path d="${d}V450Z" fill="${couleur}"/>`;
}
const trame = (id, couleur, pas = 6, r = 1.5) => `<pattern id="${id}" width="${pas}" height="${pas}" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><circle cx="${pas / 2}" cy="${pas / 2}" r="${r}" fill="${couleur}"/></pattern>`;

const DESSINS = [
    // 0. Une barque sous une très grande lune.
    () => `<defs>${degrade('f', [0, '#0d1b3e'], [.55, '#33548c'], [1, '#0a1430'])}</defs><rect width="300" height="450" fill="url(#f)"/>${etoiles(3, 60, 250, '#fff')}
        <circle cx="186" cy="150" r="96" fill="#fbeecb"/><g fill="#e9d6a4" opacity=".7"><circle cx="150" cy="120" r="16"/><circle cx="212" cy="176" r="24"/><circle cx="206" cy="102" r="9"/></g>
        <path d="M0 268h300v182H0z" fill="#0b1735"/>${serie(15, (i) => `<rect x="${n(186 - 88 + i * 4 + (i % 3) * 5)}" y="${276 + i * 11}" width="${n(176 - i * 9)}" height="3" rx="1.5" fill="#fbeecb" opacity="${n(.85 - i * .05)}"/>`)}
        <path d="M58 322q52 26 118 0l-14 25H76z" fill="#050a1a"/><path d="M112 326v-50q0-13 9-13t9 13l5 50z" fill="#050a1a"/><circle cx="121" cy="256" r="9" fill="#050a1a"/><path d="M104 254l17-13 17 13z" fill="#d1532a"/><path d="M134 268l48 82" stroke="#050a1a" stroke-width="4"/>`,
    // 1. Le vent sur une colline, et un cerf-volant.
    () => `<rect width="300" height="450" fill="#f2e3c6"/><circle cx="78" cy="96" r="46" fill="#e8693a"/>${serie(9, (i) => `<path d="M-20 ${150 + i * 17}C70 ${100 + i * 20} 130 ${230 + i * 9} 320 ${116 + i * 21}" fill="none" stroke="${i % 3 ? '#2f7f83' : '#17494f'}" stroke-width="${7 - i * .5}" opacity="${n(.95 - i * .06)}"/>`)}
        ${crete(5, 342, 30, 90, '#17494f', true)}${crete(9, 392, 24, 70, '#0d2f35', true)}
        <path d="M212 58l30 22-22 34-32-24z" fill="#c22f2f"/><path d="M212 58l8 56M188 90l54-10" stroke="#f2e3c6" stroke-width="2"/><path d="M220 114q-14 60-66 104t-46 118" fill="none" stroke="#17494f" stroke-width="1.6"/>
        <path d="M98 376v-34q0-11 9-11t9 11v34z" fill="#c22f2f"/><circle cx="107" cy="324" r="8" fill="#0d2f35"/>`,
    // 2. Des montagnes à l'encre et un soleil rouge.
    () => `<defs>${trame('t', '#1a1a1a', 5, 1.1)}</defs><rect width="300" height="450" fill="#ece7dc"/><circle cx="150" cy="138" r="70" fill="#c8281e"/>
        ${crete(12, 236, 90, 44, '#9a978e')}${crete(21, 286, 100, 52, '#55534e')}<path d="M0 296h300v60H0z" fill="url(#t)" opacity=".5"/>${crete(34, 350, 80, 60, '#191919')}
        <path d="M150 366l-14 52h30zM146 352a7 7 0 1 0 10 0z" fill="#ece7dc"/><path d="M132 356l19-11 19 11z" fill="#c8281e"/><path d="M168 340l5 78" stroke="#ece7dc" stroke-width="3"/>`,
    // 3. Un atelier la nuit, une fenêtre allumée.
    () => `<defs>${degrade('f', [0, '#27180f'], [1, '#5a2f17'])}</defs><rect width="300" height="450" fill="url(#f)"/><path d="M66 60h168v190H66z" fill="#ffc764"/><path d="M66 60h168v190H66z" fill="none" stroke="#1a0e07" stroke-width="11"/><path d="M150 60v190M66 150h168" stroke="#1a0e07" stroke-width="8"/>
        <circle cx="198" cy="104" r="19" fill="#fff3cf"/><path d="M66 250l-66 150h300l-66-150z" fill="#ffc764" opacity=".2"/><path d="M20 330h260v14H20z" fill="#1a0e07"/><path d="M36 344h12v106H36zM252 344h12v106h-12z" fill="#1a0e07"/>
        <path d="M94 330v-34h22v34zM100 296l-6-42M106 296l2-52M111 296l10-40" fill="#d1532a" stroke="#1a0e07" stroke-width="4"/><path d="M178 330q-6-46 22-48l3-17 11 11h9l10-11 3 22q14 14 8 43z" fill="#1a0e07"/><path d="M242 326q26-6 20-40" fill="none" stroke="#1a0e07" stroke-width="7" stroke-linecap="round"/>`,
    // 4. La ville à minuit.
    () => { const h = hasard(44); return `<defs>${degrade('f', [0, '#1a0b3b'], [.6, '#7a2a80'], [1, '#f0567a'])}</defs><rect width="300" height="450" fill="url(#f)"/>${etoiles(8, 34, 150, '#ffd9f0')}<circle cx="222" cy="92" r="30" fill="#ffe3ef"/>
        ${serie(9, (i) => { const x = i * 35 - 8, haut = 170 + h() * 110; return `<path d="M${x} ${n(haut)}h32v${n(450 - haut)}h-32z" fill="#150a2e"/>${serie(18, (k) => (h() > .5 ? `<rect x="${x + 5 + (k % 3) * 9}" y="${n(haut + 10 + Math.floor(k / 3) * 16)}" width="5" height="8" fill="${h() > .3 ? '#ffd35c' : '#5ce1e6'}"/>` : ''))}`; })}
        <path d="M0 402h300v48H0z" fill="#0b0519"/><path d="M118 418v-40q0-12 11-12t11 12v40z" fill="#5ce1e6"/><circle cx="129" cy="354" r="10" fill="#0b0519"/><path d="M98 354q31-46 62 0z" fill="#f0567a"/>`; },
    // 5. Une lame, une grue de papier.
    () => `<defs>${trame('t', '#7d0f14', 7, 2)}</defs><rect width="300" height="450" fill="#c51f27"/><path d="M0 0h300L0 300z" fill="url(#t)" opacity=".75"/><path d="M-10 396L262 40l18 6L20 430z" fill="#f7f1e6"/><path d="M-10 396L262 40l5 2L0 410z" fill="#b9b3a7"/><path d="M34 340l26 22-44 58-32-20z" fill="#171313"/>
        <path d="M150 246l78-66-18 78 66 18-84 26-26 52-14-66-52-20z" fill="#fff"/><path d="M150 246l60 12-32 44zM210 258l66 18-84 26z" fill="#dcd5c8"/><path d="M228 180l-18 78-8-54z" fill="#eee8dc"/>`,
    // 6. Une librairie dans la brume.
    () => `<defs>${degrade('f', [0, '#cfe0d8'], [1, '#6d9c93'])}</defs><rect width="300" height="450" fill="url(#f)"/>${crete(61, 190, 60, 50, '#a4c4bb', true)}${crete(67, 240, 60, 60, '#7faaa1', true)}
        <path d="M70 400V226l80-54 80 54v174z" fill="#24423f"/><path d="M52 236l98-70 98 70-10 10-88-60-88 60z" fill="#c9592c"/><path d="M92 268h50v66H92zM158 268h50v66h-50z" fill="#ffdc8a"/><path d="M134 400v-46q0-16 16-16t16 16v46z" fill="#ffdc8a"/>
        ${serie(10, (i) => `<rect x="${94 + (i % 5) * 9.4}" y="${i < 5 ? 276 : 308}" width="6" height="${20 + (i * 7) % 6}" fill="${['#c9592c', '#24423f', '#3d6f9a'][i % 3]}"/><rect x="${160 + (i % 5) * 9.4}" y="${i < 5 ? 276 : 308}" width="6" height="${20 + (i * 5) % 6}" fill="${['#3d6f9a', '#c9592c', '#24423f'][i % 3]}"/>`)}
        <path d="M0 392q80-26 160-4t140-6v68H0z" fill="#e4efe9" opacity=".92"/><path d="M0 330q90 26 150 4t150 8v26q-80-20-150 2T0 356z" fill="#e4efe9" opacity=".4"/>`,
    // 7. Une orchidée noire.
    () => `<defs>${degrade('f', [0, '#efc3cf'], [1, '#a93d68'])}</defs><rect width="300" height="450" fill="url(#f)"/><path d="M150 450Q128 340 168 250" fill="none" stroke="#1c2a1f" stroke-width="7"/><path d="M144 396q-70-10-96-66 76-2 98 48zM150 420q64-6 92-58-70-6-94 40z" fill="#1c2a1f"/>
        <g transform="translate(158 186)">${[0, 72, 144, 216, 288].map((a) => `<path transform="rotate(${a})" d="M0 0C-46-34-44-112 0-128 44-112 46-34 0 0z" fill="${a % 144 ? '#1b0f1c' : '#2f1830'}"/>`).join('')}<path d="M-26 6Q0 62 26 6 14-16 0-16T-26 6z" fill="#e2477c"/><circle r="9" cy="-3" fill="#ffd35c"/></g>`,
];
/** La couverture n° `i`, en SVG. */
const couverture = (i) => `<svg xmlns="http://www.w3.org/2000/svg" width="300" height="450" viewBox="0 0 300 450">${DESSINS[i % DESSINS.length]()}</svg>`;

/** Une planche : des cases, une trame et des bulles, en noir et blanc. */
function planche(i) {
    const h = hasard(70 + i), cases = [[30, 30, 640, 290], [30, 340, 300, 300], [350, 340, 320, 300], [30, 660, 640, 310]];
    return `<svg xmlns="http://www.w3.org/2000/svg" width="700" height="1000" viewBox="0 0 700 1000"><defs>${trame('t', '#555', 7, 1.8)}</defs><rect width="700" height="1000" fill="#fff"/>${cases.map(([x, y, l, k], j) => {
        const sol = y + k * (.6 + h() * .2), tx = x + l * (.3 + h() * .4);
        return `<rect x="${x}" y="${y}" width="${l}" height="${k}" fill="${(i + j) % 3 ? '#fff' : '#1b1b1b'}"/>${(i + j) % 2 ? `<rect x="${x}" y="${y}" width="${l}" height="${n(sol - y)}" fill="url(#t)"/>` : ''}<path d="M${x} ${n(sol)}h${l}V${y + k}H${x}z" fill="${(i + j) % 3 ? '#1b1b1b' : '#fff'}"/>
            <path d="M${n(tx - 34)} ${n(sol + 20)}v-80q0-34 34-34t34 34v80z" fill="${(i + j) % 3 ? '#1b1b1b' : '#fff'}"/><circle cx="${n(tx)}" cy="${n(sol - 118)}" r="26" fill="${(i + j) % 3 ? '#1b1b1b' : '#fff'}"/>
            <ellipse cx="${n(x + l * (j % 2 ? .75 : .8))}" cy="${y + 52}" rx="54" ry="32" fill="#fff" stroke="#1b1b1b" stroke-width="3"/><path d="M${n(x + l * (j % 2 ? .75 : .8) - 30)} ${y + 45}h60m-52 14h44" stroke="#1b1b1b" stroke-width="4"/>
            <rect x="${x}" y="${y}" width="${l}" height="${k}" fill="none" stroke="#1b1b1b" stroke-width="5"/>`;
    }).join('')}</svg>`;
}

module.exports = { couverture, planche, nombre: DESSINS.length };
