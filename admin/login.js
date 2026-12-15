import { supabase as client } from "./supabase-client.js?v=admin-auth-init-fix-20261215-7";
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
      show("تم إرسال طلب الدخول إلى Supabase، في انتظار رد المصادقة...");
      const result = await Promise.race([
        client.auth.signInWithPassword({ email, password }),
        new Promise((_, reject) => setTimeout(() => reject(new Error("لم ترد خدمة تسجيل الدخول خلال 20 ثانية. تحقق من الاتصال ثم أعد المحاولة.")), 20000))
      ]);
      if (result.error) throw result.error;

      if ((result.data.user?.email || "").toLowerCase() !== ADMIN_EMAIL.toLowerCase()) {
        await client.auth.signOut();
        throw new Error("هذا الحساب غير مصرح له بإدارة المتجر.");
      }

      // افتح لوحة الإدارة مباشرة بعد تأكيد نجاح المصادقة، دون انتظار حدث قد يتأخر.
      // وحدات JavaScript المستقلة قد تنفذ بترتيب مختلف؛ انتظر جاهزية app.js
      // بدلاً من افتراض أن دالة فتح اللوحة موجودة فور انتهاء طلب المصادقة.
      const waitForDashboardHandler = async () => {
        const deadline = Date.now() + 15000;
        while (typeof window.astroHandleAdminSession !== "function" && Date.now() < deadline) {
          await new Promise(resolve => setTimeout(resolve, 100));
        }
        if (typeof window.astroHandleAdminSession !== "function") {
          throw new Error("تم قبول بيانات الدخول، لكن ملف لوحة الإدارة لم يجهز خلال 15 ثانية. أعد تحديث الصفحة.");
        }
        return window.astroHandleAdminSession;
      };
      const openDashboard = await waitForDashboardHandler();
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
