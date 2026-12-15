import { createClient } from "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm";
import { SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY } from "./supabase-config.js";

// عميل واحد مشترك بين صفحة تسجيل الدخول ولوحة الإدارة وتطبيق APK.
export const supabase = createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, {
  auth: {
    persistSession: true,
    autoRefreshToken: true,
    detectSessionInUrl: true,
    flowType: "pkce"
  }
});

// جسر WebView في تطبيق ASTRO MOBILE ADMIN يعتمد على هذين الاسمين.
if (typeof window !== "undefined") {
  window.supabaseClient = supabase;
  window.sb = supabase;
}
