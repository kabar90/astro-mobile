const astroAnalyticsClient = window.sb || window.supabaseClient;
const analytics$ = id => document.getElementById(id);

const analyticsSet = (id, value) => {
  const el = analytics$(id);
  if (el) el.textContent = Number(value || 0).toLocaleString("en-US");
};

function countEvents(events, eventName) {
  return events.filter(event => event.event_name === eventName).length;
}

function countUniqueInstallations(events, eventName) {
  return new Set(
    events
      .filter(event => event.event_name === eventName)
      .map(event => event.installation_id)
      .filter(Boolean)
  ).size;
}

async function refreshAstroAnalytics() {
  const msg = analytics$("analyticsMsg");
  const refreshButton = analytics$("refreshAnalytics");
  if (msg) msg.textContent = "جارٍ تحميل الإحصائيات...";
  if (refreshButton) refreshButton.disabled = true;

  try {
    if (!astroAnalyticsClient) {
      throw new Error("اتصال قاعدة البيانات غير جاهز.");
    }

    const [{ data: events, error: eventsError }, { count: ordersCount, error: ordersError }] =
      await Promise.all([
        astroAnalyticsClient
          .from("astro_analytics_events")
          .select("event_name,installation_id,user_id,source,created_at,metadata")
          .order("created_at", { ascending: false })
          .limit(10000),
        astroAnalyticsClient
          .from("orders")
          .select("id", { count: "exact", head: true })
      ]);

    if (eventsError) throw eventsError;
    if (ordersError) throw ordersError;

    const allEvents = Array.isArray(events) ? events : [];
    const sevenDaysAgo = Date.now() - 7 * 24 * 60 * 60 * 1000;
    const recentEvents = allEvents.filter(event => {
      const timestamp = Date.parse(event.created_at);
      return Number.isFinite(timestamp) && timestamp >= sevenDaysAgo;
    });

    const totalViews = countEvents(allEvents, "download_page_view");
    const totalClicks = countEvents(allEvents, "apk_download_click");
    const totalOpens = countUniqueInstallations(allEvents, "app_first_open");
    const totalAccounts = countEvents(allEvents, "account_created");

    analyticsSet("anPageViews", totalViews);
    analyticsSet("anDownloadClicks", totalClicks);
    analyticsSet("anFirstOpens", totalOpens);
    analyticsSet("anAccounts", totalAccounts);
    analyticsSet("anOrders", ordersCount || 0);

    analyticsSet("an7Views", countEvents(recentEvents, "download_page_view"));
    analyticsSet("an7Clicks", countEvents(recentEvents, "apk_download_click"));
    analyticsSet("an7Opens", countUniqueInstallations(recentEvents, "app_first_open"));
    analyticsSet("an7Accounts", countEvents(recentEvents, "account_created"));

    const updated = analytics$("analyticsUpdated");
    if (updated) {
      updated.textContent = "آخر تحديث: " + new Date().toLocaleString("ar-LY");
    }
    if (msg) msg.textContent = "تم تحديث الإحصائيات بنجاح.";
  } catch (error) {
    console.error("ASTRO analytics error:", error);
    if (msg) {
      msg.textContent = "تعذر تحميل الإحصائيات: " + (error.message || error);
    }
  } finally {
    if (refreshButton) refreshButton.disabled = false;
  }
}

analytics$("refreshAnalytics")?.addEventListener("click", refreshAstroAnalytics);
window.ASTROAnalytics = { refresh: refreshAstroAnalytics };
