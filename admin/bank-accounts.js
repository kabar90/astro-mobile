// ASTRO MOBILE - إدارة الحسابات المصرفية المتعددة
(() => {
  const $ = (id) => document.getElementById(id);
  const esc = (value) => String(value ?? '').replace(/[&<>"']/g, c => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  }[c]));

  function init() {
    const section = $('bank');
    if (!section || $('bankAccountForm')) return;

    section.innerHTML = `
      <div id="bankAccountsManager">
        <h2>إدارة الحسابات المصرفية</h2>
        <p>أضف الحسابات التي تريد أن تظهر للعملاء عند اختيار التحويل المصرفي، ويمكنك حذف أي حساب لم يعد مستخدماً.</p>
        <form id="bankAccountForm" class="card" style="margin:14px 0;padding:16px">
          <h3>إضافة حساب مصرفي</h3>
          <label>اسم المصرف<input id="baBankName" value="مصرف شمال أفريقيا" maxlength="120" required></label>
          <label>اسم صاحب الحساب<input id="baHolder" maxlength="160" required></label>
          <label>اسم الفرع<input id="baBranch" maxlength="160"></label>
          <label>رقم الحساب<input id="baNumber" inputmode="numeric" dir="ltr" maxlength="80"></label>
          <label>رقم IBAN<input id="baIban" dir="ltr" autocapitalize="characters" maxlength="80"></label>
          <label>تفاصيل وتعليمات التحويل<textarea id="baDetails" rows="3" maxlength="1000"></textarea></label>
          <button id="baSave" type="submit">إضافة الحساب</button>
          <p id="baFormMsg" role="status"></p>
        </form>
        <h3>الحسابات الحالية</h3>
        <p id="baStatus" role="status">اضغط على قسم الحسابات لتحديث القائمة.</p>
        <div id="baList"></div>
      </div>`;

    $('bankAccountForm').addEventListener('submit', saveAccount);
    document.querySelector('nav button[data-view="bank"]')?.addEventListener('click', loadAccounts);
  }

  function message(id, text, error = false) {
    const el = $(id);
    if (!el) return;
    el.textContent = text;
    el.style.color = error ? '#b42318' : '#16734a';
  }

  async function client() {
    const sb = window.sb || window.supabaseClient;
    if (!sb) throw new Error('تعذر الاتصال بقاعدة البيانات. أعد تحميل لوحة الإدارة بعد تسجيل الدخول.');
    return sb;
  }

  async function saveAccount(event) {
    event.preventDefault();
    const button = $('baSave');
    const bankName = $('baBankName').value.trim();
    const holder = $('baHolder').value.trim();
    const accountNumber = $('baNumber').value.trim();
    const iban = $('baIban').value.trim();

    if (!bankName || !holder) {
      message('baFormMsg', 'أدخل اسم المصرف واسم صاحب الحساب.', true);
      return;
    }
    if (!accountNumber && !iban) {
      message('baFormMsg', 'أدخل رقم الحساب أو رقم IBAN على الأقل.', true);
      return;
    }

    button.disabled = true;
    message('baFormMsg', 'جارٍ إضافة الحساب...');
    try {
      const sb = await client();
      const { data: current, error: readError } = await sb
        .from('bank_transfer_accounts').select('sort_order').order('sort_order', { ascending: false }).limit(1);
      if (readError) throw readError;
      const nextOrder = (Number(current?.[0]?.sort_order) || 0) + 10;
      const { error } = await sb.from('bank_transfer_accounts').insert({
        bank_name: bankName,
        account_holder: holder,
        branch_name: $('baBranch').value.trim(),
        account_number: accountNumber,
        iban,
        account_details: $('baDetails').value.trim(),
        is_active: true,
        sort_order: nextOrder,
        updated_at: new Date().toISOString()
      });
      if (error) throw error;
      $('bankAccountForm').reset();
      $('baBankName').value = 'مصرف شمال أفريقيا';
      message('baFormMsg', 'تمت إضافة الحساب بنجاح.');
      await loadAccounts();
    } catch (error) {
      message('baFormMsg', 'تعذر إضافة الحساب: ' + (error.message || error), true);
    } finally {
      button.disabled = false;
    }
  }

  async function toggleAccount(id, isActive) {
    const action = isActive ? 'إيقاف' : 'تفعيل';
    if (!confirm(`هل تريد ${action} هذا الحساب؟ ${isActive ? 'سيختفي من خيارات الدفع الجديدة مع الاحتفاظ بسجل الطلبات.' : 'سيظهر للعملاء مجدداً.'}`)) return;
    try {
      const sb = await client();
      const { error } = await sb.from('bank_transfer_accounts')
        .update({ is_active: !isActive, updated_at: new Date().toISOString() })
        .eq('id', id);
      if (error) throw error;
      message('baStatus', isActive ? 'تم إيقاف الحساب مع الاحتفاظ بسجلات الطلبات.' : 'تم تفعيل الحساب.');
      await loadAccounts();
    } catch (error) {
      message('baStatus', 'تعذر تغيير حالة الحساب: ' + (error.message || error), true);
    }
  }

  async function loadAccounts() {
    const status = $('baStatus');
    const list = $('baList');
    if (!status || !list) return;
    status.textContent = 'جارٍ تحميل الحسابات المصرفية...';
    list.replaceChildren();
    try {
      const sb = await client();
      const { data, error } = await sb.from('bank_transfer_accounts')
        .select('id,bank_name,account_holder,branch_name,account_number,iban,account_details,is_active,sort_order')
        .order('sort_order', { ascending: true }).order('id', { ascending: true });
      if (error) throw error;
      if (!data?.length) {
        status.textContent = 'لا توجد حسابات مصرفية حالياً. أضف الحساب الأول من النموذج أعلاه.';
        return;
      }
      status.textContent = `عدد الحسابات: ${data.length}`;
      list.innerHTML = data.map(account => `
        <article class="card" style="padding:14px;margin:10px 0;border:1px solid #d7e5f2;border-radius:12px">
          <div style="display:flex;justify-content:space-between;gap:10px;align-items:center;flex-wrap:wrap">
            <strong>${esc(account.bank_name)}</strong>
            <button type="button" class="ba-toggle" data-id="${esc(account.id)}" data-active="${account.is_active ? 'true' : 'false'}" style="background:${account.is_active ? '#b42318' : '#16734a'}">${account.is_active ? 'إيقاف الحساب' : 'تفعيل الحساب'}</button>
          </div>
          <p>صاحب الحساب: ${esc(account.account_holder)}</p>
          <p>الفرع: ${esc(account.branch_name || '—')}</p>
          <p dir="ltr">رقم الحساب: ${esc(account.account_number || '—')}</p>
          <p dir="ltr">IBAN: ${esc(account.iban || '—')}</p>
          <p>التعليمات: ${esc(account.account_details || '—')}</p>
          <small>${account.is_active ? 'ظاهر للعملاء' : 'غير ظاهر للعملاء'}</small>
        </article>`).join('');
      list.querySelectorAll('.ba-toggle').forEach(button => {
        button.addEventListener('click', () => toggleAccount(
          button.dataset.id,
          button.dataset.active === 'true'
        ));
      });
    } catch (error) {
      status.textContent = 'تعذر تحميل الحسابات: ' + (error.message || error);
    }
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
