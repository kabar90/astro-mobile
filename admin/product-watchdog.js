// Independent diagnostics for the admin product list.
(() => {
  const getList = () => document.getElementById("productList");
  const stuck = () => {
    const el = getList();
    return el && /جارٍ تحميل المنتجات/.test(el.textContent || "");
  };
  const report = (detail) => {
    const el = getList();
    if (!el || !stuck()) return;
    el.textContent = "تعذر تشغيل تحميل المنتجات: " + detail;
    const status = document.getElementById("productFilterMsg");
    if (status) status.textContent = "أرسل صورة هذه الرسالة لتحديد الخطأ بدقة.";
  };
  window.addEventListener("error", event => {
    if (stuck()) report(event.message || event.filename || "خطأ JavaScript غير محدد");
  });
  window.addEventListener("unhandledrejection", event => {
    if (stuck()) report(event.reason?.message || String(event.reason || "رفض JavaScript غير معالج"));
  });
  window.setTimeout(() => {
    if (stuck()) report("ملف إدارة المنتجات لم يُكمل التهيئة خلال 25 ثانية. قد يكون app.js لم يُحمّل أو توقف أثناء التنفيذ.");
  }, 25000);
})();
