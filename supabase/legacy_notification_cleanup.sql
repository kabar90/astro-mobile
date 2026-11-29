-- ASTRO MOBILE: retire the legacy FCM notification system.
-- Applied to project exkhbenfbwrbqprtyqas on 2026-11-29.
-- This migration removes notification side-effects only; business records remain intact.

DROP TRIGGER IF EXISTS new_order_admin_notification ON public.orders;
DROP TRIGGER IF EXISTS order_status_notification ON public.orders;
DROP TRIGGER IF EXISTS product_inquiry_admin_notification ON public.product_inquiries;
DROP TRIGGER IF EXISTS new_product_notification ON public.products;
DROP TRIGGER IF EXISTS trg_notify_new_service_inquiry ON public.service_inquiries;
DROP TRIGGER IF EXISTS trg_notify_service_inquiry_answered ON public.service_inquiries;
DROP TRIGGER IF EXISTS trg_notify_service_payment_submitted ON public.service_inquiries;

DROP FUNCTION IF EXISTS public.notify_new_order_admin();
DROP FUNCTION IF EXISTS public.notify_new_product();
DROP FUNCTION IF EXISTS public.notify_new_product_inquiry_admin();
DROP FUNCTION IF EXISTS public.notify_new_service_inquiry();
DROP FUNCTION IF EXISTS public.notify_order_status_change();
DROP FUNCTION IF EXISTS public.notify_service_inquiry_answered();
DROP FUNCTION IF EXISTS public.notify_service_payment_submitted();
DROP FUNCTION IF EXISTS public.send_promo_notification(text, text);

DROP TABLE IF EXISTS public.astro_device_tokens;
DROP TABLE IF EXISTS public.astro_admin_device_tokens;
DROP TABLE IF EXISTS public.astro_notification_history;
