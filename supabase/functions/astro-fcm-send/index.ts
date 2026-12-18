import { createClient } from "npm:@supabase/supabase-js@2";
import { importPKCS8, SignJWT } from "npm:jose@5.9.6";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Content-Type": "application/json",
};

function response(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: cors });
}

async function getGoogleAccessToken(serviceAccount: any): Promise<string> {
  const privateKey = await importPKCS8(serviceAccount.private_key, "RS256");
  const now = Math.floor(Date.now() / 1000);
  const assertion = new SignJWT({
    scope: "https://www.googleapis.com/auth/firebase.messaging",
  })
    .setProtectedHeader({ alg: "RS256", typ: "JWT" })
    .setIssuer(serviceAccount.client_email)
    .setSubject(serviceAccount.client_email)
    .setAudience("https://oauth2.googleapis.com/token")
    .setIssuedAt(now)
    .setExpirationTime(now + 3600)
    .sign(privateKey);

  const tokenResponse = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
      assertion: await assertion,
    }),
  });
  const tokenData = await tokenResponse.json();
  if (!tokenResponse.ok || !tokenData.access_token) {
    throw new Error("Google OAuth token exchange failed");
  }
  return tokenData.access_token;
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return response({ error: "Method not allowed" }, 405);

  let notificationId: number | null = null;
  try {
    const authHeader = req.headers.get("Authorization") ?? "";
    if (!authHeader.startsWith("Bearer ")) return response({ error: "Unauthorized" }, 401);

    const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
    const anonKey = Deno.env.get("SUPABASE_ANON_KEY")!;
    const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const serviceAccountRaw = Deno.env.get("FIREBASE_SERVICE_ACCOUNT");
    if (!serviceAccountRaw) return response({ error: "Firebase service account secret is missing" }, 500);

    const userClient = createClient(supabaseUrl, anonKey, {
      global: { headers: { Authorization: authHeader } },
      auth: { persistSession: false },
    });
    const { data: userData, error: userError } = await userClient.auth.getUser();
    if (userError || !userData.user) return response({ error: "Invalid user session" }, 401);

    const body = await req.json().catch(() => ({}));
    const admin = createClient(supabaseUrl, serviceRoleKey, {
      auth: { persistSession: false },
    });

    if (body.action === "send_broadcast") {
      if ((userData.user.email || "").toLowerCase() !== "ahmedkabar.ak@gmail.com") {
        return response({ error: "Admin access required" }, 403);
      }
      const title = typeof body.title === "string" ? body.title.trim() : "";
      const messageBody = typeof body.body === "string" ? body.body.trim() : "";
      if (!title || !messageBody || title.length > 80 || messageBody.length > 240) {
        return response({ error: "Title (1-80 chars) and body (1-240 chars) are required" }, 400);
      }
      const allDevices: Array<{ user_id: string; fcm_token: string }> = [];
      for (let offset = 0; ; offset += 500) {
        const { data: page, error: pageError } = await admin
          .from("astro_fcm_device_tokens").select("user_id,fcm_token")
          .eq("app_package", "ly.astromobile.store").range(offset, offset + 499);
        if (pageError) throw new Error("Could not load customer devices");
        allDevices.push(...(page || []));
        if (!page || page.length < 500) break;
      }
      if (!allDevices.length) return response({ success: false, error: "No registered customer devices found" }, 404);

      const serviceAccount = JSON.parse(serviceAccountRaw);
      if (serviceAccount.project_id !== "astro-mobile-notifications") throw new Error("Firebase project mismatch");
      const accessToken = await getGoogleAccessToken(serviceAccount);
      const byUser = new Map<string, string[]>();
      for (const device of allDevices) {
        if (!byUser.has(device.user_id)) byUser.set(device.user_id, []);
        byUser.get(device.user_id)!.push(device.fcm_token);
      }
      const userIds = [...byUser.keys()];
      const inboxRows = userIds.map(user_id => ({
        user_id, title, body: messageBody, notification_type: "promotion",
        data: { type: "promotion", package: "ly.astromobile.store" }, delivery_status: "queued",
      }));
      const { data: inserted, error: insertError } = await admin
        .from("astro_notifications").insert(inboxRows).select("id,user_id");
      if (insertError || !inserted) throw new Error("Could not save customer notification inbox records");
      const inboxIdByUser = new Map<string, number>();
      for (const row of inserted) inboxIdByUser.set(row.user_id, row.id);

      let pushSent = 0;
      let pushFailed = 0;
      const perUser = new Map<string, number>();
      const tasks = allDevices.map(device => async () => {
        const inboxId = inboxIdByUser.get(device.user_id);
        const sendResponse = await fetch(
          `https://fcm.googleapis.com/v1/projects/${serviceAccount.project_id}/messages:send`,
          {
            method: "POST",
            headers: { Authorization: `Bearer ${accessToken}`, "Content-Type": "application/json" },
            body: JSON.stringify({ message: {
              token: device.fcm_token,
              notification: { title, body: messageBody },
              data: { type: "promotion", package: "ly.astromobile.store", inbox_id: String(inboxId) },
              android: { priority: "HIGH" },
            }}),
          },
        );
        const result = await sendResponse.json().catch(() => ({}));
        if (sendResponse.ok) {
          pushSent++;
          perUser.set(device.user_id, (perUser.get(device.user_id) || 0) + 1);
        } else {
          pushFailed++;
          console.error("FCM broadcast device failure", sendResponse.status, result.error?.status || "FCM_SEND_FAILED");
        }
      });
      for (let i = 0; i < tasks.length; i += 20) {
        await Promise.all(tasks.slice(i, i + 20).map(task => task()));
      }
      for (const userId of userIds) {
        const delivered = perUser.get(userId) || 0;
        await admin.from("astro_notifications").update({
          delivery_status: delivered > 0 ? "sent" : "failed",
          sent_at: delivered > 0 ? new Date().toISOString() : null,
        }).eq("id", inboxIdByUser.get(userId));
      }
      return response({
        success: true, recipients: userIds.length, devices: allDevices.length,
        push_sent: pushSent, push_failed: pushFailed, inbox_saved: inserted.length,
      });
    }


    if (body.action === "send_product_inquiry_reply") {
      if ((userData.user.email || "").toLowerCase() !== "ahmedkabar.ak@gmail.com") {
        return response({ error: "Admin access required" }, 403);
      }
      const inquiryId = Number(body.inquiry_id);
      if (!Number.isSafeInteger(inquiryId) || inquiryId <= 0) return response({ error: "Invalid inquiry_id" }, 400);
      const { data: inquiry, error: inquiryError } = await admin.from("product_inquiries")
        .select("id,user_id,device_model,status,admin_reply")
        .eq("id", inquiryId).single();
      if (inquiryError || !inquiry?.user_id) return response({ error: "Inquiry customer not found" }, 404);
      if (inquiry.status !== "answered" || !inquiry.admin_reply?.trim()) {
        return response({ error: "Inquiry must have a saved reply and answered status" }, 400);
      }
      const title = "تم الرد على استفسارك";
      const messageBody = "تم الرد على استفسارك رقم " + inquiry.id + " بشأن " + inquiry.device_model + ". افتح التطبيق للاطلاع على الرد.";
      const { data: inbox, error: inboxError } = await admin.from("astro_notifications").insert({
        user_id: inquiry.user_id, title, body: messageBody, notification_type: "product_inquiry_reply",
        data: { type: "product_inquiry_reply", inquiry_id: String(inquiry.id), package: "ly.astromobile.store" },
        delivery_status: "queued"
      }).select("id").single();
      if (inboxError || !inbox) throw new Error("Could not save inquiry reply notification");
      notificationId = inbox.id;
      const { data: devices, error: devicesError } = await admin.from("astro_fcm_device_tokens")
        .select("fcm_token").eq("user_id", inquiry.user_id).eq("app_package", "ly.astromobile.store");
      if (devicesError) throw new Error("Could not load inquiry customer device tokens");
      if (!devices?.length) {
        await admin.from("astro_notifications").update({ delivery_status: "in_app_only" }).eq("id", inbox.id);
        return response({ success: true, inbox_saved: true, push_sent: 0, message: "No registered FCM device; notification saved in app inbox." });
      }
      const serviceAccount = JSON.parse(serviceAccountRaw);
      if (serviceAccount.project_id !== "astro-mobile-notifications") throw new Error("Firebase project mismatch");
      const accessToken = await getGoogleAccessToken(serviceAccount);
      let sent = 0;
      let failed = 0;
      let firstMessageId: string | null = null;
      for (const device of devices) {
        const resp = await fetch(`https://fcm.googleapis.com/v1/projects/${serviceAccount.project_id}/messages:send`, {
          method: "POST",
          headers: { Authorization: `Bearer ${accessToken}`, "Content-Type": "application/json" },
          body: JSON.stringify({ message: {
            token: device.fcm_token,
            notification: { title, body: messageBody },
            data: { type: "product_inquiry_reply", inquiry_id: String(inquiry.id), inbox_id: String(inbox.id), package: "ly.astromobile.store" },
            android: { priority: "HIGH" }
          }})
        });
        const result = await resp.json().catch(() => ({}));
        if (resp.ok) { sent++; firstMessageId ??= result.name ?? null; }
        else { failed++; console.error("FCM inquiry reply failure", resp.status, result.error?.status || "FCM_SEND_FAILED"); }
      }
      await admin.from("astro_notifications").update({
        delivery_status: sent ? "sent" : "failed",
        sent_at: sent ? new Date().toISOString() : null,
        fcm_message_id: firstMessageId
      }).eq("id", inbox.id);
      return response({ success: sent > 0, inbox_saved: true, push_sent: sent, push_failed: failed, attempted: devices.length });
    }

    if (body.action === "send_order_status") {
      if ((userData.user.email || "").toLowerCase() !== "ahmedkabar.ak@gmail.com") {
        return response({ error: "Admin access required" }, 403);
      }
      const orderId = Number(body.order_id);
      if (!Number.isSafeInteger(orderId) || orderId <= 0) return response({ error: "Invalid order_id" }, 400);
      const { data: order, error: orderError } = await admin.from("orders")
        .select("id,customer_id,status").eq("id", orderId).single();
      if (orderError || !order?.customer_id) return response({ error: "Order customer not found" }, 404);
      const { data: devices, error: devicesError } = await admin.from("astro_fcm_device_tokens")
        .select("fcm_token").eq("user_id", order.customer_id).eq("app_package", "ly.astromobile.store");
      if (devicesError) throw new Error("Could not load customer device tokens");
      if (!devices?.length) return response({ success: true, push_sent: 0, message: "Customer has no registered FCM device" });
      const title = "تحديث حالة طلبك";
      const messageBody = "تم تحديث حالة طلبك رقم " + order.id + " إلى: " + order.status;
      const { data: inbox, error: inboxError } = await admin.from("astro_notifications").insert({
        user_id: order.customer_id, title, body: messageBody, notification_type: "order_status",
        data: { type: "order_status", order_id: String(order.id), status: order.status },
        delivery_status: "queued"
      }).select("id").single();
      if (inboxError || !inbox) throw new Error("Could not save order status notification: " + (inboxError?.message || "no row returned"));
      const serviceAccount = JSON.parse(serviceAccountRaw);
      if (serviceAccount.project_id !== "astro-mobile-notifications") throw new Error("Firebase project mismatch");
      const accessToken = await getGoogleAccessToken(serviceAccount);
      let sent = 0;
      let failed = 0;
      for (const device of devices) {
        const resp = await fetch(`https://fcm.googleapis.com/v1/projects/${serviceAccount.project_id}/messages:send`, {
          method: "POST",
          headers: { Authorization: `Bearer ${accessToken}`, "Content-Type": "application/json" },
          body: JSON.stringify({ message: {
            token: device.fcm_token,
            notification: { title, body: messageBody },
            data: { type: "order_status", order_id: String(order.id), status: order.status, inbox_id: String(inbox.id), package: "ly.astromobile.store" },
            android: { priority: "HIGH" }
          }})
        });
        if (resp.ok) sent++; else { failed++; const detail = await resp.json().catch(() => ({})); console.error("FCM order status failure", resp.status, detail.error?.status || "FCM_SEND_FAILED"); }
      }
      await admin.from("astro_notifications").update({
        delivery_status: sent ? "sent" : "failed", sent_at: sent ? new Date().toISOString() : null
      }).eq("id", inbox.id);
      return response({ success: sent > 0, inbox_saved: true, push_sent: sent, push_failed: failed, attempted: devices.length });
    }


    if (body.action === "send_digital_service_status") {
      if ((userData.user.email || "").toLowerCase() !== "ahmedkabar.ak@gmail.com") {
        return response({ error: "Admin access required" }, 403);
      }
      const orderId = Number(body.order_id);
      if (!Number.isSafeInteger(orderId) || orderId <= 0) return response({ error: "Invalid order_id" }, 400);
      const { data: order, error: orderError } = await admin.from("digital_service_orders")
        .select("id,user_id,service_name_snapshot,package_name_snapshot,status,payment_status,service_kind_snapshot,customer_data")
        .eq("id", orderId).single();
      if (orderError || !order?.user_id) return response({ error: "Digital service customer not found" }, 404);
      const statusLabels: Record<string,string> = {
        awaiting_payment: "بانتظار الدفع", payment_review: "الإيصال قيد المراجعة",
        paid: "تم تأكيد الدفع", processing: "جارٍ تنفيذ الخدمة",
        completed: "اكتمل الطلب", rejected: "مرفوض", cancelled: "ملغي"
      };
      const paymentLabels: Record<string,string> = {
        unpaid: "غير مدفوع", submitted: "الإيصال مرسل للمراجعة",
        confirmed: "تم تأكيد الدفع", rejected: "الإيصال مرفوض"
      };
      const kind = order.service_kind_snapshot || "game";
      const newSubscription = kind === "subscription" && order.customer_data?.account_type === "shahid_new";
      let completionMessage = "اكتمل طلبك الرقمي.";
      if (kind === "game") completionMessage = "تم شحن حسابك بنجاح.";
      else if (kind === "subscription") completionMessage = newSubscription ? "تم تجهيز حساب اشتراكك الجديد. افتح تفاصيل الطلب داخل التطبيق لاستلام بيانات الحساب." : "تم تجديد اشتراكك بنجاح.";
      else if (kind === "card") completionMessage = "تم تجهيز كرتك. افتح تفاصيل الطلب داخل التطبيق لاستلام رقم الكرت.";
      const title = "تحديث طلبك الرقمي";
      const messageBody = order.status === "completed" && order.payment_status === "confirmed"
        ? "طلبك رقم " + order.id + ": " + completionMessage
        : "طلبك رقم " + order.id + " (" + order.service_name_snapshot + "): " +
          (statusLabels[order.status] || order.status) + ". حالة الدفع: " +
          (paymentLabels[order.payment_status] || order.payment_status);
      const { data: inbox, error: inboxError } = await admin.from("astro_notifications").insert({
        user_id: order.user_id, title, body: messageBody, notification_type: "order_status",
        data: { type: "digital_service_order_status", digital_service_order_id: String(order.id),
          status: order.status, payment_status: order.payment_status, package: "ly.astromobile.store" },
        delivery_status: "queued"
      }).select("id").single();
      if (inboxError || !inbox) throw new Error("Could not save digital service status notification");
      notificationId = inbox.id;
      const { data: devices, error: devicesError } = await admin.from("astro_fcm_device_tokens")
        .select("fcm_token").eq("user_id", order.user_id).eq("app_package", "ly.astromobile.store");
      if (devicesError) throw new Error("Could not load digital service customer devices");
      if (!devices?.length) {
        await admin.from("astro_notifications").update({ delivery_status: "in_app_only" }).eq("id", inbox.id);
        return response({ success: true, inbox_saved: true, push_sent: 0, message: "Saved to customer inbox; no registered FCM device." });
      }
      const serviceAccount = JSON.parse(serviceAccountRaw);
      if (serviceAccount.project_id !== "astro-mobile-notifications") throw new Error("Firebase project mismatch");
      const accessToken = await getGoogleAccessToken(serviceAccount);
      let sent = 0, failed = 0, firstMessageId: string | null = null;
      for (const device of devices) {
        const resp = await fetch(`https://fcm.googleapis.com/v1/projects/${serviceAccount.project_id}/messages:send`, {
          method: "POST",
          headers: { Authorization: `Bearer ${accessToken}`, "Content-Type": "application/json" },
          body: JSON.stringify({ message: {
            token: device.fcm_token, notification: { title, body: messageBody },
            data: { type: "digital_service_order_status", digital_service_order_id: String(order.id),
              status: order.status, inbox_id: String(inbox.id), package: "ly.astromobile.store" },
            android: { priority: "HIGH" }
          }})
        });
        const result = await resp.json().catch(() => ({}));
        if (resp.ok) { sent++; firstMessageId ??= result.name ?? null; }
        else { failed++; console.error("FCM digital service status failure", resp.status, result.error?.status || "FCM_SEND_FAILED"); }
      }
      await admin.from("astro_notifications").update({
        delivery_status: sent ? "sent" : "failed", sent_at: sent ? new Date().toISOString() : null,
        fcm_message_id: firstMessageId
      }).eq("id", inbox.id);
      return response({ success: sent > 0, inbox_saved: true, push_sent: sent, push_failed: failed, attempted: devices.length });
    }

    if (body.action === "send_reservation_status") {
      if ((userData.user.email || "").toLowerCase() !== "ahmedkabar.ak@gmail.com") {
        return response({ error: "Admin access required" }, 403);
      }
      const reservationId = Number(body.reservation_id);
      if (!Number.isSafeInteger(reservationId) || reservationId <= 0) {
        return response({ error: "Invalid reservation_id" }, 400);
      }
      const { data: reservation, error: reservationError } = await admin
        .from("product_reservations")
        .select("id,user_id,product_name,status,remaining_payment_method,remaining_payment_status,remaining_paid_amount")
        .eq("id", reservationId)
        .single();
      if (reservationError || !reservation?.user_id) {
        return response({ error: "Reservation customer not found" }, 404);
      }
      const labels: Record<string, string> = {
        new: "جديد",
        confirmed: "تم تأكيد الحجز",
        arrived: "وصل المنتج",
        completed: "اكتمل الحجز",
        cancelled: "تم إلغاء الحجز",
      };
      const statusLabel = labels[reservation.status] || reservation.status;
      const balanceStatus = reservation.remaining_payment_status || "not_started";
      let title = "تحديث حالة حجزك";
      let messageBody = "تم تحديث حجز " + reservation.product_name +
        " رقم " + reservation.id + " إلى: " + statusLabel;
      if (balanceStatus === "approved") {
        title = "اكتمل شراء حجزك";
        messageBody = "تم اعتماد المبلغ المتبقي وقدره " +
          Number(reservation.remaining_paid_amount || 0).toFixed(2) +
          " د.ل لحجز " + reservation.product_name + " رقم " +
          reservation.id + ". اكتملت عملية الشراء، شكراً لثقتك في ASTRO MOBILE.";
      } else if (balanceStatus === "rejected") {
        title = "دفعة الحجز تحتاج إلى مراجعة";
        messageBody = "لم يتم اعتماد دفعة المبلغ المتبقي لحجز " +
          reservation.product_name + " رقم " + reservation.id +
          ". افتح حجوزاتي داخل التطبيق لمراجعة الملاحظة وإعادة الدفع.";
      }
      const { data: inbox, error: inboxError } = await admin
        .from("astro_notifications")
        .insert({
          user_id: reservation.user_id,
          title,
          body: messageBody,
          notification_type: "reservation_status",
          data: {
            type: "reservation_status",
            reservation_id: String(reservation.id),
            status: reservation.status,
            remaining_payment_status: balanceStatus,
            remaining_payment_method: reservation.remaining_payment_method || "",
            remaining_paid_amount: String(reservation.remaining_paid_amount || 0),
            package: "ly.astromobile.store",
          },
          delivery_status: "queued",
        })
        .select("id")
        .single();
      if (inboxError || !inbox) {
        throw new Error("Could not save reservation status notification: " + (inboxError?.message || "no row returned"));
      }
      const { data: devices, error: devicesError } = await admin
        .from("astro_fcm_device_tokens")
        .select("fcm_token")
        .eq("user_id", reservation.user_id)
        .eq("app_package", "ly.astromobile.store");
      if (devicesError) throw new Error("Could not load customer device tokens");
      if (!devices?.length) {
        await admin.from("astro_notifications")
          .update({ delivery_status: "in_app_only" })
          .eq("id", inbox.id);
        return response({ success: true, inbox_saved: true, push_sent: 0, message: "Reservation update saved to customer inbox; no registered FCM device." });
      }
      const serviceAccount = JSON.parse(serviceAccountRaw);
      if (serviceAccount.project_id !== "astro-mobile-notifications") throw new Error("Firebase project mismatch");
      const accessToken = await getGoogleAccessToken(serviceAccount);
      let sent = 0;
      let failed = 0;
      for (const device of devices) {
        const resp = await fetch(`https://fcm.googleapis.com/v1/projects/${serviceAccount.project_id}/messages:send`, {
          method: "POST",
          headers: { Authorization: `Bearer ${accessToken}`, "Content-Type": "application/json" },
          body: JSON.stringify({ message: {
            token: device.fcm_token,
            notification: { title, body: messageBody },
            data: {
              type: "reservation_status",
              reservation_id: String(reservation.id),
              status: reservation.status,
              remaining_payment_status: balanceStatus,
              remaining_payment_method: reservation.remaining_payment_method || "",
              remaining_paid_amount: String(reservation.remaining_paid_amount || 0),
              inbox_id: String(inbox.id),
              package: "ly.astromobile.store",
            },
            android: { priority: "HIGH" },
          }}),
        });
        if (resp.ok) sent++;
        else {
          failed++;
          const detail = await resp.json().catch(() => ({}));
          console.error("FCM reservation status failure", resp.status, detail.error?.status || "FCM_SEND_FAILED");
        }
      }
      await admin.from("astro_notifications").update({
        delivery_status: sent ? "sent" : "failed",
        sent_at: sent ? new Date().toISOString() : null,
      }).eq("id", inbox.id);
      return response({ success: sent > 0, inbox_saved: true, push_sent: sent, push_failed: failed, attempted: devices.length });
    }

    if (body.action !== "send_test") return response({ error: "Unsupported action" }, 400);
    const title = "ASTRO MOBILE";
    const messageBody = "تم الاتصال بنظام الإشعارات الجديد بنجاح";

    const { data: inboxRow, error: inboxError } = await admin
      .from("astro_notifications")
      .insert({
        user_id: userData.user.id,
        title,
        body: messageBody,
        notification_type: "diagnostic_test",
        data: { type: "diagnostic_test", package: "ly.astromobile.store" },
        delivery_status: "queued",
      })
      .select("id")
      .single();
    if (inboxError || !inboxRow) throw new Error("Could not create notification inbox record");
    notificationId = inboxRow.id;

    const { data: devices, error: devicesError } = await admin
      .from("astro_fcm_device_tokens")
      .select("fcm_token")
      .eq("user_id", userData.user.id)
      .eq("app_package", "ly.astromobile.store");

    if (devicesError) throw new Error("Could not load registered device tokens");
    if (!devices?.length) {
      await admin.from("astro_notifications")
        .update({ delivery_status: "in_app_only" })
        .eq("id", notificationId);
      return response({
        success: true,
        inbox_saved: true,
        push_sent: 0,
        message: "Notification saved to inbox, but this account has no registered FCM device yet.",
      }, 200);
    }

    const serviceAccount = JSON.parse(serviceAccountRaw);
    if (serviceAccount.project_id !== "astro-mobile-notifications") {
      throw new Error("Firebase project mismatch");
    }
    const accessToken = await getGoogleAccessToken(serviceAccount);
    const results = [];

    for (const device of devices) {
      const sendResponse = await fetch(
        `https://fcm.googleapis.com/v1/projects/${serviceAccount.project_id}/messages:send`,
        {
          method: "POST",
          headers: {
            Authorization: `Bearer ${accessToken}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            message: {
              token: device.fcm_token,
              notification: { title, body: messageBody },
              data: { type: "diagnostic_test", package: "ly.astromobile.store", inbox_id: String(notificationId) },
              android: { priority: "HIGH" },
            },
          }),
        },
      );
      const sendData = await sendResponse.json().catch(() => ({}));
      results.push({
        success: sendResponse.ok,
        status: sendResponse.status,
        message_id: sendData.name ?? null,
        error: sendResponse.ok ? undefined : sendData.error?.status ?? "FCM_SEND_FAILED",
      });
    }

    const successful = results.filter((item) => item.success);
    await admin.from("astro_notifications").update({
      delivery_status: successful.length ? "sent" : "failed",
      sent_at: successful.length ? new Date().toISOString() : null,
      fcm_message_id: successful[0]?.message_id ?? null,
    }).eq("id", notificationId);

    return response({
      success: successful.length > 0,
      inbox_saved: true,
      push_sent: successful.length,
      attempted: results.length,
      results,
    });
  } catch (error) {
    console.error("astro-fcm-send error", error);
    if (notificationId !== null) {
      try {
        const url = Deno.env.get("SUPABASE_URL")!;
        const key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
        const admin = createClient(url, key, { auth: { persistSession: false } });
        await admin.from("astro_notifications")
          .update({ delivery_status: "failed" })
          .eq("id", notificationId);
      } catch (_) { /* preserve original error */ }
    }
    return response({
      error: "Notification send failed",
      detail: error instanceof Error ? error.message : "Unknown error",
    }, 500);
  }
});