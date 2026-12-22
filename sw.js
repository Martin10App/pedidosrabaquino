/* Service worker del portal de pedidos.
 *
 * Permite instalar el portal como aplicación y recibe los avisos push.
 * A propósito NO cachea nada: el portal muestra pedidos y stock, y servir una
 * copia vieja sería peor que avisar que no hay conexión.
 */

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));

self.addEventListener('fetch', (event) => {
  // La página se pide siempre preguntando si cambió: si no, el navegador podía
  // mostrar hasta 10 minutos la versión anterior. Lo demás pasa sin tocar.
  event.respondWith(event.request.mode === 'navigate'
    ? fetch(event.request, { cache: 'no-cache' })
    : fetch(event.request));
});

// Al tocar un aviso de Windows, enfocar el portal ya abierto o abrirlo. La
// pantalla usa el hash para llevar al usuario al primer pedido pendiente.
self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clients) => {
      const abierto = clients.find((client) => 'focus' in client);
      if (abierto) {
        abierto.postMessage({ type: 'IR_A_PENDIENTES' });
        return abierto.focus();
      }
      return self.clients.openWindow('./#pendientes');
    })
  );
});

/* Avisos push: los manda el servidor apenas entra un pedido nuevo, y llegan
   aunque el portal esté cerrado o el teléfono bloqueado. Sin esto el iPhone
   nunca avisaba: iOS congela la página en segundo plano y el portal no podía
   consultar si había pedidos. */
self.addEventListener('push', (event) => {
  let d = {};
  try {
    d = event.data ? event.data.json() : {};
  } catch (e) {
    d = { titulo: 'Pedidos Roma', cuerpo: event.data ? event.data.text() : '' };
  }
  const icono = self.registration.scope + 'icons/pedidos-roma-192.png';
  event.waitUntil(
    Promise.all([
      self.registration.showNotification(d.titulo || 'Pedidos Roma', {
        body: d.cuerpo || '',
        icon: icono,
        badge: icono,
        lang: 'es',
        tag: d.tag || 'pedidos',
        renotify: true,
        vibrate: [90, 45, 90],
        data: { url: d.url || './#pendientes' },
      }),
      // Si el portal está abierto, que se refresque en el acto.
      self.clients.matchAll({ type: 'window', includeUncontrolled: true })
        .then((lista) => lista.forEach((c) => c.postMessage({ type: 'REFRESCAR' })))
        .catch(() => {}),
    ])
  );
});

/* El navegador puede cambiar la suscripción por su cuenta (pasa en iPhone).
   Si no se avisa al servidor, los avisos dejan de llegar sin que nadie lo
   note. */
self.addEventListener('pushsubscriptionchange', (event) => {
  const vieja = event.oldSubscription;
  if (!vieja || !vieja.endpoint) return;   // lo resuelve la página al abrirse
  event.waitUntil((async () => {
    try {
      const nueva = event.newSubscription || await self.registration.pushManager.subscribe(
        vieja.options ? vieja.options : { userVisibleOnly: true });
      if (!nueva) return;
      const j = nueva.toJSON();
      await fetch('/api/rabaquino/push', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ renovar_de: vieja.endpoint, endpoint: j.endpoint, keys: j.keys }),
      });
    } catch (e) {}
  })());
});
