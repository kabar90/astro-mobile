import { supabase as client } from "./supabase-client.js?v=admin-auth-ui-reveal-20261215-8";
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

      // المصادقة نجحت؛ أظهر لوحة الإدارة فوراً حتى لا تبقى واجهة الدخول معلقة
      // إذا تأخر حدث onAuthStateChange أو تهيئة وحدات لوحة التحكم.
      show("تم قبول تسجيل الدخول. جارٍ فتح لوحة الإدارة...");
      document.getElementById("login")?.classList.add("hide");
      document.getElementById("dash")?.classList.remove("hide");
      document.getElementById("logout")?.classList.remove("hide");

      const deadline = Date.now() + 10000;
      while (typeof window.astroHandleAdminSession !== "function" && Date.now() < deadline) {
        await new Promise(resolve => setTimeout(resolve, 100));
      }
      if (typeof window.astroHandleAdminSession === "function") {
        await window.astroHandleAdminSession(result.data.session);
      } else {
        // الواجهة أصبحت ظاهرة بالفعل؛ اترك رسالة واضحة بدلاً من إبقاء المستخدم عند الدخول.
        show("تم تسجيل الدخول، لكن ملف إدارة البيانات لم يكتمل تحميله. حدّث الصفحة.", true);
        return;
      }
      show("تم تسجيل الدخول وفتح لوحة الإدارة بنجاح.");
      passwordInput.value = "";
    } catch (error) {
      show("تعذر تسجيل الدخول: " + (error?.message || String(error)), true);
    } finally {
      button.disabled = false;
    }
  });
}
