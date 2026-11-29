 import { createClient } from "npm:@supabase/supabase-js@2";

 const corsHeaders = {
 "Access-Control-Allow-Origin": "*",
 "Access-Control-Allow-Headers":
 "authorization, apikey, content-type, x-client-info, x-admin-secret",
 "Access-Control-Allow-Methods": "POST, OPTIONS",
 };

 function toBase64Url(data: Uint8Array): string {
 let binary = "";
 for (const byte of data) {
 binary += String.fromCharCode(byte);
 }
 return btoa(binary)
 .replace(/=/g, "")
 .replace(/\+/g, "-")
 .replace(/\//g, "_");
 }

 function encodeText(text: string): string {
 return toBase64Url(new TextEncoder().encode(text));
 }

 async function getAccessToken(account: any): Promise<string> {
 const now = Math.floor(Date.now() / 1000);

 const header = encodeText(JSON.stringify({
 alg: "RS256",
 typ: "JWT",
 }));

 const payload = encodeText(JSON.stringify({
 iss: account.client_email,
 scope: "https://www.googleapis.com/auth/firebase.messaging",
 aud: "https://oauth2.googleapis.com/token",
 iat: now,
 exp: now + 3600,
 }));

 const unsigned = `${header}.${payload}`;

 const pem = account.private_key
 .replace("-----BEGIN PRIVATE KEY-----", "")
 .replace("-----END PRIVATE KEY-----", "")
 .replace(/\s/g, "");

 const keyBytes = Uint8Array.from(
 atob(pem),
 (c) => c.charCodeAt(0),
 );

 const privateKey = await crypto.subtle.importKey(
 "pkcs8",
 keyBytes,
 {
 name: "RSASSA-PKCS1-v1_5",
 hash: "SHA-256",
 },
 false,
 ["sign"],
 );

 const signature = await crypto.subtle.sign(
 "RSASSA-PKCS1-v1_5",
 privateKey,
 new TextEncoder().encode(unsigned),
 );

 const assertion =
 `${unsigned}.${toBase64Url(new Uint8Array(signature))}`;

 const response = await fetch(
 "https://oauth2.googleapis.com/token",
 {
 method: "POST",
 headers: {
 "Content-Type": "application/x-www-form-urlencoded",
 },
 body: new URLSearchParams({
 grant_type:
 "urn:ietf:params:oauth:grant-type:jwt-bearer",
 assertion,
 }),
 },
 );

 const result = await response.json();

 if (!response.ok || !result.access_token) {
 throw new Error("Firebase authentication failed");
 }

 return result.access_token;
 }

 Deno.serve(async (req) => {
 let db: any = null;
 let historyId: number | null = null;
 let totalDevices = 0;
 let sentCount = 0;
 let failedCount = 0;
 const sendErrors: string[] = [];

 const updateHistory = async (
 values: Record<string, unknown>,
 ) => {
 if (!db || !historyId) return;

 const { error } = await db
 .from("astro_notification_history")
 .update(values)
 .eq("id", historyId);

 if (error) {
 console.error("History update failed:", error.message);
 }
 };

 if (req.method === "OPTIONS") {
 return new Response("ok", {
 headers: corsHeaders,
 });
 }

 try {
 if (req.method !== "POST") {
 return new Response(
 JSON.stringify({ error: "POST required" }),
 {
 status: 405,
 headers: corsHeaders,
 },
 );
 }

 const adminSecret = Deno.env.get(
 "ADMIN_NOTIFICATION_SECRET",
 );

 if (
 !adminSecret ||
 req.headers.get("x-admin-secret") !== adminSecret
 ) {
 return new Response(
 JSON.stringify({ error: "Unauthorized" }),
 {
 status: 401,
 headers: corsHeaders,
 },
 );
 }

 const body = await req.json();

 const title = String(body.title ?? "").trim();
 const messageBody = String(body.body ?? "").trim();
 const phone = String(body.phone ?? "").trim();

 // Existing callers default to customers, preserving current behavior.
 // Only the new-order database trigger should pass audience: "admin".
 const audience = body.audience === "admin"
 ? "admin"
 : "customers";

 if (!title || !messageBody) {
 return new Response(
 JSON.stringify({
 error: "Title and body are required",
 }),
 {
 status: 400,
 headers: corsHeaders,
 },
 );
 }

 if (body.history_id !== undefined &&
 body.history_id !== null) {
 const parsedId = Number(body.history_id);

 if (
 !Number.isSafeInteger(parsedId) ||
 parsedId <= 0
 ) {
 return new Response(
 JSON.stringify({ error: "Invalid history_id" }),
 {
 status: 400,
 headers: corsHeaders,
 },
 );
 }

 historyId = parsedId;
 }

 const url = Deno.env.get("SUPABASE_URL");
 const serviceKey = Deno.env.get(
 "SUPABASE_SERVICE_ROLE_KEY",
 );
 const projectId = Deno.env.get("FCM_PROJECT_ID");
 const accountText = Deno.env.get("FCM_SERVICE_ACCOUNT");

 if (!url || !serviceKey || !projectId || !accountText) {
 throw new Error("Missing required secrets");
 }

 db = createClient(url, serviceKey);

 const account = JSON.parse(accountText);
 const accessToken = await getAccessToken(account);

 let devices: any[] | null = null;
 let devicesError: any = null;

 if (audience === "admin") {
 // Admin-only targets: browser and explicitly registered admin phones.
 const result = await db
 .from("astro_admin_device_tokens")
 .select("token, platform, admin_email");

 devices = result.data;
 devicesError = result.error;
 } else {
 // Preserve the original customer-notification behavior.
 const result = await db
 .from("astro_device_tokens")
 .select("token, phone, platform");

 devicesError = result.error;
 const requestedDigits = phone.replace(/\D/g, "");
 devices = (result.data ?? []).filter((device: any) => {
 if (!requestedDigits) return true;
 const registeredDigits = String(device.phone ?? "").replace(/\D/g, "");
 return registeredDigits === requestedDigits;
 });
 }

 if (devicesError) throw devicesError;

 // Remove empty and duplicate FCM tokens before sending.
 const uniqueDevices = Array.from(
 new Map(
 (devices ?? [])
 .filter((device: any) =>
 typeof device.token === "string" &&
 device.token.trim().length > 0
 )
 .map((device: any) => [device.token, device]),
 ).values(),
 );

 totalDevices = uniqueDevices.length;

 if (uniqueDevices.length === 0) {
 await updateHistory({
 total_devices: 0,
 sent_count: 0,
 failed_count: 0,
 delivery_status: "no_devices",
 error_message: null,
 });

 return new Response(
 JSON.stringify({
 success: true,
 audience,
 total: 0,
 sent: 0,
 failed: 0,
 history_id: historyId,
 delivery_status: "no_devices",
 message: audience === "admin"
 ? "No registered admin devices"
 : "No registered devices",
 }),
 {
 status: 200,
 headers: corsHeaders,
 },
 );
 }

 for (const device of uniqueDevices) {
 try {
 const response = await fetch(
 `https://fcm.googleapis.com/v1/projects/${projectId}/messages:send`,
 {
 method: "POST",
 headers: {
 Authorization: `Bearer ${accessToken}`,
 "Content-Type": "application/json",
 },
 body: JSON.stringify({
   message: device.platform === "web"
       ? {
               token: device.token,
                       data: {
                                 title,
                                           body: messageBody,
                                                     url: "https://kabar90.github.io/astro-mobile/?utm_source=chatgpt.com",
                                                             },
                                                                     webpush: {
                                                                               headers: {
                                                                                           Urgency: "high",
                                                                                                     },
                                                                                                             },
                                                                                                                   }
                                                                                                                       : {
                                                                                                                               token: device.token,
                                                                                                                                       notification: {
                                                                                                                                                 title,
                                                                                                                                                           body: messageBody,
                                                                                                                                                                   },
                                                                                                                                                                           android: {
                                                                                                                                                                                     priority: "high",
                                                                                                                                                                                             },
                                                                                                                                                                                                   },
                                                                                                                                                                                                   }),
                                                                                                                                                                                                   },
                                                                                                                                                                                                   );

                                                                                                                                                                                                   if (response.ok) {
                                                                                                                                                                                                   sentCount++;
                                                                                                                                                                                                   } else {
                                                                                                                                                                                                   failedCount++;

                                                                                                                                                                                                   const errorText = await response.text();

        // Delete only tokens that Firebase explicitly marks as unregistered.
        let parsedFcmError: any = null;
        try {
          parsedFcmError = JSON.parse(errorText);
        } catch {
          // Preserve raw response when it is not JSON.
        }
        const fcmErrorCode = parsedFcmError?.error?.details?.find(
          (detail: any) =>
            String(detail?.["@type"] ?? "").endsWith("/FcmError"),
        )?.errorCode;
        const isUnregistered =
          fcmErrorCode === "UNREGISTERED" ||
          parsedFcmError?.error?.message === "NotRegistered" ||
          /NotRegistered|UNREGISTERED/.test(errorText);

        if (isUnregistered) {
          const tokenTable = audience === "admin"
            ? "astro_admin_device_tokens"
            : "astro_device_tokens";
          const { error: cleanupError } = await db
            .from(tokenTable)
            .delete()
            .eq("token", device.token);

          if (cleanupError) {
            console.error("Failed to remove unregistered FCM token:", cleanupError.message);
          } else {
            console.log("Removed one FCM token rejected by Firebase as UNREGISTERED.");
          }
        }
                                                                                                                                                                                                   sendErrors.push(errorText.slice(0, 1000));

                                                                                                                                                                                                   console.error(
                                                                                                                                                                                                   "FCM send failed:",
                                                                                                                                                                                                   errorText,
                                                                                                                                                                                                   );
                                                                                                                                                                                                   }
                                                                                                                                                                                                   } catch (error) {
                                                                                                                                                                                                   failedCount++;

                                                                                                                                                                                                   const errorText =
                                                                                                                                                                                                   error instanceof Error
                                                                                                                                                                                                   ? error.message
                                                                                                                                                                                                   : "Unknown device error";

                                                                                                                                                                                                   sendErrors.push(errorText.slice(0, 1000));

                                                                                                                                                                                                   console.error("Device send error:", error);
                                                                                                                                                                                                   }
                                                                                                                                                                                                   }

                                                                                                                                                                                                   const finalStatus =
                                                                                                                                                                                                   failedCount === 0
                                                                                                                                                                                                   ? "sent"
                                                                                                                                                                                                   : sentCount > 0
                                                                                                                                                                                                   ? "partial"
                                                                                                                                                                                                   : "failed";

                                                                                                                                                                                                   await updateHistory({
                                                                                                                                                                                                   total_devices: totalDevices,
                                                                                                                                                                                                   sent_count: sentCount,
                                                                                                                                                                                                   failed_count: failedCount,
                                                                                                                                                                                                   delivery_status: finalStatus,
                                                                                                                                                                                                   error_message: sendErrors.length
                                                                                                                                                                                                   ? sendErrors.join("\n").slice(0, 4000)
                                                                                                                                                                                                   : null,
                                                                                                                                                                                                   });

                                                                                                                                                                                                   return new Response(
                                                                                                                                                                                                   JSON.stringify({
                                                                                                                                                                                                   success: failedCount === 0,
                                                                                                                                                                                                   audience,
                                                                                                                                                                                                   total: totalDevices,
                                                                                                                                                                                                   sent: sentCount,
                                                                                                                                                                                                   failed: failedCount,
                                                                                                                                                                                                   history_id: historyId,
                                                                                                                                                                                                   delivery_status: finalStatus,
                                                                                                                                                                                                   }),
                                                                                                                                                                                                   {
                                                                                                                                                                                                   status: 200,
                                                                                                                                                                                                   headers: corsHeaders,
                                                                                                                                                                                                   },
                                                                                                                                                                                                   );

                                                                                                                                                                                                   } catch (error) {
                                                                                                                                                                                                   const message =
                                                                                                                                                                                                   error instanceof Error
                                                                                                                                                                                                   ? error.message
                                                                                                                                                                                                   : "Unknown error";

                                                                                                                                                                                                   console.error("FCM error:", error);

                                                                                                                                                                                                   await updateHistory({
                                                                                                                                                                                                   total_devices: totalDevices,
                                                                                                                                                                                                   sent_count: sentCount,
                                                                                                                                                                                                   failed_count: Math.max(
                                                                                                                                                                                                   failedCount,
                                                                                                                                                                                                   totalDevices - sentCount,
                                                                                                                                                                                                   ),
                                                                                                                                                                                                   delivery_status: sentCount > 0
                                                                                                                                                                                                   ? "partial"
                                                                                                                                                                                                   : "failed",
                                                                                                                                                                                                   error_message: message.slice(0, 4000),
                                                                                                                                                                                                   });

                                                                                                                                                                                                   return new Response(
                                                                                                                                                                                                   JSON.stringify({
                                                                                                                                                                                                   error: message,
                                                                                                                                                                                                   }),
                                                                                                                                                                                                   {
                                                                                                                                                                                                   status: 500,
                                                                                                                                                                                                   headers: corsHeaders,
                                                                                                                                                                                                   },
                                                                                                                                                                                                   );
                                                                                                                                                                                                   }
                                                                                                                                                                                                   });
                                                                                                                                                                                                   
                                                                                                                                                                                                                                                                                                                                                     