// Synergy Tool Coda - service worker per le notifiche push
self.addEventListener('install', (e) => { self.skipWaiting(); });
self.addEventListener('activate', (e) => { e.waitUntil(self.clients.claim()); });

self.addEventListener('push', (e) => {
  let d = { title: 'Synergy Tool Coda', body: '' };
  try { d = e.data ? e.data.json() : d; }
  catch (err) { try { d = { title: 'Synergy Tool Coda', body: e.data.text() }; } catch (e2) {} }
  const opts = {
    body: d.body || '',
    icon: '/icon.png',
    badge: '/icon.png',
    vibrate: [250, 120, 250, 120, 400],
    tag: d.tag || 'synergy-coda',
    renotify: true,
    requireInteraction: true,
    data: { url: d.url || '/' },
  };
  e.waitUntil(self.registration.showNotification(d.title || 'Synergy Tool Coda', opts));
});

self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const url = (e.notification.data && e.notification.data.url) || '/';
  e.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((list) => {
      for (const c of list) {
        if ('focus' in c) { if (c.navigate) { try { c.navigate(url); } catch (x) {} } return c.focus(); }
      }
      if (self.clients.openWindow) return self.clients.openWindow(url);
    })
  );
});
