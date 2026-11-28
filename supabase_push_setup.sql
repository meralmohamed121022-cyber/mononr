-- تشغيل هذا الكود مرة واحدة فقط في Supabase -> SQL Editor
-- جدول خفيف جداً لحفظ اشتراكات إشعارات المتصفح (لا يستهلك مساحة تُذكر من الباقة المجانية)

CREATE TABLE IF NOT EXISTS public.push_subscriptions (
    id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
    pharmacy_code TEXT NOT NULL,
    endpoint TEXT NOT NULL UNIQUE,
    p256dh TEXT NOT NULL,
    auth TEXT NOT NULL,
    user_agent TEXT,
    updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- فهرس سريع للبحث بكود الصيدلية
CREATE INDEX IF NOT EXISTS idx_push_subs_pharmacy ON public.push_subscriptions(pharmacy_code);

-- تفعيل الأمان والسماح للموقع بالحفظ والقراءة
ALTER TABLE public.push_subscriptions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Allow public insert/update push_subscriptions" ON public.push_subscriptions;
CREATE POLICY "Allow public insert/update push_subscriptions"
    ON public.push_subscriptions
    FOR ALL
    USING (true)
    WITH CHECK (true);
