
import { supabase } from "./supabase-client.js?v=admin-auth-ui-reveal-20261215-8";
import { ADMIN_EMAIL, SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY } from "./supabase-config.js";

// عميل Supabase نفسه مستخدم أيضاً في login.js.

const $ = (id) => document.getElementById(id);

let currentUser = null;
let currentImageUrl = "";

// نشر دالة فتح لوحة الإدارة فور بدء تنفيذ الوحدة؛ دالة showSession معرفة لاحقاً
// كـ function declaration ولذلك تكون متاحة هنا بفضل hoisting.
window.astroHandleAdminSession = (session) => showSession(session);

// ========================================
// الرسائل العامة
// ========================================

const setMessage = (id, message, error = false) => {
  const el = $(id);
  if (!el) return;

  el.textContent = message;
  el.style.color = error ? "#b42318" : "#16734a";
};

// ========================================
// التحقق من المدير وإدارة الجلسة
// ========================================

let ordersRealtimeChannel = null;
let ordersPollingTimer = null;
let lastNotifiedOrderId = 0;
let orderNotificationIds = new Set();
let reservationsRealtimeChannel = null;
let digitalServiceOrdersRealtimeChannel = null;
let digitalServiceOrderNotificationIds = new Set();
let reservationsPollingTimer = null;
let lastNotifiedReservationId = 0;
let reservationNotificationIds = new Set();

let astroAdminServiceWorker = null;

async function prepareAdminNotificationWorker() {
  if (!("serviceWorker" in navigator)) throw new Error("متصفحك لا يدعم خدمة إشعارات الخلفية.");
  astroAdminServiceWorker = await navigator.serviceWorker.register("./astro-admin-sw.js", { scope: "./" });
  await navigator.serviceWorker.ready;
  return astroAdminServiceWorker;
}

function refreshBrowserNotificationStatus() {
  const status = $("browserNotificationStatus");
  const button = $("enableBrowserNotifications");
  if (!status || !button) return;
  if (!window.isSecureContext) {
    status.textContent = "يلزم فتح لوحة التحكم عبر HTTPS لتفعيل الإشعارات.";
    return;
  }
  if (!("Notification" in window)) {
    status.textContent = "هذا المتصفح لا يدعم إشعارات المتصفح.";
    button.disabled = true;
    return;
  }
  if (Notification.permission === "granted") {
    status.textContent = "تم السماح بالإشعارات. جارٍ تجهيز إشعارات الخلفية...";
    button.textContent = "تجهيز الإشعارات";
    button.disabled = false;
  } else if (Notification.permission === "denied") {
    status.textContent = "الإشعارات محظورة لهذا الموقع. افتح إعدادات الموقع في Chrome واسمح بالإشعارات.";
    button.textContent = "الإشعارات محظورة";
    button.disabled = true;
  } else {
    status.textContent = "اضغط تفعيل واسمح للمتصفح بإرسال التنبيهات.";
    button.textContent = "تفعيل إشعارات المتصفح";
    button.disabled = false;
  }
}

$("enableBrowserNotifications")?.addEventListener("click", async () => {
  const button = $("enableBrowserNotifications");
  const status = $("browserNotificationStatus");
  if (button) button.disabled = true;
  if (status) status.textContent = "جارٍ طلب إذن الإشعارات...";
  try {
    if (!("Notification" in window)) throw new Error("المتصفح لا يدعم الإشعارات.");
    let permission = Notification.permission;
    if (permission === "default") permission = await Notification.requestPermission();
    if (permission !== "granted") {
      refreshBrowserNotificationStatus();
      if (status && permission !== "denied") status.textContent = "لم يتم منح إذن الإشعارات.";
      return;
    }
    const registration = await prepareAdminNotificationWorker();
    await registration.showNotification("ASTRO MOBILE", {
      body: "تم تفعيل إشعارات لوحة التحكم بنجاح.",
      tag: "astro-admin-notification-test",
      icon: "./astro-logo.jpg",
      dir: "rtl",
      lang: "ar"
    });
    if (status) status.textContent = "تم تفعيل إشعارات المتصفح بنجاح. ستصلك تنبيهات الطلبات الجديدة.";
    if (button) {
      button.textContent = "الإشعارات مفعّلة";
      button.disabled = true;
    }
  } catch (error) {
    if (status) status.textContent = "تعذر التفعيل: " + (error?.message || String(error));
    if (button) button.disabled = false;
    console.error("ASTRO browser notification setup failed:", error);
  }
});

refreshBrowserNotificationStatus();

async function showBrowserNewOrderNotification(order) {
  if (!("Notification" in window) || Notification.permission !== "granted") return;
  try {
    const registration = astroAdminServiceWorker || await prepareAdminNotificationWorker();
    await registration.showNotification("طلب جديد في ASTRO MOBILE", {
      body: "طلب رقم " + order.id + " من " + (order.customer_name || "عميل"),
      tag: "astro-new-order-" + order.id,
      renotify: true,
      icon: "./astro-logo.jpg",
      dir: "rtl",
      lang: "ar"
    });
  } catch (error) {
    console.error("ASTRO new-order browser notification failed:", error);
  }
}

function showNewOrderAlert(order) {
  let toast = document.getElementById("astroNewOrderToast");
  if (!toast) {
    toast = document.createElement("div");
    toast.id = "astroNewOrderToast";
    toast.setAttribute("role", "alert");
    toast.style.cssText = "position:fixed;z-index:99999;top:18px;left:18px;right:18px;max-width:440px;margin:auto;background:#123b68;color:#fff;padding:14px 18px;border-radius:12px;box-shadow:0 8px 28px #0004;font-weight:700;direction:rtl";
    document.body.appendChild(toast);
  }
  toast.textContent = "طلب جديد من " + (order.customer_name || "عميل") + " — رقم الطلب #" + order.id;
  toast.style.display = "block";
  clearTimeout(window.astroNewOrderToastTimer);
  window.astroNewOrderToastTimer = setTimeout(() => { toast.style.display = "none"; }, 9000);
}

async function notifyAdminOfNewOrder(order) {
  const id = Number(order?.id);
  if (!currentUser || !Number.isSafeInteger(id) || id <= lastNotifiedOrderId || orderNotificationIds.has(id)) return;
  orderNotificationIds.add(id);
  lastNotifiedOrderId = Math.max(lastNotifiedOrderId, id);
  showNewOrderAlert(order);
  await showBrowserNewOrderNotification(order);
  await loadOrders(id);
}

async function pollForNewOrders() {
  if (!currentUser) return;
  const { data, error } = await supabase
    .from("orders")
    .select("id,customer_name")
    .order("id", { ascending: false })
    .limit(1);
  if (error) {
    console.warn("ASTRO order fallback polling failed:", error.message);
    return;
  }
  const newest = data?.[0];
  if (!newest) return;
  if (lastNotifiedOrderId === 0) {
    lastNotifiedOrderId = Number(newest.id) || 0;
    return;
  }
  if (Number(newest.id) > lastNotifiedOrderId) {
    await notifyAdminOfNewOrder(newest);
  }
}

async function subscribeToNewOrders() {
  if (ordersRealtimeChannel) {
    await supabase.removeChannel(ordersRealtimeChannel);
    ordersRealtimeChannel = null;
  }
  if (ordersPollingTimer) clearInterval(ordersPollingTimer);

  const { data: latestOrders, error: latestError } = await supabase
    .from("orders").select("id").order("id", { ascending: false }).limit(1);
  if (!latestError && latestOrders?.length) {
    lastNotifiedOrderId = Number(latestOrders[0].id) || 0;
  }

  ordersRealtimeChannel = supabase.channel("astro-admin-orders-live")
    .on("postgres_changes", { event: "INSERT", schema: "public", table: "orders" }, async (payload) => {
      if (!payload?.new?.id) return;
      await notifyAdminOfNewOrder(payload.new);
    })
    .subscribe((status) => {
      console.log("ASTRO orders realtime:", status);
      const statusEl = $("browserNotificationStatus");
      if (statusEl && currentUser) {
        if (status === "SUBSCRIBED") statusEl.textContent = "إشعارات المتصفح مفعّلة ومتصلة بتنبيهات الطلبات.";
        else if (status === "CHANNEL_ERROR" || status === "TIMED_OUT") statusEl.textContent = "تنبيه: اتصال الطلبات المباشر غير مستقر؛ يعمل الفحص الاحتياطي تلقائياً.";
      }
    });

  // فحص احتياطي كل 12 ثانية حتى لا تضيع تنبيهات الطلبات عند انقطاع Realtime.
  ordersPollingTimer = setInterval(() => {
    pollForNewOrders().catch(error => console.warn("ASTRO order polling error:", error));
  }, 12000);
}

async function subscribeToDigitalServiceOrders() {
  if (digitalServiceOrdersRealtimeChannel) {
    await supabase.removeChannel(digitalServiceOrdersRealtimeChannel);
    digitalServiceOrdersRealtimeChannel = null;
  }
  digitalServiceOrdersRealtimeChannel = supabase.channel("astro-admin-digital-service-orders-live")
    .on("postgres_changes", { event: "INSERT", schema: "public", table: "digital_service_orders" }, async (payload) => {
      const order = payload?.new;
      const id = Number(order?.id);
      if (!Number.isSafeInteger(id) || id <= 0 || digitalServiceOrderNotificationIds.has(id)) return;
      digitalServiceOrderNotificationIds.add(id);
      const serviceName = order.service_name_snapshot || "خدمة رقمية";
      let toast = document.getElementById("astroNewDigitalServiceOrderToast");
      if (!toast) {
        toast = document.createElement("div");
        toast.id = "astroNewDigitalServiceOrderToast";
        toast.setAttribute("role", "alert");
        toast.style.cssText = "position:fixed;z-index:100001;top:136px;left:18px;right:18px;max-width:460px;margin:auto;background:#075985;color:#fff;padding:15px 18px;border-radius:12px;box-shadow:0 8px 28px #0004;font-weight:700;direction:rtl;cursor:pointer";
        toast.addEventListener("click", () => {
          document.querySelector('[data-view="digitalServicesView"]')?.click();
          toast.style.display = "none";
        });
        document.body.appendChild(toast);
      }
      toast.textContent = "طلب خدمة رقمية جديد: " + serviceName + " — رقم الطلب #" + id + " (اضغط لعرض الطلب)";
      toast.style.display = "block";
      clearTimeout(window.astroNewDigitalServiceOrderToastTimer);
      window.astroNewDigitalServiceOrderToastTimer = setTimeout(() => { toast.style.display = "none"; }, 12000);
      if ("Notification" in window && Notification.permission === "granted") {
        try {
          const registration = astroAdminServiceWorker || await prepareAdminNotificationWorker();
          await registration.showNotification("طلب خدمة رقمية جديد في ASTRO MOBILE", {
            body: serviceName + " — رقم الطلب #" + id,
            tag: "astro-digital-service-order-" + id,
            renotify: true, icon: "./astro-logo.jpg", dir: "rtl", lang: "ar"
          });
        } catch (error) {
          console.warn("ASTRO digital service order browser notification failed:", error);
        }
      }
    })
    .subscribe((status) => {
      console.log("ASTRO digital service orders realtime:", status);
      const statusEl = $("browserNotificationStatus");
      if (statusEl && currentUser && (status === "CHANNEL_ERROR" || status === "TIMED_OUT")) {
        statusEl.textContent = "تنبيه: اتصال الخدمات الرقمية غير مستقر؛ إشعارات الهاتف تعمل عبر Firebase.";
      }
    });
}

function showNewReservationAlert(reservation) {
  let toast = document.getElementById("astroNewReservationToast");
  if (!toast) {
    toast = document.createElement("div");
    toast.id = "astroNewReservationToast";
    toast.setAttribute("role", "alert");
    toast.style.cssText = "position:fixed;z-index:100000;top:76px;left:18px;right:18px;max-width:460px;margin:auto;background:#5b2b91;color:#fff;padding:15px 18px;border-radius:12px;box-shadow:0 8px 28px #0004;font-weight:700;direction:rtl;cursor:pointer";
    toast.addEventListener("click", () => {
      document.querySelector('[data-view="productReservations"]')?.click();
      toast.style.display = "none";
    });
    document.body.appendChild(toast);
  }
  toast.textContent = "حجز منتج جديد: " + (reservation.product_name || "منتج") +
    " — العميل: " + (reservation.customer_name || "عميل") +
    " — رقم الحجز #" + reservation.id + " (اضغط لعرض الحجوزات)";
  toast.style.display = "block";
  clearTimeout(window.astroNewReservationToastTimer);
  window.astroNewReservationToastTimer = setTimeout(() => { toast.style.display = "none"; }, 12000);
  if ("Notification" in window && Notification.permission === "granted") {
    try {
      new Notification("حجز منتج جديد في ASTRO MOBILE", {
        body: (reservation.product_name || "منتج") + " — " + (reservation.customer_name || "عميل"),
        tag: "astro-product-reservation-" + reservation.id
      });
    } catch (error) {
      console.warn("ASTRO reservation browser notification failed:", error);
    }
  }
}

function showReservationBalanceAlert(reservation) {
  let toast = document.getElementById("astroReservationBalanceToast");
  if (!toast) {
    toast = document.createElement("div");
    toast.id = "astroReservationBalanceToast";
    toast.setAttribute("role", "alert");
    toast.style.cssText = "position:fixed;z-index:100002;top:196px;left:18px;right:18px;max-width:460px;margin:auto;background:#075985;color:#fff;padding:15px 18px;border-radius:12px;box-shadow:0 8px 28px #0004;font-weight:700;direction:rtl;cursor:pointer";
    toast.addEventListener("click", () => {
      document.querySelector('[data-view="productReservations"]')?.click();
      toast.style.display = "none";
    });
    document.body.appendChild(toast);
  }
  const paymentLabel = reservation.remaining_payment_method === "cash" ? "كاش" : "تحويل مصرفي";
  toast.textContent = "دفعة متبقية جديدة لحجز رقم #" + reservation.id + " — " + paymentLabel + " (اضغط للمراجعة)";
  toast.style.display = "block";
  clearTimeout(window.astroReservationBalanceToastTimer);
  window.astroReservationBalanceToastTimer = setTimeout(() => { toast.style.display = "none"; }, 14000);
  if ("Notification" in window && Notification.permission === "granted") {
    try {
      new Notification("دفعة متبقية في ASTRO MOBILE", {
        body: "حجز رقم #" + reservation.id + " — " + paymentLabel,
        tag: "astro-reservation-balance-" + reservation.id
      });
    } catch (error) {
      console.warn("ASTRO reservation balance browser notification failed:", error);
    }
  }
}

async function notifyAdminOfNewReservation(reservation) {
  const id = Number(reservation?.id);
  if (!currentUser || !Number.isSafeInteger(id) || id <= lastNotifiedReservationId || reservationNotificationIds.has(id)) return;
  reservationNotificationIds.add(id);
  lastNotifiedReservationId = Math.max(lastNotifiedReservationId, id);
  showNewReservationAlert(reservation);
  const view = document.querySelector('[data-view="productReservations"]');
  if (view && !document.getElementById("productReservations")?.classList.contains("hide")) {
    await loadProductReservations();
  }
}

async function pollForNewReservations() {
  if (!currentUser) return;
  const { data, error } = await supabase
    .from("product_reservations")
    .select("id,product_name,customer_name")
    .order("id", { ascending: false })
    .limit(1);
  if (error) {
    console.warn("ASTRO reservation fallback polling failed:", error.message);
    return;
  }
  const newest = data?.[0];
  if (!newest) return;
  if (lastNotifiedReservationId === 0) {
    lastNotifiedReservationId = Number(newest.id) || 0;
    return;
  }
  if (Number(newest.id) > lastNotifiedReservationId) {
    await notifyAdminOfNewReservation(newest);
  }
}

async function subscribeToNewReservations() {
  if (reservationsRealtimeChannel) {
    await supabase.removeChannel(reservationsRealtimeChannel);
    reservationsRealtimeChannel = null;
  }
  if (reservationsPollingTimer) clearInterval(reservationsPollingTimer);

  const { data: latest, error } = await supabase
    .from("product_reservations")
    .select("id")
    .order("id", { ascending: false })
    .limit(1);
  if (!error && latest?.length) {
    lastNotifiedReservationId = Number(latest[0].id) || 0;
  }

  // Show the newest still-pending reservation when the admin opens the dashboard,
  // including reservations created before this realtime subscription was deployed.
  const { data: pendingReservations, error: pendingError } = await supabase
    .from("product_reservations")
    .select("id,product_name,customer_name")
    .eq("status", "new")
    .order("created_at", { ascending: false })
    .limit(1);
  if (!pendingError && pendingReservations?.length) {
    showNewReservationAlert(pendingReservations[0]);
  }

  reservationsRealtimeChannel = supabase.channel("astro-admin-product-reservations-live")
    .on("postgres_changes", { event: "INSERT", schema: "public", table: "product_reservations" }, async (payload) => {
      if (!payload?.new?.id) return;
      await notifyAdminOfNewReservation(payload.new);
    })
    .on("postgres_changes", { event: "UPDATE", schema: "public", table: "product_reservations" }, async (payload) => {
      const row = payload?.new;
      if (!row?.id || !currentUser) return;
      if (["submitted", "cash_pending"].includes(row.remaining_payment_status)) {
        showReservationBalanceAlert(row);
      }
      const view = document.querySelector('[data-view="productReservations"]');
      if (view && !document.getElementById("productReservations")?.classList.contains("hide")) {
        await loadProductReservations();
      }
    })
    .subscribe((status) => {
      console.log("ASTRO product reservations realtime:", status);
      const statusEl = $("productReservationsMsg");
      if (statusEl && currentUser && (status === "CHANNEL_ERROR" || status === "TIMED_OUT")) {
        statusEl.textContent = "تنبيه: الاتصال الفوري بالحجوزات غير مستقر؛ يعمل الفحص الاحتياطي تلقائياً.";
      }
    });

  reservationsPollingTimer = setInterval(() => {
    pollForNewReservations().catch(error => console.warn("ASTRO reservation polling error:", error));
  }, 12000);
}

async function showSession(session) {
  const user = session?.user;

  // منع تنفيذ تحميل لوحة التحكم مرتين لنفس جلسة المدير
  if (user && currentUser?.id === user.id) return;

  if (
    user &&
    (user.email || "").toLowerCase() === ADMIN_EMAIL.toLowerCase()
  ) {
    currentUser = user;

    // اطلب من تطبيق Android تسجيل رمز Firebase فقط بعد وجود جلسة مدير مؤكدة.
    try { window.AdminRequest?.postMessage("REGISTER_ADMIN_DEVICE"); } catch (_) {}

    $("login")?.classList.add("hide");
    $("dash")?.classList.remove("hide");
    $("logout")?.classList.remove("hide");


    // شغّل كل قسم بشكل مستقل؛ فشل أو تعليق قسم واحد لا يوقف بقية لوحة الإدارة.
    const dashboardLoads = [
      ["الأقسام", loadCategories],
      ["المنتجات", loadProducts],
      ["الطلبات", loadOrders],
      ["مدن التوصيل", loadDeliveryCities]
    ];
    await Promise.allSettled(dashboardLoads.map(async ([name, loader]) => {
      try {
        await loader();
      } catch (error) {
        console.error(`ASTRO dashboard ${name} load error:`, error);
        const targetId = name === "الأقسام" ? "categoryList"
          : name === "المنتجات" ? "productList"
          : name === "الطلبات" ? "orderList" : "deliveryCityList";
        const target = $(targetId);
        if (target) target.textContent = `تعذر تحميل ${name}: ${error?.message || error}`;
      }
    }));
    subscribeToNewOrders();
    subscribeToNewReservations();
    subscribeToDigitalServiceOrders();

  } else {
    currentUser = null;
    if (ordersRealtimeChannel) {
      supabase.removeChannel(ordersRealtimeChannel);
      ordersRealtimeChannel = null;
    }
    if (ordersPollingTimer) {
      clearInterval(ordersPollingTimer);
      ordersPollingTimer = null;
    }
    if (reservationsRealtimeChannel) {
      supabase.removeChannel(reservationsRealtimeChannel);
      reservationsRealtimeChannel = null;
    }
    if (reservationsPollingTimer) {
      clearInterval(reservationsPollingTimer);
      reservationsPollingTimer = null;
    }

    if (user) {
      await supabase.auth.signOut();
    }

    $("login")?.classList.remove("hide");
    $("dash")?.classList.add("hide");
    $("logout")?.classList.add("hide");
  }
}


// لا نستدعي getSession هنا بالتوازي مع تسجيل الدخول؛ عميل Supabase
// يرسل حدث INITIAL_SESSION تلقائياً عبر onAuthStateChange عند جاهزيته.
// هذا يمنع تنافس عمليتي استعادة الجلسة وتسجيل الدخول على قفل Auth.

// ========================================
// تسجيل الدخول
// ========================================

// تم نقل تسجيل الدخول إلى login.js مستقل حتى يعمل حتى عند تعطل تحميل بقية لوحة الإدارة.


// ========================================
// تسجيل الخروج
// ========================================

$("logout")?.addEventListener("click", async () => {
  const { error } = await supabase.auth.signOut();
  if (error) {
    setMessage("loginMsg", `تعذر تسجيل الخروج: ${error.message}`, true);
  }
});

// متابعة تغييرات الجلسة خارج قفل مصادقة Supabase
supabase.auth.onAuthStateChange((_event, session) => {
  setTimeout(() => {
    showSession(session).catch(error => {
      console.error("ASTRO session error:", error);
      setMessage("loginMsg", error.message || "تعذر تحميل لوحة التحكم.", true);
    });
  }, 0);
});


// ========================================
// إعدادات طريقة عرض الأقسام
// ========================================

const CATEGORY_DISPLAY_DEFAULTS = {
  id: 1,
  main_layout: "grid_2",
  subcategory_layout: "grid"
};

async function loadCategoryDisplaySettings() {
  const mainSelect = $("mainCategoryLayout");
  const subSelect = $("subcategoryLayout");
  if (!mainSelect || !subSelect) return;

  setMessage("categoryDisplaySettingsMsg", "جارٍ تحميل إعدادات عرض الأقسام...");

  try {
    const { data, error } = await supabase
      .from("category_display_settings")
      .select("id,main_layout,subcategory_layout")
      .eq("id", 1)
      .maybeSingle();

    if (error) throw error;

    const settings = data || CATEGORY_DISPLAY_DEFAULTS;
    mainSelect.value = ["grid_2", "grid_3", "horizontal"].includes(settings.main_layout)
      ? settings.main_layout
      : CATEGORY_DISPLAY_DEFAULTS.main_layout;
    subSelect.value = ["grid", "horizontal"].includes(settings.subcategory_layout)
      ? settings.subcategory_layout
      : CATEGORY_DISPLAY_DEFAULTS.subcategory_layout;

    setMessage(
      "categoryDisplaySettingsMsg",
      data ? "تم تحميل إعدادات عرض الأقسام." : "لم تُحفظ إعدادات بعد؛ يتم عرض القيم الافتراضية."
    );
  } catch (error) {
    console.error("ASTRO category display settings load error:", error);
    setMessage(
      "categoryDisplaySettingsMsg",
      `تعذر تحميل الإعدادات: ${error.message || error}`,
      true
    );
  }
}

async function saveCategoryDisplaySettings() {
  if (!currentUser) {
    return setMessage(
      "categoryDisplaySettingsMsg",
      "انتهت جلسة المدير. سجّل الدخول مجدداً.",
      true
    );
  }

  const mainLayout = $("mainCategoryLayout")?.value;
  const subcategoryLayout = $("subcategoryLayout")?.value;

  if (!["grid_2", "grid_3", "horizontal"].includes(mainLayout)) {
    return setMessage("categoryDisplaySettingsMsg", "اختر طريقة عرض صحيحة للأقسام الرئيسية.", true);
  }

  if (!["grid", "horizontal"].includes(subcategoryLayout)) {
    return setMessage("categoryDisplaySettingsMsg", "اختر طريقة عرض صحيحة للأقسام الفرعية.", true);
  }

  const button = $("saveCategoryDisplaySettings");
  if (button) button.disabled = true;
  setMessage("categoryDisplaySettingsMsg", "جارٍ حفظ إعدادات عرض الأقسام...");

  try {
    const { error } = await supabase
      .from("category_display_settings")
      .upsert({
        id: 1,
        main_layout: mainLayout,
        subcategory_layout: subcategoryLayout,
        updated_at: new Date().toISOString()
      }, { onConflict: "id" });

    if (error) throw error;

    setMessage("categoryDisplaySettingsMsg", "تم حفظ إعدادات عرض الأقسام بنجاح.");
  } catch (error) {
    console.error("ASTRO category display settings save error:", error);
    setMessage(
      "categoryDisplaySettingsMsg",
      `تعذر حفظ الإعدادات: ${error.message || error}`,
      true
    );
  } finally {
    if (button) button.disabled = false;
  }
}

$("saveCategoryDisplaySettings")?.addEventListener("click", saveCategoryDisplaySettings);
$("refreshCategoryDisplaySettings")?.addEventListener("click", loadCategoryDisplaySettings);

// ========================================
// إعدادات صفحة تواصل معنا
// ========================================
const CONTACT_DEFAULT_ADDRESS = "طرابلس، أبوسليم، شارع أم درمان الرئيسي، بالقرب من شارع السلام";

async function loadStoreContact() {
  setMessage("storeContactMsg", "جارٍ تحميل بيانات التواصل...");
  try {
    const { data, error } = await supabase.from("store_contact_settings")
      .select("id,address,phone,whatsapp,facebook_url,instagram_url,tiktok_url,working_hours")
      .eq("id", 1).maybeSingle();
    if (error) throw error;
    const row = data || {};
    $("contactAddress").value = row.address || CONTACT_DEFAULT_ADDRESS;
    $("contactPhone").value = row.phone || "";
    $("contactWhatsapp").value = row.whatsapp || "";
    $("contactFacebook").value = row.facebook_url || "";
    $("contactInstagram").value = row.instagram_url || "";
    $("contactTiktok").value = row.tiktok_url || "";
    $("contactHours").value = row.working_hours || "";
    setMessage("storeContactMsg", "تم تحميل بيانات التواصل.");
  } catch (error) {
    console.error("ASTRO contact settings load error:", error);
    setMessage("storeContactMsg", `تعذر تحميل البيانات: ${error.message || error}`, true);
  }
}

async function saveStoreContact() {
  if (!currentUser) return setMessage("storeContactMsg", "سجّل الدخول مجدداً.", true);
  const button = $("saveStoreContact");
  button.disabled = true;
  setMessage("storeContactMsg", "جارٍ حفظ البيانات...");
  try {
    const payload = {
      id: 1,
      address: $("contactAddress").value.trim(),
      phone: $("contactPhone").value.trim(),
      whatsapp: $("contactWhatsapp").value.trim(),
      facebook_url: $("contactFacebook").value.trim(),
      instagram_url: $("contactInstagram").value.trim(),
      tiktok_url: $("contactTiktok").value.trim(),
      working_hours: $("contactHours").value.trim(),
      updated_at: new Date().toISOString()
    };
    const { error } = await supabase.from("store_contact_settings").upsert(payload, { onConflict: "id" });
    if (error) throw error;
    setMessage("storeContactMsg", "تم حفظ بيانات التواصل بنجاح.");
  } catch (error) {
    console.error("ASTRO contact settings save error:", error);
    setMessage("storeContactMsg", `تعذر حفظ البيانات: ${error.message || error}`, true);
  } finally { button.disabled = false; }
}

$("saveStoreContact")?.addEventListener("click", saveStoreContact);
$("refreshStoreContact")?.addEventListener("click", loadStoreContact);

// ========================================
// التنقل بين أقسام لوحة التحكم
// ========================================

document.querySelectorAll("nav button").forEach(button => {
  button.addEventListener("click", async () => {

    const views = [
      "products",
      "productReservations",
      "categories",
      "offers",
      "orders",
      "delivery",
      "bank",
      "categoryDisplaySettings",
      "storeContact",
      "analytics",
      "productInquiries",
      "serviceInquiriesView"
    ];

    views.forEach(view => {
      const section = $(view);

      if (section) {
        section.classList.toggle(
          "hide",
          view !== button.dataset.view
        );
      }
    });

    if (button.dataset.view === "products") {
      await loadProducts();
    }

    if (button.dataset.view === "productReservations") {
      await loadProductReservations();
    }

    if (button.dataset.view === "categories") {
      await loadCategories();
    }

    if (button.dataset.view === "orders") {
      await loadOrders();
    }

    if (button.dataset.view === "productInquiries") {
      await window.loadProductInquiries?.();
    }

    if (button.dataset.view === "delivery") {
      await loadDeliveryCities();
    }

    if (button.dataset.view === "categoryDisplaySettings") {
      await loadCategoryDisplaySettings();
    }

    if (button.dataset.view === "storeContact") {
      await loadStoreContact();
    }

    if (button.dataset.view === "analytics") {
      await window.ASTROAnalytics?.refresh?.();
    }

  });
});

// ========================================
// إرسال إشعار ترويجي للعملاء
// ========================================



// ========================================
// إعادة ضبط نموذج المنتج
// ========================================

function resetForm() {
  const form = $("form");
  if (!form) return;

  form.reset();

  $("pid").value = "";
  $("colors").value = "";

  currentImageUrl = "";

  $("imageUrl").value = "";
  $("imageFile").value = "";

  $("preview").removeAttribute("src");
  $("preview").classList.add("hide");

  $("active").checked = true;
  if ($("availabilityType")) $("availabilityType").value = "in_stock";
  if ($("preorderLeadTime")) $("preorderLeadTime").value = "";
  if ($("reservationDepositAmount")) $("reservationDepositAmount").value = "0";

  if ($("rewardEnabled")) $("rewardEnabled").checked = false;
  if ($("rewardPoints")) $("rewardPoints").value = "0";

  $("uploadMsg").textContent =
    "اختر صورة من هاتفك، وسيتم رفعها إلى Supabase عند حفظ المنتج.";

  setMessage("formMsg", "");

  if ($("subcategory")) {
    $("subcategory").replaceChildren(new Option("اختر القسم الرئيسي أولاً", ""));
    $("subcategory").disabled = true;
  }
}

// ========================================
// إضافة منتج
// ========================================

$("add")?.addEventListener("click", async () => {
  await loadCategories();
  resetForm();
  renderCategoryOptions();
  $("form")?.classList.remove("hide");
});

// ========================================
// إلغاء إضافة المنتج
// ========================================

$("cancel")?.addEventListener("click", () => {
  $("form")?.classList.add("hide");
});

// ========================================
// اختيار صورة المنتج
// ========================================

$("imageFile")?.addEventListener("change", () => {
  const file = $("imageFile").files?.[0];

  if (!file) return;

  if (!file.type.startsWith("image/")) {
    setMessage(
      "formMsg",
      "اختر ملف صورة صالحاً.",
      true
    );

    $("imageFile").value = "";
    return;
  }

  if (file.size > 5 * 1024 * 1024) {
    setMessage(
      "formMsg",
      "حجم الصورة أكبر من 5 ميغابايت. اختر صورة أصغر.",
      true
    );

    $("imageFile").value = "";
    return;
  }

  $("preview").src = URL.createObjectURL(file);
  $("preview").classList.remove("hide");

  $("uploadMsg").textContent =
    `تم اختيار ${file.name}؛ سترفع عند حفظ المنتج.`;
});

// ========================================
// رفع صورة المنتج إلى Supabase
// ========================================

// ========================================
// تحويل صورة المنتج تلقائياً إلى WebP قبل الرفع
// ========================================

async function optimizeProductImageForUpload(file) {
  if (!file || !file.type.startsWith("image/")) {
    throw new Error("ملف الصورة غير صالح.");
  }

  // لا نحوّل GIF المتحرك إلى صورة ثابتة؛ نحافظ على الملف كما هو.
  if (file.type === "image/gif") {
    return { file, converted: false, reason: "GIF" };
  }

  let bitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch {
    throw new Error("تعذر قراءة الصورة. جرّب صورة JPG أو PNG أو WebP.");
  }

  try {
    const maxDimension = 1200;
    const scale = Math.min(1, maxDimension / Math.max(bitmap.width, bitmap.height));
    const width = Math.max(1, Math.round(bitmap.width * scale));
    const height = Math.max(1, Math.round(bitmap.height * scale));

    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext("2d", { alpha: false });
    if (!context) throw new Error("المتصفح لا يدعم معالجة الصور.");

    context.fillStyle = "#ffffff";
    context.fillRect(0, 0, width, height);
    context.drawImage(bitmap, 0, 0, width, height);

    const blob = await new Promise((resolve, reject) => {
      canvas.toBlob(
        result => result ? resolve(result) : reject(new Error("فشل إنشاء صورة WebP.")),
        "image/webp",
        0.82
      );
    });

    if (blob.type !== "image/webp" || blob.size < 16) {
      throw new Error("هذا المتصفح لا يدعم تحويل WebP بصورة صحيحة. لم يتم رفع الصورة.");
    }

    const safeBaseName = (file.name.replace(/\.[^.]+$/, "") || "product")
      .replace(/[^a-zA-Z0-9_-]/g, "_");
    const optimizedFile = new File(
      [blob],
      safeBaseName + ".webp",
      { type: "image/webp", lastModified: Date.now() }
    );

    return {
      file: optimizedFile,
      converted: true,
      originalBytes: file.size,
      optimizedBytes: optimizedFile.size,
      width,
      height,
      savedPercent: Math.max(0, Math.round((1 - optimizedFile.size / file.size) * 100))
    };
  } finally {
    bitmap.close?.();
  }
}

// ========================================
// رفع صورة المنتج المحسّنة إلى Supabase
// ========================================

// إتاحة محوّل WebP لوحدة إدارة العروض (ES modules).
window.optimizeProductImageForUpload = optimizeProductImageForUpload;

async function uploadProductImage(file) {
  const {
    data: sessionData,
    error: sessionError
  } = await supabase.auth.getSession();

  if (sessionError) {
    throw new Error(`تعذر قراءة جلسة الدخول: ${sessionError.message}`);
  }

  const accessToken = sessionData.session?.access_token;
  if (!accessToken) throw new Error("انتهت جلسة المدير. سجّل الدخول مجدداً.");

  const path = `${Date.now()}-${crypto.randomUUID()}.webp`;
  const endpoint = `${SUPABASE_URL}/storage/v1/object/products/${path}`;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 45000);
  let response;

  try {
    response = await fetch(endpoint, {
      method: "POST",
      headers: {
        "apikey": SUPABASE_PUBLISHABLE_KEY,
        "Authorization": `Bearer ${accessToken}`,
        "Content-Type": "image/webp",
        "x-upsert": "false",
        "cache-control": "31536000"
      },
      body: file,
      signal: controller.signal
    });
  } catch (error) {
    if (error.name === "AbortError") throw new Error("انتهت مهلة رفع الصورة بعد 45 ثانية.");
    throw new Error(`تعذر الاتصال بخدمة رفع الصور: ${error.message || error}`);
  } finally {
    clearTimeout(timeout);
  }

  if (!response.ok) {
    let detail = "";
    try {
      const body = await response.json();
      detail = body.message || body.error || JSON.stringify(body);
    } catch {
      detail = await response.text().catch(() => "");
    }
    throw new Error(`فشل رفع الصورة (${response.status}): ${detail || response.statusText}`);
  }

  const { data } = supabase.storage.from("products").getPublicUrl(path);
  if (!data?.publicUrl) throw new Error("تم رفع الصورة لكن تعذر استخراج رابطها.");
  return data.publicUrl;
}

// ========================================
// حفظ المنتج أو تعديله
// ========================================

$("form")?.addEventListener("submit", async (event) => {
  event.preventDefault();

  if (!currentUser) {
    return setMessage(
      "formMsg",
      "انتهت جلسة الدخول. سجّل الدخول مجدداً.",
      true
    );
  }

  const saveButton =
    $("form").querySelector('button[type="submit"]');

  if (saveButton) saveButton.disabled = true;

  try {
    let imageUrl =
      currentImageUrl || $("imageUrl").value.trim();

    const file = $("imageFile").files?.[0];

    if (file) {
      $("uploadMsg").textContent = "جارٍ ضغط الصورة وتحويلها إلى WebP على هاتفك...";
      const optimized = await optimizeProductImageForUpload(file);

      if (optimized.converted) {
        $("uploadMsg").textContent =
          `تم تحسين الصورة: ${(optimized.originalBytes / 1024).toFixed(0)} KB ← ${(optimized.optimizedBytes / 1024).toFixed(0)} KB (توفير ${optimized.savedPercent}%). جارٍ الرفع...`;
      } else {
        $("uploadMsg").textContent = "هذه صورة GIF؛ سنرفعها دون تحويل حتى لا نفقد الحركة...";
      }

      imageUrl = await uploadProductImage(optimized.file);
      $("imageUrl").value = imageUrl;
      $("uploadMsg").textContent += " اكتمل رفع الصورة.";
    }

    const colors = $("colors").value
      .split(/[,،\n]/)
      .map(color => color.trim())
      .filter(Boolean);

    const rewardEnabled = $("rewardEnabled")?.checked === true;
    const rewardPointsInput = $("rewardPoints")?.value ?? "0";
    const rewardPoints = rewardEnabled ? Number(rewardPointsInput) : 0;

    if (!Number.isInteger(rewardPoints) || rewardPoints < 0) {
      throw new Error("أدخل عدداً صحيحاً من نقاط المكافآت لا يقل عن صفر.");
    }

    const record = {
      name: $("name").value.trim(),
      category: $("category").value,
      subcategory_id: $("subcategory").value || null,
      price: Number($("price").value),
      stock: Number($("stock").value),
      availability_type: $("availabilityType")?.value === "preorder" ? "preorder" : "in_stock",
      preorder_lead_time: $("availabilityType")?.value === "preorder" ? ($("preorderLeadTime")?.value.trim() || null) : null,
      reservation_deposit_amount: $("availabilityType")?.value === "preorder" ? Number($("reservationDepositAmount")?.value || 0) : 0,
      reward_points: rewardPoints,
      description: $("description").value.trim(),
      colors: colors,
      image_url: imageUrl || null,
      is_active: $("active").checked,
      updated_at: new Date().toISOString()
    };

    if (
      !record.name ||
      !Number.isFinite(record.price) ||
      !Number.isFinite(record.stock) ||
      record.price < 0 ||
      record.stock < 0 ||
      !Number.isFinite(record.reservation_deposit_amount) ||
      record.reservation_deposit_amount < 0 ||
      record.reservation_deposit_amount > record.price
    ) {
      throw new Error(
        "تحقق من اسم المنتج والسعر والكمية."
      );
    }

    let result;

    if ($("pid").value) {
      result = await supabase
        .from("products")
        .update(record)
        .eq("id", $("pid").value);
    } else {
      result = await supabase
        .from("products")
        .insert(record);
    }

    if (result.error) {
      throw new Error(
        `تعذر حفظ المنتج: ${result.error.message}`
      );
    }

    setMessage(
      "formMsg",
      "تم حفظ المنتج بنجاح."
    );

    $("form").classList.add("hide");

    resetForm();

    await loadProducts();

  } catch (error) {
    setMessage(
      "formMsg",
      error.message || "حدث خطأ أثناء الحفظ.",
      true
    );
  } finally {
    if (saveButton) saveButton.disabled = false;
  }
});

// ========================================
// إنشاء الأزرار
// ========================================

function makeButton(label, action) {
  const button = document.createElement("button");

  button.type = "button";
  button.textContent = label;

  button.addEventListener("click", action);

  return button;
}

// ========================================
// إدارة أقسام المتجر
// ========================================

let cachedCategories = [];
let editingCategoryId = null;
let currentCategoryImageUrl = "";
let categoryImagePreviewObjectUrl = "";

function getCategoryById(id) {
  return cachedCategories.find(category => String(category.id) === String(id));
}

function getDescendantCategoryIds(categoryId) {
  const found = new Set([String(categoryId)]);
  let changed = true;
  while (changed) {
    changed = false;
    cachedCategories.forEach(category => {
      if (category.parent_id != null && found.has(String(category.parent_id)) && !found.has(String(category.id))) {
        found.add(String(category.id));
        changed = true;
      }
    });
  }
  return found;
}

function renderCategoryOptions(selectedValue = $("category")?.value || "", selectedSubcategoryId = $("subcategory")?.value || "") {
  const select = $("category");
  if (!select) return;
  select.replaceChildren();

  const placeholder = document.createElement("option");
  placeholder.value = "";
  placeholder.textContent = cachedCategories.some(item => item.is_active && !item.parent_id)
    ? "اختر القسم الرئيسي"
    : "لا توجد أقسام رئيسية نشطة؛ أضف قسماً أولاً";
  select.append(placeholder);

  cachedCategories
    .filter(category => !category.parent_id && category.is_active)
    .forEach(category => {
      const option = document.createElement("option");
      option.value = category.name;
      option.dataset.categoryId = category.id;
      option.textContent = category.name;
      select.append(option);
    });

  if (selectedValue && !Array.from(select.options).some(option => option.value === selectedValue)) {
    const legacyOption = document.createElement("option");
    legacyOption.value = selectedValue;
    legacyOption.textContent = `${selectedValue} (قديم/متوقف)`;
    select.append(legacyOption);
  }
  if (selectedValue) select.value = selectedValue;

  renderProductSubcategoryOptions(selectedSubcategoryId);
}

function renderProductSubcategoryOptions(selectedSubcategoryId = $("subcategory")?.value || "") {
  const select = $("subcategory");
  const parentSelect = $("category");
  if (!select || !parentSelect) return;

    const parent = cachedCategories.find(category =>
      !category.parent_id && category.name === parentSelect.value
  );

  select.replaceChildren();
    const placeholder = document.createElement("option");
  placeholder.value = "";
  placeholder.textContent = parent ? "بدون قسم فرعي" : "اختر القسم الرئيسي أولاً";
  select.append(placeholder);

  if (!parent) {
    select.disabled = true;
    return;
  }

  const children = cachedCategories
    .filter(category => String(category.parent_id) === String(parent.id) && category.is_active)
    .sort((a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0) || a.name.localeCompare(b.name, "ar"));

  children.forEach(category => {
    const option = document.createElement("option");
    option.value = category.id;
    option.textContent = category.name;
    select.append(option);
  });

  const selected = getCategoryById(selectedSubcategoryId);
  if (selected && String(selected.parent_id) === String(parent.id) &&
      !Array.from(select.options).some(option => option.value === String(selected.id))) {
    const legacyOption = document.createElement("option");
    legacyOption.value = selected.id;
    legacyOption.textContent = `${selected.name} (متوقف)`;
    select.append(legacyOption);
  }

  select.disabled = children.length === 0 && !selectedSubcategoryId;
  if (selectedSubcategoryId) select.value = String(selectedSubcategoryId);
}

function renderCategoryParentOptions(selectedParentId = "") {
  const select = $("categoryParent");
  if (!select) return;
  select.replaceChildren();

  const rootOption = document.createElement("option");
  rootOption.value = "";
  rootOption.textContent = "قسم رئيسي (بدون قسم أب)";
  select.append(rootOption);

  const excluded = editingCategoryId !== null
    ? getDescendantCategoryIds(editingCategoryId)
    : new Set();

  cachedCategories
    .filter(category => !excluded.has(String(category.id)) && !category.parent_id)
    .sort((a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0) || a.name.localeCompare(b.name, "ar"))
    .forEach(category => {
      const option = document.createElement("option");
      option.value = category.id;
      option.textContent = category.name;
      select.append(option);
    });

  if (selectedParentId) select.value = String(selectedParentId);
}

function setCategoryImagePreview(url = "") {
  const preview = $("categoryImagePreview");
  if (!preview) return;
  if (url) {
    preview.src = url;
    preview.classList.remove("hide");
  } else {
    preview.removeAttribute("src");
    preview.classList.add("hide");
  }
}

function resetCategoryImageSelection() {
  currentCategoryImageUrl = "";
  if ($("categoryImageFile")) $("categoryImageFile").value = "";
  if (categoryImagePreviewObjectUrl) {
    URL.revokeObjectURL(categoryImagePreviewObjectUrl);
    categoryImagePreviewObjectUrl = "";
  }
  setCategoryImagePreview("");
  $("clearCategoryImage")?.classList.add("hide");
  setMessage("categoryImageMsg", "اختر صورة للقسم الرئيسي أو الفرعي.");
}

function resetCategoryForm() {
  editingCategoryId = null;
  $("categoryForm")?.reset();
  resetCategoryImageSelection();
  if ($("categoryOrder")) $("categoryOrder").value = "0";
  if ($("categoryActive")) $("categoryActive").checked = true;
  renderCategoryParentOptions();
  if ($("saveCategory")) $("saveCategory").textContent = "إضافة القسم";
  $("cancelCategoryEdit")?.classList.add("hide");
  setMessage("categoryMsg", "");
}

// اختيار ومعاينة صورة القسم قبل رفعها
$("categoryImageFile")?.addEventListener("change", () => {
  const file = $("categoryImageFile").files?.[0];
  if (!file) return;

  if (!file.type.startsWith("image/")) {
    $("categoryImageFile").value = "";
    return setMessage("categoryImageMsg", "اختر ملف صورة صالحاً.", true);
  }
  if (file.size > 5 * 1024 * 1024) {
    $("categoryImageFile").value = "";
    return setMessage("categoryImageMsg", "حجم الصورة أكبر من 5 ميغابايت. اختر صورة أصغر.", true);
  }

  if (categoryImagePreviewObjectUrl) URL.revokeObjectURL(categoryImagePreviewObjectUrl);
  categoryImagePreviewObjectUrl = URL.createObjectURL(file);
  setCategoryImagePreview(categoryImagePreviewObjectUrl);
  $("clearCategoryImage")?.classList.remove("hide");
  setMessage("categoryImageMsg", `تم اختيار ${file.name}؛ سترفع عند حفظ القسم.`);
});

$("clearCategoryImage")?.addEventListener("click", () => {
  resetCategoryImageSelection();
  setMessage("categoryImageMsg", "ستُحفظ بيانات القسم بدون صورة عند الضغط على حفظ.");
});

// رفع صورة القسم داخل مجلد categories في bucket المنتجات الحالي
async function uploadCategoryImage(file) {
  const extFromType = {
    "image/jpeg": "jpg",
    "image/png": "png",
    "image/webp": "webp",
    "image/gif": "gif"
  }[file.type];
  const extFromName = (file.name.split(".").pop() || "jpg")
    .toLowerCase().replace(/[^a-z0-9]/g, "");
  const ext = extFromType || extFromName || "jpg";
  const path = `categories/${Date.now()}-${crypto.randomUUID()}.${ext}`;

  const { error } = await supabase.storage
    .from("products")
    .upload(path, file, {
      contentType: file.type || "image/jpeg",
      cacheControl: "3600",
      upsert: false
    });
  if (error) throw new Error(`تعذر رفع صورة القسم: ${error.message}`);

  const { data } = supabase.storage.from("products").getPublicUrl(path);
  if (!data?.publicUrl) throw new Error("تم رفع الصورة لكن تعذر استخراج رابطها.");
  return data.publicUrl;
}

function renderCategoryList() {
  const container = $("categoryList");
  if (!container) return;
  container.replaceChildren();

  if (!cachedCategories.length) {
    container.textContent = "لا توجد أقسام حالياً. أضف أول قسم من النموذج أعلاه.";
    return;
  }

  const search = $("categorySearch")?.value.trim().toLocaleLowerCase() || "";
  const status = $("categoryStatusFilter")?.value || "all";
  const matches = category => {
    const text = [category.name, getCategoryById(category.parent_id)?.name || ""].join(" ").toLocaleLowerCase();
    return (!search || text.includes(search)) &&
      (status === "all" || (status === "active" ? category.is_active : !category.is_active));
  };
  const visible = cachedCategories.filter(matches);
  const countLabel = $("categoryFilterStatus");
  if (countLabel) countLabel.textContent = `عدد النتائج: ${visible.length} من أصل ${cachedCategories.length}`;

  const roots = visible
    .filter(category => !category.parent_id)
    .sort((a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0) || a.name.localeCompare(b.name, "ar"));

  roots.forEach(parent => {
    const parentRow = document.createElement("div");
    parentRow.className = "item category-parent-item";

    const parentInfo = document.createElement("div");
    parentInfo.className = "info";
    parentInfo.textContent = `📁 ${parent.name} — قسم رئيسي — الترتيب: ${parent.sort_order ?? 0} — ${parent.is_active ? "نشط" : "متوقف"}`;
    if (parent.image_url) {
      const image = document.createElement("img");
      image.src = parent.image_url;
      image.alt = `صورة ${parent.name}`;
      image.loading = "lazy";
      image.style.cssText = "width:64px;height:64px;object-fit:cover;border-radius:8px;margin-inline-start:8px;";
      image.onerror = () => image.remove();
      parentRow.append(image);
    }

    const parentEdit = makeButton("تعديل", () => beginCategoryEdit(parent));
    const parentToggle = makeButton(parent.is_active ? "إيقاف" : "تفعيل", async () => {
      parentToggle.disabled = true;
      const { error } = await supabase.from("categories")
        .update({ is_active: !parent.is_active }).eq("id", parent.id);
      if (error) {
        alert(`تعذر تغيير حالة القسم: ${error.message}`);
        parentToggle.disabled = false;
        return;
      }
      await loadCategories();
    });
    const parentDelete = makeButton("حذف", () => deleteCategory(parent));
    parentRow.append(parentInfo, parentEdit, parentToggle, parentDelete);
    container.append(parentRow);

    const children = visible
      .filter(category => String(category.parent_id) === String(parent.id))
      .sort((a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0) || a.name.localeCompare(b.name, "ar"));

    children.forEach(child => {
      const childRow = document.createElement("div");
      childRow.className = "item category-child-item";

      const childInfo = document.createElement("div");
      childInfo.className = "info";
      childInfo.textContent = `↳ ${child.name} — فرعي من ${parent.name} — الترتيب: ${child.sort_order ?? 0} — ${child.is_active ? "نشط" : "متوقف"}`;
      if (child.image_url) {
        const image = document.createElement("img");
        image.src = child.image_url;
        image.alt = `صورة ${child.name}`;
        image.loading = "lazy";
        image.style.cssText = "width:56px;height:56px;object-fit:cover;border-radius:8px;margin-inline-start:8px;";
        image.onerror = () => image.remove();
        childRow.append(image);
      }

      const childEdit = makeButton("تعديل", () => beginCategoryEdit(child));
      const childToggle = makeButton(child.is_active ? "إيقاف" : "تفعيل", async () => {
        childToggle.disabled = true;
        const { error } = await supabase.from("categories")
          .update({ is_active: !child.is_active }).eq("id", child.id);
        if (error) {
          alert(`تعذر تغيير حالة القسم الفرعي: ${error.message}`);
          childToggle.disabled = false;
          return;
        }
        await loadCategories();
      });
      const childDelete = makeButton("حذف", () => deleteCategory(child));
      childRow.append(childInfo, childEdit, childToggle, childDelete);
      container.append(childRow);
    });
  });

  // Keep any orphaned/legacy categories visible so they can be repaired.
  visible.filter(category => category.parent_id && !getCategoryById(category.parent_id)).forEach(category => {
    const row = document.createElement("div");
    row.className = "item";
    const info = document.createElement("div");
    info.className = "info";
    info.textContent = `⚠ ${category.name} — القسم الرئيسي غير موجود`;
    row.append(info, makeButton("تعديل", () => beginCategoryEdit(category)));
    container.append(row);
  });
}

function beginCategoryEdit(category) {
  editingCategoryId = category.id;
  $("categoryName").value = category.name;
  $("categoryOrder").value = category.sort_order ?? 0;
  $("categoryActive").checked = category.is_active !== false;
  currentCategoryImageUrl = category.image_url || "";
  if ($("categoryImageFile")) $("categoryImageFile").value = "";
  setCategoryImagePreview(currentCategoryImageUrl);
  if ($("clearCategoryImage")) $("clearCategoryImage").classList.toggle("hide", !currentCategoryImageUrl);
  setMessage("categoryImageMsg", currentCategoryImageUrl ? "الصورة الحالية محفوظة. اختر صورة جديدة لاستبدالها أو أزلها." : "لا توجد صورة حالية لهذا القسم.");
  renderCategoryParentOptions(category.parent_id || "");
  $("saveCategory").textContent = "حفظ التعديلات";
  $("cancelCategoryEdit").classList.remove("hide");
  setMessage("categoryMsg", "عدّل البيانات ثم اضغط حفظ التعديلات.");
  window.scrollTo({ top: 0, behavior: "smooth" });
}

async function deleteCategory(category) {
  const children = cachedCategories.filter(item => String(item.parent_id) === String(category.id));
  if (children.length) {
    alert(`لا يمكن حذف "${category.name}" لأنه يحتوي على ${children.length} قسم فرعي. احذف الأقسام الفرعية أو انقلها أولاً.`);
    return;
  }

  const { count, error: countError } = await supabase.from("products")
    .select("id", { count: "exact", head: true })
    .eq("category", category.parent_id ? (getCategoryById(category.parent_id)?.name || "") : category.name);

  if (countError) {
    alert(`تعذر التحقق من المنتجات المرتبطة: ${countError.message}`);
    return;
  }

  const { count: subCount, error: subError } = await supabase.from("products")
    .select("id", { count: "exact", head: true })
    .eq("subcategory_id", category.id);

  if (subError) {
    alert(`تعذر التحقق من المنتجات المرتبطة بالقسم الفرعي: ${subError.message}`);
    return;
  }

  if ((subCount || 0) > 0 || (!category.parent_id && (count || 0) > 0)) {
    alert(`لا يمكن حذف "${category.name}" لأنه مرتبط بمنتجات. انقل المنتجات إلى قسم آخر أولاً، أو أوقف القسم بدلاً من حذفه.`);
    return;
  }
  if (!confirm(`هل تريد حذف قسم "${category.name}" نهائياً؟`)) return;

  const { error } = await supabase.from("categories").delete().eq("id", category.id);
  if (error) {
    alert(`تعذر حذف القسم: ${error.message}`);
    return;
  }
  if (editingCategoryId === category.id) resetCategoryForm();
  await loadCategories();
}

$("categorySearch")?.addEventListener("input", renderCategoryList);
$("categoryStatusFilter")?.addEventListener("change", renderCategoryList);

async function loadCategories() {
  const container = $("categoryList");
  if (container) container.textContent = "جارٍ تحميل الأقسام...";
  const { data, error } = await supabase.from("categories")
    .select("id,name,sort_order,is_active,parent_id,image_url")
    .order("sort_order", { ascending: true })
    .order("name", { ascending: true });

  if (error) {
    if (container) container.textContent = `تعذر تحميل الأقسام: ${error.message}`;
    setMessage("categoryMsg", error.message, true);
    console.error("ASTRO categories load error:", error);
    return false;
  }

  cachedCategories = data || [];
  renderCategoryList();
  renderCategoryOptions();
  renderCategoryParentOptions();
  return true;
}

$("categoryForm")?.addEventListener("submit", async event => {
  event.preventDefault();
  if (!currentUser) return setMessage("categoryMsg", "انتهت جلسة المدير. سجّل الدخول مجدداً.", true);

  const name = $("categoryName").value.trim();
  const sort_order = Number($("categoryOrder").value);
  const is_active = $("categoryActive").checked;
  const parent_id = $("categoryParent").value || null;

  if (!name) return setMessage("categoryMsg", "اكتب اسم القسم.", true);
  if (!Number.isInteger(sort_order)) return setMessage("categoryMsg", "ترتيب الظهور يجب أن يكون رقماً صحيحاً.", true);
  if (parent_id && !getCategoryById(parent_id)) return setMessage("categoryMsg", "القسم الرئيسي المختار غير موجود.", true);
  if (editingCategoryId !== null && parent_id && getDescendantCategoryIds(editingCategoryId).has(String(parent_id))) {
    return setMessage("categoryMsg", "لا يمكن نقل القسم إلى نفسه أو إلى أحد أقسامه الفرعية.", true);
  }

  const duplicate = cachedCategories.find(category =>
    category.name.trim().toLocaleLowerCase() === name.toLocaleLowerCase() &&
    String(category.parent_id || "") === String(parent_id || "") &&
    String(category.id) !== String(editingCategoryId)
  );
  if (duplicate) return setMessage("categoryMsg", "يوجد قسم بهذا الاسم تحت نفس القسم الرئيسي بالفعل.", true);

  const saveButton = $("saveCategory");
  saveButton.disabled = true;

  try {
    let image_url = currentCategoryImageUrl || null;
    const imageFile = $("categoryImageFile")?.files?.[0];
    if (imageFile) {
      setMessage("categoryImageMsg", "جارٍ رفع صورة القسم إلى Supabase...");
      image_url = await uploadCategoryImage(imageFile);
    } else if (editingCategoryId !== null && !currentCategoryImageUrl) {
      image_url = null;
    }

    setMessage("categoryMsg", "جارٍ حفظ القسم...");

    if (editingCategoryId !== null) {
      const oldCategory = cachedCategories.find(category => String(category.id) === String(editingCategoryId));
      if (!oldCategory) throw new Error("لم يتم العثور على القسم المطلوب تعديله.");

      const { error: categoryError } = await supabase.from("categories")
        .update({ name, sort_order, is_active, parent_id, image_url }).eq("id", editingCategoryId);
      if (categoryError) throw categoryError;

      // Keep the legacy products.category field synchronized when a root category is renamed.
      if (!oldCategory.parent_id && !parent_id && oldCategory.name !== name) {
        const { error: productsError } = await supabase.from("products")
          .update({ category: name }).eq("category", oldCategory.name);
        if (productsError) {
          const { error: rollbackError } = await supabase.from("categories")
            .update({ name: oldCategory.name, parent_id: oldCategory.parent_id }).eq("id", editingCategoryId);
          if (rollbackError) console.error("ASTRO category rename rollback failed:", rollbackError);
          throw new Error(`تعذر تحديث اسم القسم في المنتجات: ${productsError.message}`);
        }
      }
      setMessage("categoryMsg", "تم تعديل القسم بنجاح.");
    setMessage("categoryImageMsg", "تم حفظ صورة القسم بنجاح.");
    } else {
      const { error } = await supabase.from("categories")
        .insert({ name, sort_order, is_active, parent_id, image_url });
      if (error) throw error;
      setMessage("categoryMsg", "تمت إضافة القسم بنجاح.");
      setMessage("categoryImageMsg", "تم حفظ صورة القسم بنجاح.");
    }

    resetCategoryForm();
    await loadCategories();
    await loadProducts();
  } catch (error) {
    setMessage("categoryMsg", error.message || "حدث خطأ أثناء حفظ القسم.", true);
  } finally {
    saveButton.disabled = false;
  }
});

$("cancelCategoryEdit")?.addEventListener("click", resetCategoryForm);

$("category")?.addEventListener("change", () => {
  renderProductSubcategoryOptions("");
});


// ========================================
// تحميل المنتجات
// ========================================

async function loadProductsInternal() {
  const container = $("productList");

  if (!container) return;

  container.textContent = "جارٍ تحميل المنتجات...";

  const search = $("productSearch")?.value.trim() || "";
  const status = $("productStatusFilter")?.value || "all";
  const categoryName = $("productCategoryFilter")?.value || "";
  const subcategoryId = $("productSubcategoryFilter")?.value || "";
  const bindFilters = () => {
    const searchInput = $("productSearch");
    const statusSelect = $("productStatusFilter");
    const refreshButton = $("refreshProducts");
    const categoryFilter = $("productCategoryFilter");
    const subcategoryFilter = $("productSubcategoryFilter");
    if (categoryFilter && !categoryFilter.dataset.initialized) {
      const selectedRoot = categoryFilter.value;
      categoryFilter.replaceChildren(new Option("كل الأقسام", ""));
      cachedCategories.filter(c => !c.parent_id).forEach(c => categoryFilter.add(new Option(c.name, c.name)));
      categoryFilter.value = selectedRoot;
      categoryFilter.dataset.initialized = "1";
    }
    const refreshSubcategories = () => {
      if (!subcategoryFilter) return;
      const selected = subcategoryFilter.value;
      subcategoryFilter.replaceChildren(new Option("كل الأقسام الفرعية", ""));
      const root = cachedCategories.find(c => !c.parent_id && c.name === categoryFilter?.value);
      const children = root ? cachedCategories.filter(c => String(c.parent_id) === String(root.id)) : [];
      children.forEach(c => subcategoryFilter.add(new Option(c.name, String(c.id))));
      subcategoryFilter.disabled = !root || !children.length;
      if (children.some(c => String(c.id) === selected)) subcategoryFilter.value = selected;
    };
    refreshSubcategories();
    if (categoryFilter && !categoryFilter.dataset.bound) {
      categoryFilter.dataset.bound = "1";
      categoryFilter.addEventListener("change", () => {
        if (subcategoryFilter) subcategoryFilter.value = "";
        refreshSubcategories();
        loadProducts();
      });
    }
    if (subcategoryFilter && !subcategoryFilter.dataset.bound) {
      subcategoryFilter.dataset.bound = "1";
      subcategoryFilter.addEventListener("change", loadProducts);
    }
    if (searchInput && !searchInput.dataset.bound) {
      searchInput.dataset.bound = "1";
      searchInput.addEventListener("keydown", event => {
        if (event.key === "Enter") { event.preventDefault(); loadProducts(); }
      });
    }
    if (statusSelect && !statusSelect.dataset.bound) {
      statusSelect.dataset.bound = "1";
      statusSelect.addEventListener("change", loadProducts);
    }
    if (refreshButton && !refreshButton.dataset.bound) {
      refreshButton.dataset.bound = "1";
      refreshButton.addEventListener("click", loadProducts);
    }
  };
  bindFilters();

  let productsQuery = supabase
    .from("products")
    .select("*")
    .order("created_at", { ascending: false });
  if (search) productsQuery = productsQuery.ilike("name", `%${search.replace(/[,%()]/g, " ")}%`);
  if (status === "active") productsQuery = productsQuery.eq("is_active", true);
  if (status === "inactive") productsQuery = productsQuery.eq("is_active", false);
  if (categoryName) productsQuery = productsQuery.eq("category", categoryName);
  if (subcategoryId) productsQuery = productsQuery.eq("subcategory_id", subcategoryId);
  const { data, error } = await productsQuery;

  if (error) {
    container.textContent =
      `تعذر تحميل المنتجات: ${error.message}`;
    return;
  }

  container.replaceChildren();

  if (!data?.length) {
    container.textContent = search || status !== "all" ? "لا توجد نتائج مطابقة لخيارات البحث." : "لا توجد منتجات بعد.";
    if ($("productFilterMsg")) $("productFilterMsg").textContent = "عدد النتائج: 0";
    return;
  }
  if ($("productFilterMsg")) $("productFilterMsg").textContent = `عدد النتائج: ${data.length} منتج`;

  data.forEach(product => {
    const item = document.createElement("div");
    item.className = "item";

    const img = document.createElement("img");

    img.src = product.image_url || "";
    img.alt = product.name || "";

    const info = document.createElement("div");
    info.className = "info";

    const colorsText = Array.isArray(product.colors)
      ? product.colors.join("، ")
      : "";

    const subcategoryName = getCategoryById(product.subcategory_id)?.name;
    const availabilityLabel = product.availability_type === "preorder" ? "حجز عند الطلب" : "شراء مباشر";
    const leadTimeLabel = product.availability_type === "preorder" && product.preorder_lead_time
      ? ` — مدة التوفير: ${product.preorder_lead_time}`
      : "";
    info.textContent =
      `${product.name} — ${product.category || "بدون قسم"}${subcategoryName ? ` / ${subcategoryName}` : ""} — ${product.price} د.ل — ${availabilityLabel}${leadTimeLabel}${Number(product.reservation_deposit_amount ?? 0)>0 ? " — عربون القطعة: "+Number(product.reservation_deposit_amount).toFixed(2)+" د.ل" : ""} — المخزون: ${product.stock} — نقاط المكافآت: ${Number(product.reward_points ?? 0)} لكل قطعة — الألوان: ${colorsText || "غير محددة"} — ${product.is_active ? "ظاهر" : "مخفي"}`;

    const edit = makeButton("تعديل", () => {
      resetForm();

      $("pid").value = product.id;
      $("name").value = product.name || "";
      renderCategoryOptions(product.category || "", product.subcategory_id || "");
      $("category").value = product.category || "";
      renderProductSubcategoryOptions(product.subcategory_id || "");
      $("price").value = product.price ?? 0;
      $("stock").value = product.stock ?? 0;
      if ($("availabilityType")) $("availabilityType").value = product.availability_type === "preorder" ? "preorder" : "in_stock";
      if ($("preorderLeadTime")) $("preorderLeadTime").value = product.preorder_lead_time || "";
      if ($("reservationDepositAmount")) $("reservationDepositAmount").value = String(product.reservation_deposit_amount ?? 0);
      if ($("rewardPoints")) $("rewardPoints").value = String(product.reward_points ?? 0);
      if ($("rewardEnabled")) $("rewardEnabled").checked = Number(product.reward_points ?? 0) > 0;
      $("description").value = product.description || "";

      $("colors").value = Array.isArray(product.colors)
        ? product.colors.join("، ")
        : "";

      currentImageUrl = product.image_url || "";
      $("imageUrl").value = currentImageUrl;

      $("active").checked = product.is_active !== false;

      if (currentImageUrl) {
        $("preview").src = currentImageUrl;
        $("preview").classList.remove("hide");
      }

      $("form").classList.remove("hide");

      window.scrollTo({
        top: 0,
        behavior: "smooth"
      });
    });

    const visibility = makeButton(product.is_active ? "إيقاف العرض" : "إظهار المنتج", async () => {
      visibility.disabled = true;
      try {
        const { error } = await supabase.from("products")
          .update({ is_active: !product.is_active, updated_at: new Date().toISOString() })
          .eq("id", product.id);
        if (error) throw error;
        await loadProducts();
      } catch (error) {
        alert(`تعذر تغيير حالة عرض المنتج: ${error.message || error}`);
        visibility.disabled = false;
      }
    });

    const del = makeButton("حذف", async () => {
      if (!confirm("هل تريد حذف هذا المنتج؟")) return;

      const { error: deleteError } = await supabase
        .from("products")
        .delete()
        .eq("id", product.id);

      if (deleteError) {
        alert(`تعذر الحذف: ${deleteError.message}`);
      } else {
        await loadProducts();
      }
    });

    item.append(img, info, edit, visibility, del);

    container.append(item);
  });
}


/* حارس تحميل المنتجات:
   يمنع بقاء التبويب على حالة التحميل إلى ما لا نهاية،
   ويعرض الخطأ الفعلي داخل الصفحة ليسهل تشخيصه. */
async function loadProducts() {
  const container = $("productList");
  if (!container) return;

  container.textContent = "جارٍ تحميل المنتجات...";
  const timeoutMs = 20000;
  let timeoutId;

  try {
    await Promise.race([
      loadProductsInternal(),
      new Promise((_, reject) => {
        timeoutId = setTimeout(
          () => reject(new Error("انتهت مهلة تحميل المنتجات بعد 20 ثانية. تحقق من اتصال قاعدة البيانات ثم اضغط تحديث.")),
          timeoutMs
        );
      })
    ]);
  } catch (error) {
    console.error("ASTRO loadProducts failed:", error);
    container.textContent = `تعذر تحميل المنتجات: ${error?.message || String(error)}`;
    const filterMessage = $("productFilterMsg");
    if (filterMessage) filterMessage.textContent = "فشل تحميل قائمة المنتجات. راجع الرسالة أعلاه.";
  } finally {
    if (timeoutId) clearTimeout(timeoutId);
  }
}


// ========================================
// الطلبات: قائمة مختصرة وصفحة مستقلة لتفاصيل كل طلب
// ========================================

const ORDER_STATUSES = [
  "جديد",
  "قيد التجهيز",
  "جاهز للاستلام",
  "خرج للتوصيل",
  "تم التسليم",
  "ملغي"
];

let selectedOrderId = null;
let cachedOrders = [];
let cachedOrderItems = new Map();
let cachedProductImages = new Map();

function addOrderField(parent, label, value) {
  const line = document.createElement("p");
  line.style.cssText = "margin:10px 0;line-height:1.8;overflow-wrap:anywhere;";
  const strong = document.createElement("strong");
  strong.textContent = `${label}: `;
  line.append(strong, document.createTextNode(value === null || value === undefined || value === "" ? "غير محدد" : String(value)));
  parent.append(line);
  return line;
}

function orderDisplayNumber(order) {
  return order.order_number || String(order.id).slice(0, 8);
}

function renderOrdersList() {
  const container = $("orderList");
  if (!container) return;
  container.replaceChildren();

  if (!cachedOrders.length) {
    container.textContent = "لا توجد طلبات حالياً.";
    return;
  }

  const toolbar = document.createElement("div");
  toolbar.style.cssText = "display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap;margin:8px 0 16px;";
  const count = document.createElement("strong");
  count.textContent = `عدد الطلبات: ${cachedOrders.length}`;
  const refresh = document.createElement("button");
  refresh.type = "button";
  refresh.textContent = "تحديث الطلبات";
  refresh.addEventListener("click", () => loadOrders());
  toolbar.append(count, refresh);
  container.append(toolbar);

  cachedOrders.forEach(order => {
    const card = document.createElement("button");
    card.type = "button";
    card.style.cssText = "display:block;width:100%;text-align:right;background:#fff;color:#173451;border:1px solid #d7e5f2;border-radius:14px;padding:15px;margin:10px 0;box-shadow:0 3px 12px rgba(8,44,92,.05);";
    card.addEventListener("click", () => {
      selectedOrderId = order.id;
      renderOrderDetails(order);
    });

    const top = document.createElement("div");
    top.style.cssText = "display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:8px;";
    const number = document.createElement("strong");
    number.textContent = `طلب رقم ${orderDisplayNumber(order)}`;
    number.style.cssText = "font-size:17px;color:#082c5c;";
    const status = document.createElement("span");
    status.textContent = order.status || "جديد";
    status.style.cssText = "display:inline-block;padding:4px 10px;border-radius:20px;background:#eaf4fc;color:#0755a5;font-size:13px;font-weight:bold;";
    top.append(number, status);
    card.append(top);

    const customer = document.createElement("div");
    customer.textContent = `العميل: ${order.customer_name || order.name || "غير محدد"}`;
    customer.style.cssText = "margin:5px 0;";
    const total = document.createElement("div");
    total.textContent = `الإجمالي: ${order.total ?? order.total_price ?? "—"} د.ل`;
    total.style.cssText = "font-weight:bold;margin:5px 0;";
    const date = document.createElement("small");
    date.textContent = order.created_at ? new Date(order.created_at).toLocaleString("ar-LY") : "تاريخ الطلب غير محدد";
    date.style.cssText = "display:block;color:#66809a;margin-top:5px;";
    const open = document.createElement("span");
    open.textContent = "اضغط لعرض تفاصيل الطلب ←";
    open.style.cssText = "display:block;color:#087fe5;font-weight:bold;margin-top:10px;";
    card.append(customer, total, date, open);
    container.append(card);
  });
}

function renderOrderDetails(order) {
  const container = $("orderList");
  if (!container) return;
  container.replaceChildren();

  const back = document.createElement("button");
  back.type = "button";
  back.textContent = "→ الرجوع إلى قائمة الطلبات";
  back.style.cssText = "background:#eaf4fc;color:#082c5c;margin:0 0 14px;";
  back.addEventListener("click", () => {
    selectedOrderId = null;
    renderOrdersList();
  });
  container.append(back);

  const panel = document.createElement("article");
  panel.style.cssText = "background:#fff;border:1px solid #d7e5f2;border-radius:14px;padding:16px;box-shadow:0 5px 18px rgba(8,44,92,.07);";
  const heading = document.createElement("h3");
  heading.textContent = `تفاصيل الطلب رقم ${orderDisplayNumber(order)}`;
  heading.style.cssText = "color:#082c5c;margin:0 0 16px;";
  panel.append(heading);

  const statusBadge = document.createElement("p");
  statusBadge.textContent = `الحالة الحالية: ${order.status || "جديد"}`;
  statusBadge.style.cssText = "padding:10px;background:#eaf4fc;border-radius:9px;font-weight:bold;color:#0755a5;";
  panel.append(statusBadge);

  const customerTitle = document.createElement("h4");
  customerTitle.textContent = "بيانات العميل";
  panel.append(customerTitle);
  addOrderField(panel, "العميل", order.customer_name || order.name);
  addOrderField(panel, "الهاتف", order.customer_phone || order.phone);
  addOrderField(panel, "العنوان", order.customer_address || order.address);
  addOrderField(panel, "طريقة الاستلام", order.delivery_method === "pickup" ? "استلام من المتجر" : order.delivery_method === "delivery" ? "توصيل" : order.delivery_method);

  if (order.delivery_method === "delivery") {
    addOrderField(panel, "مدينة التوصيل", order.delivery_city);
    addOrderField(panel, "رسوم التوصيل", `${Number(order.delivery_fee || 0).toFixed(2)} د.ل`);
    addOrderField(panel, "مدة الوصول عند الطلب", order.delivery_estimate);
  }

  addOrderField(panel, "طريقة الدفع", order.payment_method === "cash" ? "نقداً عند الاستلام" : order.payment_method === "transfer" ? "تحويل مصرفي" : order.payment_method);
  if (Number(order.reservation_full_total || 0) > 0) {
    addOrderField(panel, "القيمة الكاملة للأجهزة المحجوزة", `${Number(order.reservation_full_total).toFixed(2)} د.ل`);
    addOrderField(panel, "العربون المقبوض والمعتمد مسبقاً", `${Number(order.reservation_deposit_total || 0).toFixed(2)} د.ل`);
    addOrderField(panel, "المتبقي المحصل في هذا الطلب", `${(Number(order.reservation_full_total) - Number(order.reservation_deposit_total || 0)).toFixed(2)} د.ل`);
    addOrderField(panel, "أرقام الحجوزات المرتبطة", Array.isArray(order.reservation_ids) ? order.reservation_ids.map(id => "#" + id).join("، ") : "");
  }
  addOrderField(panel, "تاريخ الطلب", order.created_at ? new Date(order.created_at).toLocaleString("ar-LY") : "غير محدد");

  const productTitle = document.createElement("h4");
  productTitle.textContent = "المنتجات المطلوبة";
  productTitle.style.cssText = "margin:20px 0 10px;color:#082c5c;";
  panel.append(productTitle);

  const orderItems = cachedOrderItems.get(order.id) || [];
  if (!orderItems.length) {
    addOrderField(panel, "المنتجات", "لا توجد تفاصيل منتجات مسجلة لهذا الطلب");
  } else {
    orderItems.forEach(item => {
      const itemBox = document.createElement("div");
      itemBox.style.cssText = "border:1px solid #d7e5f2;border-radius:10px;padding:12px;margin:10px 0;background:#fbfdff;";
      const imageUrl = item.image_url || cachedProductImages.get(String(item.product_id));
      if (imageUrl) {
        const image = document.createElement("img");
        image.src = imageUrl;
        image.alt = item.product_name || "صورة المنتج";
        image.loading = "lazy";
        image.style.cssText = "display:block;width:100px;height:100px;object-fit:contain;border:1px solid #eee;border-radius:8px;margin:8px 0;background:#fff;";
        image.onerror = () => image.remove();
        itemBox.append(image);
      }
      addOrderField(itemBox, "المنتج", item.product_name);
      addOrderField(itemBox, "اللون", item.color);
      addOrderField(itemBox, "الكمية", item.quantity ?? 1);
      addOrderField(itemBox, "سعر القطعة", `${item.unit_price ?? "—"} د.ل`);
      if (item.reservation_id) {
        addOrderField(itemBox, "رقم الحجز", "#" + item.reservation_id);
        addOrderField(itemBox, "السعر الكامل", `${Number(item.reservation_full_total || 0).toFixed(2)} د.ل`);
        addOrderField(itemBox, "العربون المعتمد", `${Number(item.reservation_deposit_paid || 0).toFixed(2)} د.ل`);
        addOrderField(itemBox, "المتبقي", `${Number(item.reservation_remaining_total || 0).toFixed(2)} د.ل`);
      }
      panel.append(itemBox);
    });
  }

  const total = order.total ?? order.total_price ?? "—";
  const totalLine = addOrderField(panel, "الإجمالي", `${total} د.ل`);
  totalLine.style.cssText += "font-weight:bold;font-size:18px;color:#082c5c;";

  if (order.receipt_path) {
    const receiptButton = document.createElement("button");
    receiptButton.type = "button";
    receiptButton.textContent = "عرض إيصال التحويل المصرفي";
    receiptButton.addEventListener("click", async () => {
      receiptButton.disabled = true;
      try {
        const { data, error } = await supabase.storage.from("receipts").createSignedUrl(order.receipt_path, 300);
        if (error) throw error;
        window.open(data.signedUrl, "_blank", "noopener");
      } catch (error) {
        alert(`تعذر فتح الإيصال: ${error.message || error}`);
      } finally {
        receiptButton.disabled = false;
      }
    });
    panel.append(receiptButton);
  }

  const statusTitle = document.createElement("h4");
  statusTitle.textContent = "تحديث حالة الطلب";
  statusTitle.style.cssText = "margin:22px 0 8px;color:#082c5c;";
  panel.append(statusTitle);

  const statusSelect = document.createElement("select");
  ORDER_STATUSES.forEach(status => {
    const option = document.createElement("option");
    option.value = status;
    option.textContent = status;
    statusSelect.append(option);
  });
  const currentStatus = order.status || "جديد";
  if (!ORDER_STATUSES.includes(currentStatus)) {
    const oldOption = document.createElement("option");
    oldOption.value = currentStatus;
    oldOption.textContent = currentStatus;
    statusSelect.append(oldOption);
  }
  statusSelect.value = currentStatus;

  const saveStatus = document.createElement("button");
  saveStatus.type = "button";
  saveStatus.textContent = "حفظ الحالة";
  const statusMessage = document.createElement("p");
  statusMessage.setAttribute("role", "status");
  saveStatus.addEventListener("click", async () => {
    if (!currentUser) {
      statusMessage.textContent = "انتهت جلسة المدير. سجّل الدخول مجدداً.";
      return;
    }
    saveStatus.disabled = true;
    statusMessage.textContent = "جارٍ حفظ حالة الطلب...";
    try {
      const newStatus = statusSelect.value;
      const { error } = await supabase.from("orders").update({ status: newStatus }).eq("id", order.id);
      if (error) throw error;
      statusMessage.textContent = "تم تحديث الحالة. جارٍ إرسال إشعار للعميل...";
      const { data: notifyData, error: notifyError } = await supabase.functions.invoke("astro-fcm-send", {
        body: { action: "send_order_status", order_id: Number(order.id) }
      });
      if (notifyError || !notifyData?.success) {
        const reason = notifyError?.message || notifyData?.message || notifyData?.error || "تعذر إرسال إشعار الهاتف";
        statusMessage.textContent = "تم تحديث الحالة، لكن تعذر إرسال إشعار الهاتف: " + reason;
      } else if ((notifyData.push_sent || 0) > 0) {
        statusMessage.textContent = "تم تحديث الحالة وإرسال إشعار إلى " + notifyData.push_sent + " جهاز للعميل.";
      } else {
        statusMessage.textContent = "تم تحديث الحالة وحفظ الإشعار داخل سجل العميل، لكن لا يوجد جهاز مسجل لاستقبال إشعار الهاتف.";
      }
      await loadOrders(order.id);
    } catch (error) {
      statusMessage.textContent = `تعذر تحديث الحالة: ${error.message || error}`;
      saveStatus.disabled = false;
    }
  });
  panel.append(statusSelect, saveStatus, statusMessage);
  container.append(panel);
}

async function loadOrders(openOrderId = selectedOrderId) {
  const container = $("orderList");
  if (!container) return;
  container.textContent = "جارٍ تحميل الطلبات...";

  const { data: orders, error } = await supabase
    .from("orders")
    .select("*")
    .order("created_at", { ascending: false })
    .limit(100);

  if (error) {
    container.textContent = `تعذر تحميل الطلبات: ${error.message}`;
    return;
  }

  cachedOrders = orders || [];
  cachedOrderItems = new Map();
  cachedProductImages = new Map();

  if (!cachedOrders.length) {
    selectedOrderId = null;
    renderOrdersList();
    return;
  }

  const orderIds = cachedOrders.map(order => order.id);
  const { data: items, error: itemsError } = await supabase
    .from("order_items")
    .select("*")
    .in("order_id", orderIds);

  if (itemsError) {
    console.error("ASTRO MOBILE order_items error:", itemsError);
    const warning = document.createElement("p");
    warning.setAttribute("role", "alert");
    warning.style.cssText = "padding:10px;background:#fff3cd;color:#664d03;border-radius:8px;margin:10px 0;";
    warning.textContent = "تنبيه: تم تحميل الطلبات، لكن تفاصيل المنتجات غير متاحة حالياً.";
    container.append(warning);
  }

  (itemsError ? [] : (items || [])).forEach(item => {
    const list = cachedOrderItems.get(item.order_id) || [];
    list.push(item);
    cachedOrderItems.set(item.order_id, list);
  });

  const productIds = [...new Set((itemsError ? [] : (items || []))
    .map(item => item.product_id)
    .filter(id => id !== null && id !== undefined && String(id).trim() !== "")
    .map(id => String(id)))];

  if (productIds.length) {
    const { data: products, error: productsError } = await supabase
      .from("products")
      .select("id,image_url")
      .in("id", productIds);
    if (productsError) {
      console.warn("ASTRO MOBILE product images lookup error:", productsError);
    } else {
      (products || []).forEach(product => {
        if (product.image_url) cachedProductImages.set(String(product.id), product.image_url);
      });
    }
  }

  const target = openOrderId ? cachedOrders.find(order => String(order.id) === String(openOrderId)) : null;
  if (target) {
    selectedOrderId = target.id;
    renderOrderDetails(target);
  } else {
    selectedOrderId = null;
    renderOrdersList();
  }
}

// ========================================
// إدارة مدن التوصيل ورسومها ومدد الوصول
// ========================================

function resetDeliveryCityForm() {
  $("deliveryCityForm")?.reset();
  $("deliveryCityId").value = "";
  $("deliveryCityActive").checked = true;
  $("saveDeliveryCity").textContent = "حفظ المدينة";
  $("cancelDeliveryCity").classList.add("hide");
}

async function loadDeliveryCities() {
  const container = $("deliveryCityList");
  if (!container) return;
  container.textContent = "جارٍ تحميل المدن...";
  const { data, error } = await supabase
    .from("delivery_cities")
    .select("id,city_name,delivery_fee,estimated_delivery,is_active")
    .order("city_name", { ascending: true });
  if (error) {
    container.textContent = `تعذر تحميل المدن: ${error.message}. تأكد من تنفيذ ملف delivery_setup.sql.`;
    return;
  }
  container.replaceChildren();
  if (!data?.length) {
    container.textContent = "لا توجد مدن مضافة. استخدم النموذج لإضافة أول مدينة.";
    return;
  }
  data.forEach(city => {
    const card = document.createElement("article");
    card.className = "item";
    card.style.cssText = "display:block;background:#fff;color:#172033;border:1px solid #ddd;border-radius:12px;padding:14px;margin:12px 0;";
    const title = document.createElement("h3");
    title.textContent = city.city_name;
    card.append(title);
    addOrderField(card, "رسوم التوصيل", `${Number(city.delivery_fee).toFixed(2)} د.ل`);
    addOrderField(card, "مدة الوصول", city.estimated_delivery);
    addOrderField(card, "الحالة", city.is_active ? "متاحة للزبائن" : "متوقفة مؤقتاً");
    const edit = makeButton("تعديل", () => {
      $("deliveryCityId").value = String(city.id);
      $("deliveryCityName").value = city.city_name;
      $("deliveryCityFee").value = String(city.delivery_fee);
      $("deliveryCityEta").value = city.estimated_delivery;
      $("deliveryCityActive").checked = city.is_active;
      $("saveDeliveryCity").textContent = "حفظ التعديلات";
      $("cancelDeliveryCity").classList.remove("hide");
      $("deliveryCityForm").scrollIntoView({ behavior: "smooth", block: "start" });
    });
    const toggle = makeButton(city.is_active ? "تعطيل المدينة" : "تفعيل المدينة", async () => {
      const { error: updateError } = await supabase.from("delivery_cities")
        .update({ is_active: !city.is_active, updated_at: new Date().toISOString() })
        .eq("id", city.id);
      if (updateError) return setMessage("deliveryCityMsg", `تعذر تغيير الحالة: ${updateError.message}`, true);
      setMessage("deliveryCityMsg", "تم تحديث حالة المدينة.");
      await loadDeliveryCities();
    });
    const del = makeButton("حذف", async () => {
      if (!confirm(`هل تريد حذف مدينة ${city.city_name}؟`)) return;
      const { error: deleteError } = await supabase.from("delivery_cities").delete().eq("id", city.id);
      if (deleteError) return setMessage("deliveryCityMsg", `تعذر حذف المدينة: ${deleteError.message}`, true);
      setMessage("deliveryCityMsg", "تم حذف المدينة.");
      await loadDeliveryCities();
    });
    card.append(edit, toggle, del);
    container.append(card);
  });
}

$("deliveryCityForm")?.addEventListener("submit", async event => {
  event.preventDefault();
  if (!currentUser) return setMessage("deliveryCityMsg", "يرجى تسجيل الدخول مجدداً.", true);
  const id = $("deliveryCityId").value;
  const payload = {
    city_name: $("deliveryCityName").value.trim(),
    delivery_fee: Number($("deliveryCityFee").value),
    estimated_delivery: $("deliveryCityEta").value.trim(),
    is_active: $("deliveryCityActive").checked,
    updated_at: new Date().toISOString()
  };
  if (!payload.city_name || !payload.estimated_delivery || !Number.isFinite(payload.delivery_fee) || payload.delivery_fee < 0) {
    return setMessage("deliveryCityMsg", "تحقق من اسم المدينة والرسوم ومدة الوصول.", true);
  }
  const button = $("saveDeliveryCity");
  button.disabled = true;
  try {
    const query = id
      ? supabase.from("delivery_cities").update(payload).eq("id", id)
      : supabase.from("delivery_cities").insert(payload);
    const { error } = await query;
    if (error) throw error;
    setMessage("deliveryCityMsg", id ? "تم تعديل بيانات المدينة بنجاح." : "تمت إضافة المدينة بنجاح.");
    resetDeliveryCityForm();
    await loadDeliveryCities();
  } catch (error) {
    setMessage("deliveryCityMsg", `تعذر حفظ المدينة: ${error.message || error}`, true);
  } finally {
    button.disabled = false;
  }
});

$("cancelDeliveryCity")?.addEventListener("click", resetDeliveryCityForm);

// ========================================
// تحسين صور المنتجات إلى WebP على دفعات
// ========================================

function getProductsBucketPath(imageUrl) {
  try {
    const url = new URL(imageUrl);
    const marker = "/storage/v1/object/public/products/";
    const markerIndex = url.pathname.indexOf(marker);
    if (markerIndex < 0) return null;
    const path = decodeURIComponent(url.pathname.slice(markerIndex + marker.length));
    if (!path || path.startsWith("optimized/") || path.includes("..")) return null;
    return path;
  } catch {
    return null;
  }
}

async function optimizeAllProductImages() {
  const button = $("startImageOptimization");
  const status = $("imageOptimizationMsg");
  if (!currentUser) {
    setMessage("imageOptimizationMsg", "يرجى تسجيل الدخول بحساب المدير.", true);
    return;
  }
  if (!button || !status) return;

  const confirmed = confirm(
    "سيتم تحويل صور المنتجات إلى WebP وتحديث روابط المنتجات بعد نجاح كل صورة.\n\nستبقى الصور الأصلية محفوظة ولن يتم حذفها. هل تريد البدء؟"
  );
  if (!confirmed) return;

  button.disabled = true;
  let converted = 0;
  let failed = 0;

  try {
    const { data: products, error: productsError } = await supabase
      .from("products")
      .select("id,name,image_url")
      .order("id", { ascending: true });
    if (productsError) throw productsError;

    const pending = (products || [])
      .map(product => ({ ...product, sourcePath: getProductsBucketPath(product.image_url) }))
      .filter(product => product.sourcePath);

    if (!pending.length) {
      setMessage("imageOptimizationMsg", "لا توجد صور أصلية تحتاج إلى التحويل.");
      return;
    }

    setMessage(
      "imageOptimizationMsg",
      `تم العثور على ${pending.length} صورة تحتاج إلى التحسين. بدء المعالجة...`
    );

    for (let start = 0; start < pending.length; start += 4) {
      const batch = pending.slice(start, start + 4);
      const { data, error } = await supabase.functions.invoke(
        "optimize-product-image",
        { body: { paths: batch.map(item => item.sourcePath) } }
      );
      if (error) throw new Error(error.message || "تعذر تشغيل دالة تحسين الصور.");
      if (!data?.results || !Array.isArray(data.results)) {
        throw new Error("استجابة دالة تحسين الصور غير مكتملة.");
      }

      for (const result of data.results) {
        const product = batch.find(item => item.sourcePath === result.sourcePath);
        if (!product) continue;
        if (result.error || !result.publicUrl) {
          failed++;
          console.error("Image optimization failed:", product.id, result.error);
          continue;
        }

        const { error: updateError } = await supabase
          .from("products")
          .update({
            image_url: result.publicUrl,
            updated_at: new Date().toISOString()
          })
          .eq("id", product.id);

        if (updateError) {
          failed++;
          console.error("Product image URL update failed:", product.id, updateError);
        } else {
          converted++;
        }
      }

      const processed = Math.min(start + batch.length, pending.length);
      setMessage(
        "imageOptimizationMsg",
        `التقدم: ${processed} من ${pending.length} صورة — تم تحديث ${converted}، وتعذّر ${failed}.`
      );
    }

    await loadProducts();
    setMessage(
      "imageOptimizationMsg",
      `اكتملت المعالجة. تم تحويل وتحديث ${converted} صورة، وتعذّر ${failed}. الصور الأصلية محفوظة.`,
      failed > 0
    );
  } catch (error) {
    console.error("ASTRO image optimization:", error);
    setMessage(
      "imageOptimizationMsg",
      `توقفت العملية بعد تحديث ${converted} صورة. السبب: ${error.message || error}. يمكنك الضغط على البدء مجدداً؛ الصور المحسّنة لن يعاد تحويلها.`,
      true
    );
  } finally {
    button.disabled = false;
  }
}



let productWebPBatchRunning = false;

async function optimizeNextProductImagesBatch() {
  const button = $("startProductWebPBatch");
  if (!currentUser) {
    setMessage("imageOptimizationMsg", "يرجى تسجيل الدخول بحساب المدير.", true);
    return;
  }
  if (productWebPBatchRunning) return;
  productWebPBatchRunning = true;
  if (button) button.disabled = true;
  setMessage("imageOptimizationMsg", "جارٍ تجهيز الصور الأصلية التي تحتاج إلى التحسين...");
  const done = [];
  const skipped = [];
  const failed = [];
  try {
    const { data: products, error: listError } = await supabase
      .from("products")
      .select("id,name,image_url")
      .not("image_url", "is", null)
      .not("image_url", "like", "%/optimized/%")
      .order("id", { ascending: true })
      .limit(20);
    if (listError) throw new Error("تعذر قراءة المنتجات: " + listError.message);

    const pending = (products || [])
      .filter(product => getProductsBucketPath(product.image_url))
      .slice(0, 5);
    if (!pending.length) {
      setMessage("imageOptimizationMsg", "لا توجد صور أصلية داخل مخزن المنتجات تحتاج إلى التحسين.");
      return;
    }

    for (let i = 0; i < pending.length; i++) {
      const product = pending[i];
      setMessage("imageOptimizationMsg", `جارٍ تحسين ${i + 1} من ${pending.length}: ${product.name} (رقم ${product.id})...`);
      const { data, error } = await supabase.functions.invoke("optimize-product-image", {
        body: { productId: product.id }
      });
      if (error || !data?.success) {
        failed.push(`${product.name}: ${error?.message || data?.error || "فشل التحويل"}`);
        continue;
      }
      if (data.skipped) skipped.push(product.name);
      else done.push(data);
      await new Promise(resolve => setTimeout(resolve, 500));
    }

    const { count: remaining, error: countError } = await supabase
      .from("products")
      .select("id", { count: "exact", head: true })
      .not("image_url", "is", null)
      .not("image_url", "like", "%/optimized/%");
    const remainingText = countError ? "تعذر حساب المتبقي" : `المتبقي: ${remaining} منتج`;
    const saved = done.reduce((sum, item) => sum + (Number(item.originalBytes || 0) - Number(item.webpBytes || 0)), 0);
    const summary = `نجح تحسين ${done.length} صور، وتم تجاوز ${skipped.length} صور سبق تحسينها. ${remainingText}.`;
    if (failed.length) {
      setMessage("imageOptimizationMsg", `${summary} تعذّر: ${failed.join("؛ ")}. الصور الأصلية محفوظة.`, true);
    } else {
      setMessage("imageOptimizationMsg", `${summary} التوفير في هذه الدفعة: ${(saved / 1024).toFixed(1)} KB. الصور الأصلية محفوظة.`);
    }
  } catch (error) {
    console.error("Product WebP batch failed:", error);
    setMessage("imageOptimizationMsg", `توقفت الدفعة: ${error.message || error}. الصور الأصلية محفوظة.`, true);
  } finally {
    productWebPBatchRunning = false;
    if (button) button.disabled = false;
  }
}
const productWebPBatchButton = $("startProductWebPBatch");
if (productWebPBatchButton) {
  productWebPBatchButton.onclick = optimizeNextProductImagesBatch;
  window.startProductWebPBatch = optimizeNextProductImagesBatch;
}

async function cleanupUnusedOriginalProductImages() {
  const button = $("cleanupOriginalProductImages");
  if (!currentUser) {
    setMessage("imageOptimizationMsg", "يرجى تسجيل الدخول بحساب المدير.", true);
    return;
  }
  button.disabled = true;
  try {
    setMessage("imageOptimizationMsg", "جارٍ فحص مراجع الصور الأصلية... لم يتم حذف أي ملف.");
    const preview = await supabase.functions.invoke("cleanup-original-product-images", {
      body: { confirmDelete: false }
    });
    if (preview.error || !preview.data?.success) {
      throw new Error(preview.error?.message || preview.data?.error || "تعذر فحص الصور");
    }
    const p = preview.data;
    const prompt = `نتيجة الفحص الآمن:\n\nملفات أصلية غير مستخدمة: ${p.safeToDelete}\nملفات أصلية سنحتفظ بها لأنها مستخدمة: ${p.preservedReferenced}\nالمساحة المتوقع توفيرها: ${p.reclaimableMB} MB\n\nلن يتم حذف صور WebP المحسّنة. هل توافق على حذف الملفات غير المستخدمة فقط؟`;
    if (!window.confirm(prompt)) {
      setMessage("imageOptimizationMsg", `اكتمل الفحص دون حذف. يمكن حذف ${p.safeToDelete} ملفاً غير مستخدم، مع الاحتفاظ بـ ${p.preservedReferenced} ملف مستخدم.`);
      return;
    }
    setMessage("imageOptimizationMsg", "تم التأكيد. جارٍ إعادة فحص المراجع ثم حذف الملفات غير المستخدمة فقط...");
    const result = await supabase.functions.invoke("cleanup-original-product-images", {
      body: { confirmDelete: true }
    });
    if (result.error || !result.data?.success) {
      throw new Error(result.error?.message || result.data?.error || "فشل حذف النسخ غير المستخدمة");
    }
    const d = result.data;
    setMessage(
      "imageOptimizationMsg",
      `اكتمل التنظيف: حُذف ${d.deletedFiles} ملفاً أصلياً غير مستخدم، وتم توفير ${d.deletedMB} MB. احتفظنا بـ ${d.preservedReferenced} ملف مستخدم، ولم نلمس صور WebP.`
    );
  } catch (error) {
    console.error("Original image cleanup failed:", error);
    setMessage("imageOptimizationMsg", `توقف التنظيف: ${error.message || error}. لم تُحذف صور WebP.`, true);
  } finally {
    button.disabled = false;
  }
}
const cleanupOriginalImagesButton = $("cleanupOriginalProductImages");
if (cleanupOriginalImagesButton) cleanupOriginalImagesButton.onclick = cleanupUnusedOriginalProductImages;





// ========================================
// استعادة جلسة المدير عند فتح الصفحة
// ========================================

const { data: initial, error: initialError } =
  await supabase.auth.getSession();

if (initialError) {
  setMessage(
    "loginMsg",
    initialError.message,

    true
  );
} else {
  await showSession(initial.session);
}

// ========================================
// سجل إشعارات العملاء في لوحة المدير
// ========================================

async function loadAdminNotificationHistory() {
  const message = $("notificationHistoryMsg");
  const tbody = $("notificationHistoryRows");
  const button = $("refreshNotificationHistory");
  if (!tbody || !currentUser) {
    if (message) message.textContent = "يرجى تسجيل الدخول بحساب المدير.";
    return;
  }

  if (button) button.disabled = true;
  if (message) message.textContent = "جارٍ تحميل سجل الإشعارات...";
  tbody.replaceChildren();

  try {
    const { data, error } = await supabase
      .from("astro_notifications")
      .select("id,user_id,title,body,notification_type,is_read,created_at,delivery_status")
      .order("created_at", { ascending: false })
      .limit(200);

    if (error) throw error;

    if (!data || data.length === 0) {
      const row = document.createElement("tr");
      const cell = document.createElement("td");
      cell.colSpan = 7;
      cell.textContent = "لا توجد إشعارات محفوظة حتى الآن.";
      row.appendChild(cell);
      tbody.appendChild(row);
      if (message) message.textContent = "السجل فارغ حالياً.";
      return;
    }

    for (const item of data) {
      const row = document.createElement("tr");
      const values = [
        item.created_at ? new Date(item.created_at).toLocaleString("ar-LY") : "—",
        item.user_id ? String(item.user_id).slice(0, 8) + "…" : "—",
        item.title || "—",
        item.body || "—",
        item.notification_type || "—",
        item.delivery_status || "—",
        item.is_read ? "مقروء" : "غير مقروء"
      ];
      for (const value of values) {
        const cell = document.createElement("td");
        cell.textContent = String(value);
        cell.style.padding = "10px";
        cell.style.borderBottom = "1px solid #e5e7eb";
        row.appendChild(cell);
      }
      tbody.appendChild(row);
    }
    if (message) message.textContent = `تم تحميل ${data.length} إشعاراً. يتم عرض أحدث 200 سجل كحد أقصى.`;
  } catch (error) {
    console.error("Notification history load failed:", error);
    if (message) message.textContent = "تعذر تحميل السجل: " + (error.message || error);
    const row = document.createElement("tr");
    const cell = document.createElement("td");
    cell.colSpan = 7;
    cell.textContent = "حدث خطأ أثناء تحميل سجل الإشعارات.";
    row.appendChild(cell);
    tbody.appendChild(row);
  } finally {
    if (button) button.disabled = false;
  }
}

$("refreshNotificationHistory")?.addEventListener("click", loadAdminNotificationHistory);

document.querySelector('[data-view="history"]')?.addEventListener("click", async () => {
  document.querySelectorAll("#dash > .card").forEach(section => section.classList.add("hide"));
  $("history")?.classList.remove("hide");
  await loadAdminNotificationHistory();
});

// ========================================
// إرسال إشعار اختباري لحساب المدير الحالي فقط
// ========================================

$("sendAdminNotificationTest")?.addEventListener("click", async () => {
  const button = $("sendAdminNotificationTest");
  const message = $("notificationHistoryMsg");
  if (!currentUser) {
    if (message) message.textContent = "يرجى تسجيل الدخول بحساب المدير أولاً.";
    return;
  }
  if (!window.confirm("سيتم إرسال إشعار تشخيصي إلى حساب المدير المسجل حالياً فقط، ولن يُرسل إلى العملاء. هل تريد المتابعة؟")) return;

  button.disabled = true;
  if (message) message.textContent = "جارٍ إرسال إشعار اختباري إلى حساب المدير...";
  try {
    const { data, error } = await supabase.functions.invoke("astro-fcm-send", {
      body: { action: "send_test" }
    });
    if (error) throw new Error(error.message || "تعذر الاتصال بخدمة الإشعارات.");
    if (!data?.success) {
      if (data?.inbox_saved) {
        if (message) message.textContent = "تم حفظ الإشعار داخل سجل الحساب، لكن لم يصل إشعار الهاتف: " + (data.message || "لا يوجد جهاز مسجل لهذا الحساب.");
      } else {
        throw new Error(data?.detail || data?.error || "فشل إرسال الإشعار.");
      }
    } else if (message) {
      message.textContent = "نجح إرسال الإشعار الاختباري إلى " + (data.push_sent || 0) + " جهاز تابع لحساب المدير.";
    }
    await loadAdminNotificationHistory();
  } catch (error) {
    console.error("Admin notification test failed:", error);
    if (message) message.textContent = "فشل الاختبار: " + (error.message || error);
  } finally {
    button.disabled = false;
  }
});

// ========================================
// إرسال إشعار عام إلى عملاء ASTRO MOBILE
// ========================================

$("sendCustomerNotification")?.addEventListener("click", async () => {
  const button = $("sendCustomerNotification");
  const status = $("customerNotificationMsg");
  const title = $("customerNotificationTitle")?.value?.trim() || "";
  const body = $("customerNotificationBody")?.value?.trim() || "";

  if (!currentUser) {
    if (status) status.textContent = "انتهت جلسة المدير. سجّل الدخول مجدداً.";
    return;
  }
  if (!title || !body) {
    if (status) status.textContent = "اكتب عنوان الإشعار ونص الرسالة أولاً.";
    return;
  }
  if (title.length > 80 || body.length > 240) {
    if (status) status.textContent = "العنوان 80 حرفاً كحد أقصى والرسالة 240 حرفاً.";
    return;
  }
  const confirmed = window.confirm(
    "سيتم إرسال هذا الإشعار إلى جميع العملاء الذين لديهم أجهزة مسجلة في التطبيق.\n\nالعنوان: " +
    title + "\nالرسالة: " + body + "\n\nهل تؤكد الإرسال؟"
  );
  if (!confirmed) return;

  button.disabled = true;
  if (status) status.textContent = "جارٍ إرسال الإشعار للعملاء، يرجى عدم إغلاق الصفحة...";
  try {
    const { data, error } = await supabase.functions.invoke("astro-fcm-send", {
      body: { action: "send_broadcast", title, body }
    });
    if (error) throw new Error(error.message || "تعذر الاتصال بخدمة الإشعارات.");
    if (!data?.success) throw new Error(data?.detail || data?.error || "لم يتم إرسال الإشعار.");
    if (status) status.textContent =
      "اكتمل الإرسال. العملاء: " + data.recipients +
      "، الأجهزة التي وصلها قبول FCM: " + data.push_sent +
      "، الأجهزة الفاشلة: " + data.push_failed + ".";
    $("customerNotificationTitle").value = "";
    $("customerNotificationBody").value = "";
    await loadAdminNotificationHistory();
  } catch (error) {
    console.error("Customer broadcast failed:", error);
    if (status) status.textContent = "فشل الإرسال: " + (error.message || error);
  } finally {
    button.disabled = false;
  }
});

document.querySelector('[data-view="sendNotifications"]')?.addEventListener("click", () => {
  document.querySelectorAll("#dash > .card").forEach(section => section.classList.add("hide"));
  $("sendNotifications")?.classList.remove("hide");
});



// ========================================
// حجوزات المنتجات المتوفرة عند الطلب
// ========================================
async function loadProductReservations() {
  const container = $("productReservationsList");
  if (!container) return;
  container.textContent = "جارٍ تحميل الحجوزات...";
  setMessage("productReservationsMsg", "");
  try {
    const { data, error } = await supabase.from("product_reservations")
      .select("id,product_id,product_name,user_id,customer_name,customer_phone,quantity,unit_price,status,deposit_amount,deposit_status,deposit_receipt_url,deposit_review_note,deposit_paid_at,customer_note,admin_note,created_at,remaining_payment_method,remaining_payment_status,remaining_receipt_url,remaining_payment_review_note,remaining_paid_amount,remaining_paid_at")
      .order("created_at", { ascending: false }).limit(300);
    if (error) throw error;
    container.replaceChildren();
    if (!data?.length) { container.textContent = "لا توجد حجوزات حتى الآن."; setMessage("productReservationsMsg", "عدد الحجوزات: 0"); return; }
    setMessage("productReservationsMsg", `عدد الحجوزات: ${data.length}`);
    const labels = {new:"جديد",confirmed:"تم التأكيد",arrived:"وصل المنتج",completed:"مكتمل",cancelled:"ملغي"};
    for (const row of data) {
      const card = document.createElement("article"); card.className = "item";
      const info = document.createElement("div"); info.className = "info";
      const totalAmount = Number(row.unit_price || 0) * Number(row.quantity || 0);
      const depositAmount = Number(row.deposit_amount || 0);
      const receivedAmount = row.deposit_status === "approved" ? depositAmount : 0;
      const confirmedBalancePaid = row.remaining_payment_status === "approved"
        ? Number(row.remaining_paid_amount || 0) : 0;
      const remainingAmount = Math.max(0, totalAmount - receivedAmount - confirmedBalancePaid);
      info.textContent = `حجز #${row.id} — ${row.product_name} — العميل: ${row.customer_name} — الهاتف: ${row.customer_phone} — الكمية: ${row.quantity} — الإجمالي: ${totalAmount.toFixed(2)} د.ل — العربون: ${depositAmount.toFixed(2)} د.ل — المقبوض المعتمد: ${receivedAmount.toFixed(2)} د.ل — المتبقي: ${remainingAmount.toFixed(2)} د.ل — حالة العربون: ${row.deposit_status||"not_required"} — ${new Date(row.created_at).toLocaleString("ar-LY")}`;
      if (row.deposit_receipt_url) {
        const receipt = document.createElement("p");
        receipt.textContent = "إيصال العربون: ";
        const {data:signed,error:signedError} = await supabase.storage.from("receipts").createSignedUrl(row.deposit_receipt_url, 600);
        if (!signedError && signed?.signedUrl) {
          const link=document.createElement("a"); link.href=signed.signedUrl; link.target="_blank"; link.rel="noopener"; link.textContent="فتح إيصال التحويل"; receipt.append(link);
        } else { receipt.append("تعذر فتح الإيصال: " + (signedError?.message || "المسار غير صالح")); }
        card.append(receipt);
      } else if (Number(row.deposit_amount || 0) > 0) {
        const missing=document.createElement("p"); missing.textContent="لم يرفق العميل إيصال العربون بعد."; card.append(missing);
      }
      const balanceState = row.remaining_payment_status || "not_started";
      const balanceLabels = {
        not_started: "لم يختر العميل طريقة الدفع بعد",
        cash_pending: "اختار العميل الدفع كاش — بانتظار تأكيد الاستلام",
        submitted: "إيصال التحويل بانتظار المراجعة",
        approved: "تم اعتماد المبلغ المتبقي",
        rejected: "تم رفض الدفعة — بانتظار إعادة الدفع"
      };
      if (row.remaining_receipt_url) {
        const balanceReceipt = document.createElement("p");
        balanceReceipt.textContent = "إيصال المبلغ المتبقي: ";
        const {data: balanceSigned, error: balanceSignedError} =
          await supabase.storage.from("receipts").createSignedUrl(row.remaining_receipt_url, 600);
        if (!balanceSignedError && balanceSigned?.signedUrl) {
          const link = document.createElement("a");
          link.href = balanceSigned.signedUrl; link.target = "_blank"; link.rel = "noopener";
          link.textContent = "فتح إيصال تحويل المتبقي"; balanceReceipt.append(link);
        } else {
          balanceReceipt.append("تعذر فتح الإيصال: " + (balanceSignedError?.message || "المسار غير صالح"));
        }
        card.append(balanceReceipt);
      }
      if (row.status === "arrived" && remainingAmount > 0) {
        const balancePanel = document.createElement("section");
        balancePanel.style.cssText = "margin:12px 0;padding:12px;border:1px solid #38bdf8;border-radius:12px;background:#0d1940";
        const balanceInfo = document.createElement("p");
        balanceInfo.textContent =
          "استكمال الشراء — الإجمالي: " + totalAmount.toFixed(2) +
          " د.ل — العربون المعتمد: " + receivedAmount.toFixed(2) +
          " د.ل — المتبقي: " + remainingAmount.toFixed(2) +
          " د.ل — طريقة الدفع: " + (row.remaining_payment_method === "cash" ? "كاش" :
            row.remaining_payment_method === "bank_transfer" ? "تحويل مصرفي" : "لم يحدد") +
          " — الحالة: " + (balanceLabels[balanceState] || balanceState);
        balancePanel.append(balanceInfo);
        const reviewNote = document.createElement("textarea");
        reviewNote.rows = 2; reviewNote.maxLength = 500;
        reviewNote.placeholder = "ملاحظة مراجعة الدفعة المتبقية";
        reviewNote.value = row.remaining_payment_review_note || "";
        const runBalanceReview = async (action, button) => {
          button.disabled = true;
          try {
            const {error: reviewError} = await supabase.rpc("astro_admin_review_reservation_balance", {
              p_reservation_id: Number(row.id),
              p_action: action,
              p_note: reviewNote.value.trim()
            });
            if (reviewError) throw reviewError;
            setMessage("productReservationsMsg",
              action === "reject" ? "تم رفض الدفعة وإتاحة إعادة الدفع للعميل." :
              "تم اعتماد الدفعة وإكمال الحجز رقم " + row.id + ".");
            try {
              await supabase.functions.invoke("astro-fcm-send", {
                body: {action: "send_reservation_status", reservation_id: Number(row.id)}
              });
            } catch (notifyError) {
              console.warn("Reservation balance notification failed:", notifyError);
            }
            await loadProductReservations();
          } catch (error) {
            alert("تعذر مراجعة المبلغ المتبقي: " + (error?.message || error));
            button.disabled = false;
          }
        };
        if (balanceState === "submitted" || balanceState === "cash_pending") {
          balancePanel.append(reviewNote);
          if (balanceState === "submitted") {
            const approveBalance = makeButton("اعتماد تحويل المبلغ المتبقي", async () =>
              runBalanceReview("approve_transfer", approveBalance));
            balancePanel.append(approveBalance);
          } else {
            const confirmCash = makeButton("تأكيد استلام المبلغ كاش", async () =>
              runBalanceReview("confirm_cash", confirmCash));
            balancePanel.append(confirmCash);
          }
          const rejectBalance = makeButton("رفض الدفعة", async () =>
            runBalanceReview("reject", rejectBalance));
          balancePanel.append(rejectBalance);
        }
        card.append(balancePanel);
      }
      const depositReview = document.createElement("textarea");
      depositReview.rows=2; depositReview.maxLength=500;
      depositReview.placeholder="ملاحظة مراجعة العربون / سبب الرفض";
      depositReview.value=row.deposit_review_note || "";
      if (row.deposit_status === "submitted") {
        const approve=makeButton("اعتماد إيصال العربون",async()=>{
          approve.disabled=true;
          try {
            const {error:e}=await supabase.from("product_reservations").update({deposit_status:"approved",deposit_review_note:depositReview.value.trim(),deposit_paid_at:new Date().toISOString(),updated_at:new Date().toISOString()}).eq("id",row.id);
            if(e) throw e;
            setMessage("productReservationsMsg","تم اعتماد العربون. يمكنك الآن تأكيد الحجز.");
            await loadProductReservations();
          } catch(e) { alert("تعذر اعتماد العربون: "+(e.message||e)); approve.disabled=false; }
        });
        const reject=makeButton("رفض الإيصال",async()=>{
          if(!depositReview.value.trim()){alert("اكتب سبب رفض الإيصال أولاً.");depositReview.focus();return;}
          reject.disabled=true;
          try {
            const {error:e}=await supabase.from("product_reservations").update({deposit_status:"rejected",deposit_review_note:depositReview.value.trim(),deposit_paid_at:null,updated_at:new Date().toISOString()}).eq("id",row.id);
            if(e) throw e;
            setMessage("productReservationsMsg","تم رفض الإيصال ويمكن للعميل إعادة إرساله.");
            await loadProductReservations();
          } catch(e) { alert("تعذر رفض الإيصال: "+(e.message||e)); reject.disabled=false; }
        });
        card.append(depositReview,approve,reject);
      } else if (row.deposit_status === "rejected") { card.append(depositReview); }
      const note = document.createElement("p"); note.textContent = row.customer_note ? `ملاحظة العميل: ${row.customer_note}` : "لا توجد ملاحظة من العميل.";
      const adminNote = document.createElement("textarea"); adminNote.rows=2; adminNote.maxLength=1000;
      adminNote.placeholder = Number(row.deposit_amount || 0) > 0 && row.deposit_status !== "approved"
        ? "اكتب ملاحظة للعميل بخصوص دفع العربون..."
        : "ملاحظة تُرسل للعميل عند الحفظ";
      adminNote.value=row.admin_note||"";
      const status = document.createElement("select");
      Object.entries(labels).forEach(([v,l]) => {
        const shownLabel = v === "new" && Number(row.deposit_amount || 0) > 0 && row.deposit_status !== "approved"
          ? "بانتظار دفع العربون" : l;
        status.add(new Option(shownLabel,v));
      });
      status.value=row.status||"new";
      const save = makeButton("حفظ الحالة والملاحظة وإشعار العميل", async()=>{
        save.disabled=true;
        try {
          const previousStatus = row.status || "new";
          const previousNote = (row.admin_note || "").trim();
          const newStatus = status.value;
          const newNote = adminNote.value.trim();
          if (Number(row.deposit_amount || 0) > 0 && ["confirmed","arrived","completed"].includes(newStatus) && row.deposit_status !== "approved") {
            throw new Error("لا يمكن تأكيد الحجز قبل اعتماد إيصال العربون.");
          }
          const {error:e}=await supabase.from("product_reservations")
            .update({status:newStatus,admin_note:newNote,updated_at:new Date().toISOString()})
            .eq("id",row.id);
          if(e) throw e;
          const shouldNotify = newStatus !== previousStatus || newNote !== previousNote;
          if (shouldNotify) {
            setMessage("productReservationsMsg", "تم حفظ الحجز. جارٍ إرسال إشعار للعميل...");
            const {data:notifyData,error:notifyError}=await supabase.functions.invoke("astro-fcm-send", {
              body:{action:"send_reservation_status",reservation_id:Number(row.id)}
            });
            if (notifyError || !notifyData?.success) {
              const reason=notifyError?.message || notifyData?.message || notifyData?.error || "تعذر إرسال إشعار الهاتف";
              setMessage("productReservationsMsg", "تم الحفظ، لكن تعذر إرسال إشعار الهاتف: " + reason, true);
            } else if ((notifyData.push_sent || 0) > 0) {
              setMessage("productReservationsMsg", "تم حفظ الملاحظة وإرسال إشعار إلى " + notifyData.push_sent + " جهاز للعميل.");
            } else {
              setMessage("productReservationsMsg", "تم حفظ الملاحظة والإشعار داخل سجل العميل، لكن لا يوجد جهاز مسجل لاستقبال إشعار الهاتف.");
            }
          } else {
            setMessage("productReservationsMsg", `لم تتغير الحالة أو الملاحظة في الحجز رقم ${row.id}؛ لم يُرسل إشعار مكرر.`);
          }
          await loadProductReservations();
        }
        catch(e){alert(`تعذر تحديث الحجز: ${e.message||e}`);}
        finally{save.disabled=false;}
      });
      card.append(info,note,status,adminNote,save); container.append(card);
    }
  } catch(error) { container.textContent=`تعذر تحميل الحجوزات: ${error.message||error}`; setMessage("productReservationsMsg","تعذر تحميل الحجوزات.",true); }
}
$("refreshProductReservations")?.addEventListener("click", loadProductReservations);
