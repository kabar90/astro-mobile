import { importPKCS8, SignJWT } from "npm:jose@5.9.6";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "content-type, x-astro-webhook-secret",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Content-Type": "application/json",
};

function reply(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: cors });
}

async function googleToken(sa: any): Promise<string> {
  const key = await importPKCS8(sa.private_key, "RS256");
  const now = Math.floor(Date.now() / 1000);
  const assertion = new SignJWT({
    scope: "https://www.googleapis.com/auth/firebase.messaging",
  })
    .setProtectedHeader({ alg: "RS256", typ: "JWT" })
    .setIssuer(sa.client_email)
    .setSubject(sa.client_email)
    .setAudience("https://oauth2.googleapis.com/token")
    .setIssuedAt(now)
    .setExpirationTime(now + 3600)
    .sign(key);

  const response = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
      assertion: await assertion,
    }),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok || !data.access_token) throw new Error("Firebase OAuth authentication failed");
  return data.access_token;
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return reply({ error: "Method not allowed" }, 405);

  const expectedSecret = Deno.env.get("ASTRO_ADMIN_WEBHOOK_SECRET");
  const suppliedSecret = req.headers.get("x-astro-webhook-secret");
  if (!expectedSecret || !suppliedSecret || suppliedSecret !== expectedSecret) {
    return reply({ error: "Unauthorized webhook" }, 401);
  }

  try {
    const payload = await req.json();
    const table = payload?.table ?? payload?.table_name ?? "orders";
    const record = payload?.record ?? payload?.new ?? payload;
    if (!record || !record.id) return reply({ error: "Missing inserted record" }, 400);

    let title: string;
    let body: string;
    let notificationType: string;
    let inquiryId = "";
    let orderId = "";
    let reservationId = "";

    if (table === "orders") {
      title = "طلب جديد في ASTRO MOBILE";
      body = "وصل طلب جديد رقم " + String(record.id);
      notificationType = "new_order";
      orderId = String(record.id);
    } else if (table === "digital_service_orders") {
      title = "طلب خدمات رقمية جديد في ASTRO MOBILE";
      body = "وصل طلب " + String(record.service_name_snapshot || "خدمة رقمية") + " رقم " + String(record.id);
      notificationType = "new_digital_service_order";
      orderId = String(record.id);
    } else if (table === "product_inquiries") {
      title = "استفسار منتج جديد في ASTRO MOBILE";
      body = "وصل استفسار منتج جديد رقم " + String(record.id);
      notificationType = "new_product_inquiry";
      inquiryId = String(record.id);
    } else if (table === "service_inquiries") {
      title = "طلب صيانة جديد في ASTRO MOBILE";
      body = "وصل طلب صيانة جديد رقم " + String(record.id);
      notificationType = "new_service_inquiry";
      inquiryId = String(record.id);
    } else if (table === "product_reservations") {
      title = "حجز منتج جديد في ASTRO MOBILE";
      body = "وصل حجز جديد للمنتج " + String(record.product_name || "منتج") + " — رقم الحجز " + String(record.id);
      notificationType = "new_product_reservation";
      reservationId = String(record.id);
    } else {
      return reply({ error: "Unsupported table", table }, 400);
    }

    const supabaseUrl = Deno.env.get("SUPABASE_URL");
    const serviceRole = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    const saRaw = Deno.env.get("FIREBASE_SERVICE_ACCOUNT");
    if (!supabaseUrl || !serviceRole || !saRaw) {
      return reply({ error: "Server configuration incomplete" }, 500);
    }

    const sa = JSON.parse(saRaw);
    if (sa.project_id !== "astro-mobile-notifications") {
      return reply({ error: "Firebase project mismatch" }, 500);
    }

    const { createClient } = await import("npm:@supabase/supabase-js@2");
    const admin = createClient(supabaseUrl, serviceRole, {
      auth: { persistSession: false },
    });

    const { data: devices, error } = await admin
      .from("astro_admin_device_tokens")
      .select("fcm_token")
      .eq("app_package", "ly.astromobile.admin");

    if (error) throw new Error("Could not load admin device tokens");
    if (!devices?.length) {
      return reply({ success: true, attempted: 0, message: "No registered admin devices" });
    }

    const accessToken = await googleToken(sa);
    let sent = 0;
    let failed = 0;

    for (const device of devices) {
      const response = await fetch(
        `https://fcm.googleapis.com/v1/projects/${sa.project_id}/messages:send`,
        {
          method: "POST",
          headers: {
            Authorization: `Bearer ${accessToken}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            message: {
              token: device.fcm_token,
              notification: { title, body },
              data: {
                type: notificationType,
                inquiry_id: inquiryId,
                order_id: orderId,
                reservation_id: reservationId,
                package: "ly.astromobile.admin",
              },
              android: { priority: "HIGH" },
            },
          }),
        },
      );
      if (response.ok) sent++;
      else {
        failed++;
        const detail = await response.json().catch(() => ({}));
        console.error("Admin FCM send failed", response.status, detail?.error?.status ?? "FCM_SEND_FAILED");
      }
    }

    return reply({ success: sent > 0, table, attempted: devices.length, sent, failed });
  } catch (error) {
    console.error("astro-admin-fcm-send error", error);
    return reply({ error: error instanceof Error ? error.message : "Unknown error" }, 500);
  }
});