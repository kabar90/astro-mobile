import { createClient } from "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm";
import { SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, ADMIN_EMAIL } from "./supabase-config.js";

// استخدم نفس عميل لوحة الإدارة إن كان قد تم تحميله، لتفادي إنشاء جلستين منفصلتين.
const client = window.supabaseClient || createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, {
  auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true }
});

const button = document.getElementById("loginBtn");
const message = document.getElementById("loginMsg");
const emailInput = document.getElementById("email");
const passwordInput = document.getElementById("password");

function show(text, isError = false) {
  if (!message) return;
  message.textContent = text;
  message.style.color = isError ? "#b42318" : "#16734a";
}

if (button) {
  button.addEventListener("click", async (event) => {
    event.preventDefault();
    const email = emailInput?.value.trim() || "";
    const password = passwordInput?.value || "";
    if (!email || !password) {
      show("أدخل البريد الإلكتروني وكلمة المرور.", true);
      return;
    }

    button.disabled = true;
    show("جارٍ الاتصال بخدمة تسجيل الدخول...");
    try {
      const result = await Promise.race([
        client.auth.signInWithPassword({ email, password }),
        new Promise((_, reject) => setTimeout(() => reject(new Error("انتهت مهلة الاتصال بخدمة Supabase. أعد المحاولة.")), 20000))
      ]);
      if (result.error) throw result.error;

      if ((result.data.user?.email || "").toLowerCase() !== ADMIN_EMAIL.toLowerCase()) {
        await client.auth.signOut();
        throw new Error("هذا الحساب غير مصرح له بإدارة المتجر.");
      }

      // لا نعيد تحميل الصفحة؛ مستمع onAuthStateChange في app.js يفتح لوحة الإدارة مباشرة.
      show("تم تسجيل الدخول بنجاح. جارٍ فتح لوحة الإدارة...");
      passwordInput.value = "";
    } catch (error) {
      show("تعذر تسجيل الدخول: " + (error?.message || String(error)), true);
    } finally {
      button.disabled = false;
    }
  });
}
