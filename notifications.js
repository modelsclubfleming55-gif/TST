// Notifications du Model's Club Fleming
// Module partagé par index.html et indoor.html.
// Les alertes sont affichées quand le site est ouvert (ou encore actif en arrière-plan).

const DEFAULTS = { enabled: false, mowing: true, presence: true, indoor: true, remind: true };

function loadPrefs() {
    try { return { ...DEFAULTS, ...JSON.parse(localStorage.getItem('notifPrefs') || '{}') }; }
    catch (e) { return { ...DEFAULTS }; }
}
function savePrefs(p) {
    try { localStorage.setItem('notifPrefs', JSON.stringify(p)); } catch (e) {}
}

function supported() { return 'Notification' in window; }

async function show(title, body, tag) {
    if (!supported() || Notification.permission !== 'granted') return;
    const opts = { body, tag, icon: 'images/icon-192.png', badge: 'images/icon-192.png' };
    try {
        if ('serviceWorker' in navigator) {
            const reg = await navigator.serviceWorker.getRegistration();
            if (reg) { await reg.showNotification(title, opts); return; }
        }
        new Notification(title, opts);
    } catch (e) { console.error('Notification:', e); }
}

function isoDate(d) {
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const dd = String(d.getDate()).padStart(2, '0');
    return `${d.getFullYear()}-${m}-${dd}`;
}


// '15:00' -> '15h', '16:30' -> '16h30'
function hourText(t) {
    const p = String(t).split(':');
    return Number(p[0]) + 'h' + (p[1] && p[1] !== '00' ? p[1] : '');
}
function rangeText(info) {
    return (info && info.start && info.end) ? ', ' + hourText(info.start) + ' à ' + hourText(info.end) : '';
}

function labelFR(dateKey) {
    const [y, m, d] = dateKey.split('-').map(Number);
    return new Date(y, m - 1, d).toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' });
}

/**
 * @param {object} o
 * @param {object} o.db           base Firebase Realtime Database
 * @param {Function} o.ref        fonction ref de Firebase
 * @param {Function} o.onValue    fonction onValue de Firebase
 * @param {Function} o.getUid     () => uid de l'utilisateur courant
 * @param {Function} o.getName    () => nom affiché de l'utilisateur courant
 * @param {HTMLElement} o.container élément où afficher le réglage
 */
export function initNotifications({ db, ref, onValue, getUid, getName, container }) {
    let prefs = loadPrefs();
    let unsubs = [];
    let timer = null;
    let latestFlights = null;

    const can = (cat) => prefs.enabled && prefs[cat] && supported() && Notification.permission === 'granted';

    // ---------- Interface ----------
    function render() {
        if (!container) return;
        container.innerHTML = '';
        const box = document.createElement('div');
        box.style.cssText = 'margin:12px auto; max-width:420px; padding:12px; background:#f8f9fa; border-left:4px solid #3498db; border-radius:6px; text-align:left; font-size:0.9rem;';

        const msg = (text) => { const p = document.createElement('p'); p.style.cssText = 'margin:0;'; p.textContent = text; box.appendChild(p); };
        const hint = (text) => { const p = document.createElement('p'); p.style.cssText = 'margin:8px 0 0; font-size:0.8rem; color:#667;'; p.textContent = text; box.appendChild(p); };

        if (!supported()) {
            msg('🔔 Notifications indisponibles sur ce navigateur.');
            hint("Sur iPhone : ouvrez le site dans Safari, appuyez sur Partager puis « Sur l'écran d'accueil », et lancez-le depuis l'icône.");
        } else if (Notification.permission === 'denied') {
            msg('🔕 Les notifications sont bloquées pour ce site.');
            hint("Autorisez-les dans les réglages du navigateur (icône cadenas à côté de l'adresse), puis rechargez la page.");
        } else if (!prefs.enabled || Notification.permission !== 'granted') {
            const btn = document.createElement('button');
            btn.type = 'button';
            btn.textContent = '🔔 Activer les notifications';
            btn.style.cssText = 'width:100%; padding:10px; border:none; border-radius:8px; background:#3498db; color:white; font-weight:bold; font-size:1rem; cursor:pointer;';
            btn.addEventListener('click', async () => {
                const result = await Notification.requestPermission();
                if (result === 'granted') {
                    prefs = { ...prefs, enabled: true };
                    savePrefs(prefs);
                    show('🔔 Notifications activées', "Vous serez prévenu des tontes, présences, inscriptions indoor et rappels.", 'welcome');
                }
                render();
            });
            box.appendChild(btn);
        } else {
            const title = document.createElement('p');
            title.style.cssText = 'margin:0 0 6px; font-weight:bold;';
            title.textContent = '🔔 Notifications activées';
            box.appendChild(title);

            const labels = {
                mowing: '🚜 Tonte en cours',
                presence: '🛩️ Membre au terrain',
                indoor: '🏟️ Inscriptions indoor des autres membres',
                remind: '⏰ Rappel la veille de mon indoor'
            };
            Object.entries(labels).forEach(([key, text]) => {
                const label = document.createElement('label');
                label.style.cssText = 'display:block; padding:4px 0; cursor:pointer;';
                const cb = document.createElement('input');
                cb.type = 'checkbox';
                cb.checked = !!prefs[key];
                cb.style.marginRight = '8px';
                cb.addEventListener('change', () => { prefs[key] = cb.checked; savePrefs(prefs); });
                label.appendChild(cb);
                label.appendChild(document.createTextNode(text));
                box.appendChild(label);
            });

            const off = document.createElement('button');
            off.type = 'button';
            off.textContent = 'Désactiver';
            off.style.cssText = 'margin-top:8px; padding:6px 12px; border:none; border-radius:6px; background:#95a5a6; color:white; cursor:pointer;';
            off.addEventListener('click', () => { prefs = { ...prefs, enabled: false }; savePrefs(prefs); render(); });
            box.appendChild(off);
            hint("Les alertes arrivent quand le site est ouvert ou récemment utilisé. Aucune alerte si le navigateur est complètement fermé.");
        }
        container.appendChild(box);
    }

    // ---------- Rappels ----------
    function checkReminders() {
        if (!can('remind') || !latestFlights) return;
        const uid = getUid();
        if (!uid) return;
        const today = new Date();
        const tomorrow = new Date(today.getFullYear(), today.getMonth(), today.getDate() + 1);
        [[isoDate(tomorrow), 'Demain'], [isoDate(today), "Aujourd'hui"]].forEach(([key, word]) => {
            if (latestFlights[key] && latestFlights[key][uid]) {
                const flag = 'notifRemind-' + key + '-' + word;
                let done = false;
                try { done = !!localStorage.getItem(flag); } catch (e) {}
                if (!done) {
                    try { localStorage.setItem(flag, '1'); } catch (e) {}
                    show('⏰ Vol indoor ' + word.toLowerCase(), `${word} : ${labelFR(key)}, 14h-18h, salle Vannier (Verdun). Vous êtes inscrit.`, 'remind-' + key);
                }
            }
        });
    }

    // ---------- Écoute de la base ----------
    function start() {
        if (unsubs.length) return;
        const myUid = () => getUid();

        // Tonte
        let firstMow = true, wasMowing = false;
        unsubs.push(onValue(ref(db, 'status/mowing'), (snap) => {
            const d = snap.val();
            const active = !!(d && d.active);
            if (!firstMow && active && !wasMowing && d.by !== getName() && can('mowing')) {
                show('🚜 Tonte en cours', `Tonte signalée par ${d.by || 'un membre'} : attention sur la piste.`, 'mowing');
            }
            wasMowing = active;
            firstMow = false;
        }, () => {}));

        // Présence au terrain
        let prevPresence = null;
        unsubs.push(onValue(ref(db, 'presence'), (snap) => {
            const data = snap.val() || {};
            if (prevPresence) {
                Object.entries(data).forEach(([uid, m]) => {
                    if (!prevPresence[uid] && uid !== myUid() && can('presence')) {
                        show('🛩️ Un membre est au terrain', `${m.name || 'Un membre'} vient de signaler sa présence.`, 'presence-' + uid);
                    }
                });
            }
            prevPresence = data;
        }, () => {}));

        // Inscriptions indoor
        let prevFlat = null;
        unsubs.push(onValue(ref(db, 'indoor_flights'), (snap) => {
            const data = snap.val() || {};
            latestFlights = data;
            const flat = {};
            Object.entries(data).forEach(([date, users]) => {
                Object.entries(users || {}).forEach(([uid, info]) => { flat[date + '|' + uid] = info; });
            });
            if (prevFlat && can('indoor')) {
                Object.entries(flat).forEach(([k, info]) => {
                    const [date, uid] = k.split('|');
                    if (!prevFlat[k] && uid !== myUid()) {
                        show('🏟️ Nouvelle inscription indoor', `${info.name || 'Un membre'} s'inscrit : ${labelFR(date)}${rangeText(info)}.`, 'indoor-' + k);
                    }
                });
                Object.entries(prevFlat).forEach(([k, info]) => {
                    const [date, uid] = k.split('|');
                    if (!flat[k] && uid !== myUid()) {
                        show('🏟️ Désinscription indoor', `${info.name || 'Un membre'} se désinscrit : ${labelFR(date)}.`, 'indoor-' + k);
                    }
                });
            }
            prevFlat = flat;
            checkReminders();
        }, () => {}));

        timer = setInterval(checkReminders, 30 * 60 * 1000);
    }

    function stop() {
        unsubs.forEach((u) => { try { u(); } catch (e) {} });
        unsubs = [];
        latestFlights = null;
        if (timer) { clearInterval(timer); timer = null; }
    }

    render();
    return { start, stop };
}
