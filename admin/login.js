import { supabase as client } from "./supabase-client.js?v=webview-bridge-20261215-3";
import { ADMIN_EMAIL } from "./supabase-config.js";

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

      // افتح لوحة الإدارة مباشرة بعد تأكيد نجاح المصادقة، دون انتظار حدث قد يتأخر.
      const openDashboard = window.astroHandleAdminSession;
      if (typeof openDashboard !== "function") {
        throw new Error("تم قبول بيانات الدخول، لكن ملف لوحة الإدارة لم يكتمل تحميله. حدّث الصفحة وحاول مجدداً.");
      }
      await openDashboard(result.data.session);
      show("تم تسجيل الدخول وفتح لوحة الإدارة بنجاح.");
      passwordInput.value = "";
    } catch (error) {
      show("تعذر تسجيل الدخول: " + (error?.message || String(error)), true);
    } finally {
      button.disabled = false;
    }
  });
}
