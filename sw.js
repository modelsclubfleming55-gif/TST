// Nom du cache (incrémentez v1, v2, etc. lors de modifications majeures)
const CACHE_NAME = 'aero-club-v15';

// Liste des fichiers à mettre en cache pour le mode hors-ligne
const ASSETS_TO_CACHE = [
    './',
    './index.html',
    './site.css',
    './membres.html',
    './indoor.html',
    './notifications.js',
    './style.css',
    './manifest.json',
    './images/logo.jpg',
    './images/icon-192.png',
    './images/icon-512.png',
    './images/ecolage.png',
    './images/entraide.jpg',
    './images/sallegri.jpg',
    './images/sallevannier.jpg',
    './images/terrain.jpg',
    './images/interclub.jpg',
    './images/airdoudou.jpg',
    './images/terrainvol.jpg',   
    './documents/juin 2026.pdf',
    './documents/juillet 2026.pdf',
     './documents/septembre 2026.pdf',
     './documents/novembre 2026.pdf',
    './documents/reglement2026.pdf',
    './documents/air doudou 2026.pdf'
];

// 1. Événement d'INSTALLATION : On stocke les fichiers
self.addEventListener('install', (event) => {
    // FORCE L'INSTALLATION IMMÉDIATE
    self.skipWaiting(); 

    event.waitUntil(
        caches.open(CACHE_NAME)
            .then((cache) => {
                console.log('Service Worker: Mise en cache des fichiers statiques');
                // Un fichier manquant ne doit pas faire échouer toute l'installation
                return Promise.all(ASSETS_TO_CACHE.map((url) =>
                    cache.add(url).catch((err) => console.warn('Service Worker: non mis en cache', url, err))
                ));
            })
    );
});

// 2. Événement d'ACTIVATION : On nettoie les vieux caches
self.addEventListener('activate', (event) => {
    event.waitUntil(
        caches.keys().then((cacheNames) => {
            return Promise.all(
                cacheNames.map((cache) => {
                    if (cache !== CACHE_NAME) {
                        console.log('Service Worker: Nettoyage de l\'ancien cache', cache);
                        return caches.delete(cache);
                    }
                })
            );
        }).then(() => {
            // PREND LE CONTRÔLE DES PAGES OUVERTES IMMÉDIATEMENT
            return self.clients.claim();
        })
    );
});

// 3. Événement FETCH : réseau d'abord (pages toujours à jour), cache en secours hors-ligne
self.addEventListener('fetch', (event) => {
    if (event.request.method !== 'GET' || !event.request.url.startsWith(self.location.origin)) return;
    event.respondWith(
        fetch(event.request)
            .then((response) => {
                const copy = response.clone();
                caches.open(CACHE_NAME).then((cache) => cache.put(event.request, copy)).catch(() => {});
                return response;
            })
            .catch(() => caches.match(event.request))
    );
    // Les requêtes Firebase et OpenWeather (autres origines) passent directement par le réseau
});

// 4. Clic sur une notification : ouvre (ou ramène au premier plan) le site
self.addEventListener('notificationclick', (event) => {
    event.notification.close();
    event.waitUntil(
        self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((list) => {
            for (const client of list) {
                if ('focus' in client) return client.focus();
            }
            return self.clients.openWindow('./');
        })
    );
});
