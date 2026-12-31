// api-admin.js — ce que les réglages de l'administrateur demandent au hub : comptes, invitations, limites, dossiers
//
// Une partie de `API`, à part : seuls Paramètres et « Qui lit ? » s'en servent (C22).
(function () {
    'use strict';
    const { appel, lire } = API.sources;
    Object.assign(API, {
        // ── Administration & modération (role=admin) ──
        admin: {
            stats:         ()              => lire('/admin/stats'),
            users:         (q = '')        => lire('/admin/users' + (q ? '?q=' + encodeURIComponent(q) : '')),
            setRole:       (id, role)      => appel('PUT', '/admin/users/' + id + '/role', { role }),
            setBan:        (id, banned)    => appel('PUT', '/admin/users/' + id + '/ban', { banned }),
            reports:       (status = 'open') => lire('/admin/reports?status=' + encodeURIComponent(status)),
            resolveReport: (id, action)    => appel('POST', '/admin/reports/' + id + '/resolve', { action }),
            // CPT-05 : mode d'inscription et liens d'invitation.
            inscriptions:      ()          => lire('/admin/inscriptions'),
            reglerInscriptions: (mode)     => appel('PUT', '/admin/inscriptions', { mode }),
            inviter:           (d = {})    => appel('POST', '/admin/invitations', d),
            retirerInvitation: (id)        => appel('DELETE', '/admin/invitations/' + encodeURIComponent(id)),
            // CPT-11 : profil enfant d'un compte.
            parental:        (id)          => lire('/admin/users/' + id + '/parental'),
            reglerParental:  (id, reglage) => appel('PUT', '/admin/users/' + id + '/parental', reglage),
            retirerParental: (id)          => appel('DELETE', '/admin/users/' + id + '/parental'),
            // CPT-15 : quota d'imports et sources permises d'un compte.
            quotas:          (id)          => lire('/admin/users/' + id + '/quotas'),
            reglerQuotas:    (id, limites) => appel('PUT', '/admin/users/' + id + '/quotas', limites),
            retirerQuotas:   (id)          => appel('DELETE', '/admin/users/' + id + '/quotas'),
        },
        // FMT-02 : dossiers du hub indexés sans copie (administrateur, depuis le hub).
        dossiers: {
            liste:    ()       => lire('/admin/dossiers'),
            ajouter:  (chemin) => appel('POST', '/admin/dossiers', { chemin }),
            analyser: (id)     => appel('POST', '/admin/dossiers/' + encodeURIComponent(id) + '/analyser', {}),
            retirer:  (id)     => appel('DELETE', '/admin/dossiers/' + encodeURIComponent(id)),
        },
    });
})();
