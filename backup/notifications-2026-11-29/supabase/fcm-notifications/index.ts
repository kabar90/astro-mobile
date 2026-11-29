import { createClient } from "npm:@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

  try {
    const authorization = req.headers.get("Authorization") || "";
    const accessToken = authorization.replace(/^Bearer\s+/i, "").trim();
    if (!accessToken) return json({ error: "Unauthorized" }, 401);

    const url = Deno.env.get("SUPABASE_URL");
    const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    if (!url || !anonKey || !serviceKey) throw new Error("Missing Supabase secrets");

    const authClient = createClient(url, anonKey, {
      global: { headers: { Authorization: `Bearer ${accessToken}` } },
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data: authData, error: authError } = await authClient.auth.getUser();
    if (authError || !authData.user) return json({ error: "Unauthorized" }, 401);

    const body = await req.json();
    const action = String(body.action || "");
    const user = authData.user;
    const userPhone = String(user.user_metadata?.phone || "").trim();

    if (action === "diagnostic") {
      const requestedUserId = String(body.user_id || "");
      if (requestedUserId && requestedUserId !== user.id) {
        return json({ error: "User mismatch" }, 403);
      }
      console.error("ASTRO_FCM_DIAGNOSTIC", JSON.stringify({
        user_id: user.id,
        phone_suffix: String(body.phone_suffix || "").slice(0, 4),
        stage: String(body.stage || "").slice(0, 40),
        attempt: Number(body.attempt || 0),
        platform: String(body.platform || "").slice(0, 20),
        error: String(body.error || "").slice(0, 500),
        at: new Date().toISOString(),
      }));
      return json({ success: true });
    }

    if (action !== "register") return json({ error: "Unsupported action" }, 400);

    const phone = String(body.phone || "").trim();
    const token = String(body.token || "").trim();
    const platform = String(body.platform || "android").trim();

    const digits = (value: string) => value.replace(/\D/g, "");
    if (!phone || !token) return json({ error: "Phone and token required" }, 400);
    if (!userPhone || digits(userPhone) !== digits(phone)) {
      return json({ error: "Phone does not match authenticated account" }, 403);
    }
    if (token.length < 50 || token.length > 4096) {
      return json({ error: "Invalid FCM token" }, 400);
    }
    if (!["android", "ios", "web"].includes(platform)) {
      return json({ error: "Invalid platform" }, 400);
    }

    const db = createClient(url, serviceKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { error } = await db.from("astro_device_tokens").upsert({
      phone, token, platform, updated_at: new Date().toISOString(),
    }, { onConflict: "token" });

    if (error) {
      console.error("ASTRO_FCM_REGISTER_DB_ERROR", error.message);
      return json({ error: "Device registration failed" }, 500);
    }

    console.log("ASTRO_FCM_REGISTERED", JSON.stringify({
      user_id: user.id,
      phone_suffix: digits(phone).slice(-4),
      platform,
      at: new Date().toISOString(),
    }));
    return json({ success: true });
  } catch (error) {
    console.error("ASTRO_FCM_FUNCTION_ERROR", error);
    return json({ error: "Registration failed" }, 500);
  }
});