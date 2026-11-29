const webpush = require('web-push');

const SUPABASE_URL = process.env.SUPABASE_URL || 'https://gmymnsvwavfmhyzjjchv.supabase.co';
const SUPABASE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_ANON_KEY || 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImdteW1uc3Z3YXZmbWh5empqY2h2Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3Njg5OTQ0MjcsImV4cCI6MjA4NDU3MDQyN30.CrzfV5R9kSSlvZY3XhFVtxbrlr-qupzRtImGLmp7cf4';

const VAPID_PUBLIC_KEY = process.env.VAPID_PUBLIC_KEY || 'BFI7jCWgRmdTrMoVOGbg_ehjIvzSBVYxUmPMvJX9rOaHVuGwQ7g_xjBDrA96B2JZwL2sAlZ2cSsWrEE9zSp3nNQ';
const VAPID_PRIVATE_KEY = process.env.VAPID_PRIVATE_KEY || '';
const VAPID_SUBJECT = process.env.VAPID_SUBJECT || 'mailto:admin@mononr.vercel.app';

function getRiyadhTimeString() {
    // توقيت السعودية UTC+3 مطابق لتنسيق sensor_reminder (YYYY-MM-DDTHH:MM)
    const riyadh = new Date(Date.now() + 3 * 60 * 60 * 1000);
    const yyyy = riyadh.getUTCFullYear();
    const mm = String(riyadh.getUTCMonth() + 1).padStart(2, '0');
    const dd = String(riyadh.getUTCDate()).padStart(2, '0');
    const hh = String(riyadh.getUTCHours()).padStart(2, '0');
    const min = String(riyadh.getUTCMinutes()).padStart(2, '0');
    return `${yyyy}-${mm}-${dd}T${hh}:${min}`;
}

async function supabaseFetch(path, options = {}) {
    const res = await fetch(`${SUPABASE_URL}/rest/v1/${path}`, {
        ...options,
        headers: {
            'apikey': SUPABASE_KEY,
            'Authorization': `Bearer ${SUPABASE_KEY}`,
            'Content-Type': 'application/json',
            ...(options.headers || {})
        }
    });
    if (!res.ok) {
        const text = await res.text();
        throw new Error(`Supabase error ${res.status}: ${text}`);
    }
    const contentType = res.headers.get('content-type') || '';
    if (contentType.includes('application/json')) {
        return res.json();
    }
    return null;
}

module.exports = async function handler(req, res) {
    // التحقق الاختياري من مفتاح الحماية إذا تم إعداده في Vercel
    const cronSecret = process.env.CRON_SECRET;
    if (cronSecret && req.query.key !== cronSecret && req.headers['authorization'] !== `Bearer ${cronSecret}`) {
        return res.status(401).json({ error: 'Unauthorized' });
    }

    if (!VAPID_PRIVATE_KEY) {
        return res.status(500).json({ error: 'Missing VAPID_PRIVATE_KEY environment variable in Vercel' });
    }

    webpush.setVapidDetails(VAPID_SUBJECT, VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY);

    const currentTimeStr = getRiyadhTimeString();

    try {
        // 1. استعلام خفيف جداً عن المرضى المستحقين في هذه الدقيقة فقط
        const duePatients = await supabaseFetch(
            `patients?sensor_reminder=eq.${encodeURIComponent(currentTimeStr)}&select=id,national_id,patient_name,pharmacy_id,sensor_reminder`
        );

        // إذا لم يوجد منبه في هذه الدقيقة، ننهي الطلب فوراً بأقل استهلاك ممكن
        if (!duePatients || duePatients.length === 0) {
            return res.status(200).json({ ok: true, checkedAt: currentTimeStr, dueCount: 0, sent: 0 });
        }

        // 2. جلب اشتراكات المتصفحات للصيدليات المعنية فقط (يدعم pharmacy_id أو pharmacy_code)
        const pharmacyIds = [...new Set(duePatients.map(p => p.pharmacy_id).filter(Boolean).map(String))];
        if (pharmacyIds.length === 0) {
            return res.status(200).json({ ok: true, checkedAt: currentTimeStr, dueCount: duePatients.length, sent: 0 });
        }

        // جلب pharmacy_code المقابل لكل pharmacy_id لضمان التطابق في جميع الحالات
        const idFilter = pharmacyIds.map(id => `"${id.replace(/"/g, '')}"`).join(',');
        const pharmacies = await supabaseFetch(
            `pharmacies?id=in.(${encodeURIComponent(idFilter)})&select=id,pharmacy_code`
        ).catch(() => []);

        const idToCodes = {};
        const allKeys = new Set(pharmacyIds);
        for (const ph of (pharmacies || [])) {
            const keys = [String(ph.id)];
            if (ph.pharmacy_code) {
                keys.push(String(ph.pharmacy_code));
                allKeys.add(String(ph.pharmacy_code));
            }
            idToCodes[String(ph.id)] = keys;
        }

        const inFilter = [...allKeys].map(k => `"${k.replace(/"/g, '')}"`).join(',');
        const subscriptions = await supabaseFetch(
            `push_subscriptions?pharmacy_code=in.(${encodeURIComponent(inFilter)})&select=id,pharmacy_code,endpoint,p256dh,auth`
        );

        if (!subscriptions || subscriptions.length === 0) {
            return res.status(200).json({ ok: true, checkedAt: currentTimeStr, dueCount: duePatients.length, sent: 0, note: 'No subscribed browsers' });
        }

        let sentCount = 0;
        const expiredIds = [];

        // 3. إرسال إشعار Web Push لكل متصفح مشترك في نفس الصيدلية
        for (const patient of duePatients) {
            const validKeys = idToCodes[String(patient.pharmacy_id)] || [String(patient.pharmacy_id)];
            const targetSubs = subscriptions.filter(s => validKeys.includes(String(s.pharmacy_code)));
            const payload = JSON.stringify({
                title: `🚨 منبه مستحق: ${patient.national_id || ''}`,
                body: `المريض ${patient.patient_name || patient.national_id || ''} مستحق للفحص الآن. اضغط لفتح الملف.`,
                tag: `alarm-${patient.id}-${currentTimeStr}`,
                patientId: patient.id,
                url: `./?tab=patients&filter=today&search=${encodeURIComponent(patient.national_id || '')}`
            });

            await Promise.all(targetSubs.map(async (sub) => {
                const pushSubscription = {
                    endpoint: sub.endpoint,
                    keys: {
                        p256dh: sub.p256dh,
                        auth: sub.auth
                    }
                };
                try {
                    await webpush.sendNotification(pushSubscription, payload);
                    sentCount++;
                } catch (err) {
                    // حذف الاشتراكات المنتهية تلقائياً لتبقى قاعدة البيانات نظيفة
                    if (err.statusCode === 404 || err.statusCode === 410) {
                        expiredIds.push(sub.id);
                    } else {
                        console.error('Push send error:', err.statusCode || err.message);
                    }
                }
            }));
        }

        if (expiredIds.length > 0) {
            const delFilter = expiredIds.map(id => `"${id}"`).join(',');
            await supabaseFetch(`push_subscriptions?id=in.(${encodeURIComponent(delFilter)})`, {
                method: 'DELETE'
            }).catch(() => {});
        }

        return res.status(200).json({
            ok: true,
            checkedAt: currentTimeStr,
            dueCount: duePatients.length,
            sent: sentCount,
            cleanedExpired: expiredIds.length
        });
    } catch (error) {
        console.error('check-alarms error:', error);
        return res.status(500).json({ ok: false, error: error.message });
    }
};
