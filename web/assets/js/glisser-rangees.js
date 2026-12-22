// glisser-rangees.js — ranger des rangées en les glissant (DL-04, BIB-15)
// ------------------------------------------------------------
// À la souris comme au doigt, par la poignée seulement : le reste de la rangée
// continue de faire défiler la page. Au clavier, flèche haut ou bas sur la
// poignée. Les rangées (`.df-rangee`, voir rangees.css) ont toutes la même
// hauteur : le geste n'a qu'à compter.
(function () {
    'use strict';

    /** Ce qui défile autour de la liste : une fenêtre haute, sinon la page. */
    function defileur(el) {
        for (let n = el.parentElement; n && n !== document.body; n = n.parentElement) {
            if (n.scrollHeight > n.clientHeight + 1 && /auto|scroll/.test(getComputedStyle(n).overflowY)) return n;
        }
        return document.scrollingElement || document.documentElement;
    }

    /**
     * @param {HTMLElement} zone  contient une liste `.df-rangees`, qui peut être redessinée
     * @param {(id: string, rang: number|null) => void} poser  `null` : geste annulé ou sans effet
     * @returns {{ tenue: () => boolean }}
     */
    function glisserRangees(zone, poser) {
        let t = null;

        function calculer() {
            const max = (t.freres.length - 1) * t.pas;
            const y = Math.max(0, Math.min(max, t.y - t.prise - t.ul.getBoundingClientRect().top));
            t.a = Math.round(y / t.pas);
            t.li.style.transform = `translateY(${y - t.de * t.pas}px)`;
            t.freres.forEach((f, i) => {
                if (f === t.li) return;
                const decale = i > t.de && i <= t.a ? -t.pas : i < t.de && i >= t.a ? t.pas : 0;
                f.style.transform = decale ? `translateY(${decale}px)` : '';
            });
        }
        function suivre() {
            if (!t) return;
            // Au bord, ce qui défile suit.
            const b = t.boite === document.scrollingElement ? { top: 60, bottom: window.innerHeight } : t.boite.getBoundingClientRect();
            const basse = b.bottom - 72, haute = b.top + 72;
            if (t.y > basse) t.boite.scrollTop += Math.min(14, (t.y - basse) / 4);
            else if (t.y < haute) t.boite.scrollTop -= Math.min(14, (haute - t.y) / 4);
            calculer();
            requestAnimationFrame(suivre);
        }
        function finir(garder) {
            if (garder) calculer();
            const { li, ul, freres, de, a } = t;
            t = null;
            ul.classList.remove('df-glisse'); li.classList.remove('tenue');
            freres.forEach((f) => { f.style.transform = ''; });
            const bouge = garder && a !== de;
            if (bouge) window.MH.vibrer?.('leger');
            poser(li.dataset.id, bouge ? a : null);
        }

        zone.addEventListener('pointerdown', (e) => {
            const p = /** @type {Element} */ (e.target).closest?.('.df-poignee');
            if (!p || e.button || t) return;
            const li = p.closest('.df-rangee'), ul = li.parentElement, freres = [...ul.children], r = li.getBoundingClientRect();
            e.preventDefault();
            t = { li, ul, freres, pas: r.height, de: freres.indexOf(li), a: freres.indexOf(li), prise: e.clientY - r.top, y: e.clientY, boite: defileur(ul) };
            try { p.setPointerCapture(e.pointerId); } catch (err) { /* pointeur déjà relâché */ }
            ul.classList.add('df-glisse'); li.classList.add('tenue');
            const bouge = (ev) => { if (t) t.y = ev.clientY; };
            const lache = (ev) => {
                p.removeEventListener('pointermove', bouge);
                for (const type of ['pointerup', 'pointercancel']) p.removeEventListener(type, lache);
                document.removeEventListener('keydown', echap, true);
                finir(ev.type === 'pointerup');
            };
            const echap = (ev) => { if (ev.key === 'Escape') { ev.preventDefault(); ev.stopPropagation(); lache({ type: 'pointercancel' }); } };
            p.addEventListener('pointermove', bouge);
            for (const type of ['pointerup', 'pointercancel']) p.addEventListener(type, lache);
            document.addEventListener('keydown', echap, true);
            requestAnimationFrame(suivre);
        });

        zone.addEventListener('keydown', (e) => {
            const p = /** @type {Element} */ (e.target).closest?.('.df-poignee');
            if (!p || t || !['ArrowUp', 'ArrowDown'].includes(e.key)) return;
            e.preventDefault();
            const li = p.closest('.df-rangee'), n = li.parentElement.children.length, i = [...li.parentElement.children].indexOf(li);
            const j = i + (e.key === 'ArrowUp' ? -1 : 1);
            if (j >= 0 && j < n) poser(li.dataset.id, j);
        });

        return { tenue: () => !!t };
    }

    glisserRangees.POIGNEE = '<svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor" aria-hidden="true"><circle cx="9" cy="6" r="1.6"/><circle cx="15" cy="6" r="1.6"/><circle cx="9" cy="12" r="1.6"/><circle cx="15" cy="12" r="1.6"/><circle cx="9" cy="18" r="1.6"/><circle cx="15" cy="18" r="1.6"/></svg>';
    window.MH.glisserRangees = glisserRangees;
})();
