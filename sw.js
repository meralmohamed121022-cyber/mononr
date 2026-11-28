// ========================================================
// 🔔 Service Worker لمزامنة وتنبيهات المنبه في الخلفية (MWRS)
// يعمل حتى عند إغلاق التبويب من خلال نظام إشعارات الويندوز
// ========================================================

const CACHE_NAME = 'mwrs-cache-v1';

self.addEventListener('install', (event) => {
    self.skipWaiting();
    console.log('👷 Service Worker Installed');
});

self.addEventListener('activate', (event) => {
    event.waitUntil(self.clients.claim());
    console.log('👷 Service Worker Activated & Claimed Clients');
});

// استقبال طلب عرض إشعار من الصفحة أو من السيرفر
self.addEventListener('push', (event) => {
    let data = {};
    try {
        data = event.data ? event.data.json() : {};
    } catch (e) {
        data = { 
            title: '🚨 تنبيه موعد فحص مريض (MWRS)', 
            body: event.data ? event.data.text() : 'لديك منبه مستحق الآن في صيدلية وصفتي' 
        };
    }

    const title = data.title || '🚨 تنبيه موعد فحص مريض (MWRS)';
    const options = {
        body: data.body || 'لديك موعد منبه مستحق الآن في نظام وصفتي',
        icon: 'favicon.png',
        badge: 'favicon.png',
        tag: data.tag || ('alarm-' + Date.now()),
        renotify: true,
        requireInteraction: true, // يظل الإشعار ثابتاً في زاوية شاشة الويندوز حتى يضغط عليه الصيدلي
        vibrate: [300, 100, 300, 100, 300],
        data: {
            url: data.url || './?tab=patients&filter=today&alarm=1',
            patientId: data.patientId || null
        },
        actions: [
            { action: 'open', title: '🔍 فتح الملف فوراً' },
            { action: 'dismiss', title: '✖ إغلاق' }
        ]
    };

    event.waitUntil(
        self.registration.showNotification(title, options)
    );
});

// استقبال رسائل مباشرة من الصفحة لجدولة أو إطلاق إشعار فوري
self.addEventListener('message', (event) => {
    if (event.data && event.data.type === 'TRIGGER_NOTIFICATION') {
        const payload = event.data.payload || {};
        const title = payload.title || '🚨 تنبيه موعد فحص مريض (MWRS)';
        const options = {
            body: payload.body || 'لديك موعد منبه مستحق الآن في نظام وصفتي',
            icon: 'favicon.png',
            badge: 'favicon.png',
            tag: payload.tag || ('alarm-' + Date.now()),
            renotify: true,
            requireInteraction: true,
            vibrate: [300, 100, 300, 100, 300],
            data: {
                url: payload.url || './?tab=patients&filter=today',
                patientId: payload.patientId || null
            },
            actions: [
                { action: 'open', title: '🔍 فتح الملف فوراً' },
                { action: 'dismiss', title: '✖ إغلاق' }
            ]
        };

        event.waitUntil(
            self.registration.showNotification(title, options)
        );
    }
});

// التعامل مع الضغط على الإشعار في شاشة الويندوز
self.addEventListener('notificationclick', (event) => {
    event.notification.close();

    if (event.action === 'dismiss') {
        return;
    }

    const targetUrl = (event.notification.data && event.notification.data.url) 
        ? event.notification.data.url 
        : './?tab=patients&filter=today';

    event.waitUntil(
        clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clientList) => {
            // لو الموقع مفتوح في أي نافذة، نعمل له focus ونوجهه للرابط
            for (let i = 0; i < clientList.length; i++) {
                let client = clientList[i];
                if ('focus' in client) {
                    if (client.navigate) {
                        client.navigate(targetUrl);
                    }
                    return client.focus();
                }
            }
            // لو الموقع مقفول تماماً، نفتح نافذة جديدة بالرابط مباشرة
            if (clients.openWindow) {
                return clients.openWindow(targetUrl);
            }
        })
    );
});
