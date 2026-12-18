from pathlib import Path

account = Path("astro_mobile/lib/screens/account_screen.dart")
if not account.is_file():
    raise SystemExit("Customer account screen is missing.")
text = account.read_text(encoding="utf-8")

image_picker_import = "import 'package:image_picker/image_picker.dart';"
if image_picker_import not in text:
    supabase_import = "import 'package:supabase_flutter/supabase_flutter.dart';"
    if text.count(supabase_import) != 1:
        raise SystemExit("Supabase import anchor missing for reservation balance receipt picker.")
    text = text.replace(supabase_import, supabase_import + "\n" + image_picker_import, 1)

status_old = "Text(statusText(state), style: TextStyle(color: color, fontWeight: FontWeight.bold)),"
status_new = """Text(state == 'completed' && row['remaining_payment_status'] == 'approved'
                      ? 'اكتمل الشراء' : statusText(state),
                    style: TextStyle(color: color, fontWeight: FontWeight.bold)),"""
if status_old in text:
    text = text.replace(status_old, status_new, 1)
elif "اكتمل الشراء" not in text:
    raise SystemExit("Reservation completion label anchor mismatch.")

query_prefix = ".select('id,product_name,quantity,unit_price,status,deposit_amount,deposit_status,"
query_fields = ",remaining_payment_method,remaining_payment_status,remaining_receipt_url,remaining_payment_review_note,remaining_paid_amount,remaining_paid_at"
query_start = text.find(query_prefix)
if query_start < 0:
    raise SystemExit("Reservation tracker query prefix mismatch.")
query_end = text.find("')", query_start)
if query_end < 0:
    raise SystemExit("Reservation tracker query terminator missing.")
current_query = text[query_start:query_end]
if "remaining_payment_status" not in current_query:
    text = text[:query_end] + query_fields + text[query_end:]


anchor = "  String statusText(String value) {"
methods = r"""
  Future<void> _chooseRemainingCash(Map<String, dynamic> reservation) async {
    try {
      await Supabase.instance.client.rpc('astro_submit_reservation_balance_cash',
        params: {'p_reservation_id': reservation['id']});
      await refreshRows();
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('تم اختيار الدفع كاش. يرجى الدفع عند استلام الجهاز.')));
    } catch (error) {
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text('تعذر اختيار الدفع النقدي: $error')));
    }
  }

  Future<void> _chooseRemainingTransfer(Map<String, dynamic> reservation) async {
    final client = Supabase.instance.client;
    final user = client.auth.currentUser;
    if (user == null) return;
    try {
      final accounts = await client.from('bank_transfer_accounts')
        .select('bank_name,account_holder,branch_name,account_number,iban,account_details')
        .eq('is_active', true).order('sort_order', ascending: true);
      if (!mounted) return;
      if (accounts.isEmpty) {
        ScaffoldMessenger.of(context).showSnackBar(
          const SnackBar(content: Text('لا توجد حسابات مصرفية مفعّلة حالياً. تواصل مع المتجر.')));
        return;
      }
      final total = ((reservation['unit_price'] as num?)?.toDouble() ?? 0) *
          ((reservation['quantity'] as num?)?.toInt() ?? 1);
      final deposit = reservation['deposit_status'] == 'approved'
          ? (reservation['deposit_amount'] as num?)?.toDouble() ?? 0 : 0.0;
      final due = (total - deposit).clamp(0.0, double.infinity);
      final proceed = await showDialog<bool>(
        context: context,
        builder: (dialogContext) => AlertDialog(
          title: const Text('تحويل المبلغ المتبقي'),
          content: SingleChildScrollView(child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch, mainAxisSize: MainAxisSize.min,
            children: [
              Text('المبلغ المتبقي: ${due.toStringAsFixed(2)} د.ل',
                style: const TextStyle(fontWeight: FontWeight.bold, color: Color(0xFF38BDF8), fontSize: 17)),
              const SizedBox(height: 10),
              const Text('حوّل المبلغ إلى أحد الحسابات التالية، ثم أرفق صورة إيصال التحويل:'),
              const SizedBox(height: 10),
              ...accounts.map((account) => Container(
                margin: const EdgeInsets.only(bottom: 10), padding: const EdgeInsets.all(12),
                decoration: BoxDecoration(color: const Color(0xFF17264F), borderRadius: BorderRadius.circular(10)),
                child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
                  Text((account['bank_name'] ?? 'مصرف').toString(),
                    style: const TextStyle(color: Colors.white, fontWeight: FontWeight.bold)),
                  if ((account['account_holder'] ?? '').toString().isNotEmpty)
                    Text('صاحب الحساب: ${account['account_holder']}', style: const TextStyle(color: Colors.white70)),
                  if ((account['branch_name'] ?? '').toString().isNotEmpty)
                    Text('الفرع: ${account['branch_name']}', style: const TextStyle(color: Colors.white70)),
                  if ((account['account_number'] ?? '').toString().isNotEmpty)
                    SelectableText('رقم الحساب: ${account['account_number']}', style: const TextStyle(color: Colors.white)),
                  if ((account['iban'] ?? '').toString().isNotEmpty)
                    SelectableText('IBAN: ${account['iban']}', style: const TextStyle(color: Colors.white)),
                  if ((account['account_details'] ?? '').toString().isNotEmpty)
                    Text(account['account_details'].toString(), style: const TextStyle(color: Colors.white70)),
                ]),
              )),
            ]),
          ),
          actions: [
            TextButton(onPressed: () => Navigator.pop(dialogContext, false), child: const Text('إلغاء')),
            ElevatedButton(onPressed: () => Navigator.pop(dialogContext, true), child: const Text('تم التحويل — اختيار الإيصال')),
          ],
        ));
      if (proceed != true || !mounted) return;
      final picked = await ImagePicker().pickImage(source: ImageSource.gallery, imageQuality: 85, maxWidth: 1800);
      if (picked == null) return;
      final extension = picked.name.toLowerCase().split('.').last;
      const allowed = {'jpg', 'jpeg', 'png', 'webp'};
      if (!allowed.contains(extension)) throw Exception('اختر صورة JPG أو PNG أو WEBP.');
      final bytes = await picked.readAsBytes();
      if (bytes.isEmpty || bytes.length > 5 * 1024 * 1024) throw Exception('حجم صورة الإيصال يجب ألا يتجاوز 5 ميغابايت.');
      final mime = extension == 'png' ? 'image/png' : extension == 'webp' ? 'image/webp' : 'image/jpeg';
      final id = reservation['id'].toString();
      final path = 'reservation_balances/${user.id}/$id/${DateTime.now().microsecondsSinceEpoch}.$extension';
      await client.storage.from('receipts').uploadBinary(path, bytes,
        fileOptions: FileOptions(contentType: mime, upsert: false));
      try {
        await client.rpc('astro_submit_reservation_balance_transfer',
          params: {'p_reservation_id': reservation['id'], 'p_receipt_path': path});
      } catch (error) {
        await client.storage.from('receipts').remove([path]);
        rethrow;
      }
      await refreshRows();
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('تم إرسال إيصال المبلغ المتبقي. الحجز بانتظار اعتماد الإدارة.')));
    } catch (error) {
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text('تعذر إرسال إيصال المبلغ المتبقي: $error')));
    }
  }

"""
if "Future<void> _chooseRemainingTransfer" not in text:
    if text.count(anchor) != 1: raise SystemExit("Reservation tracker method insertion anchor mismatch.")
    text = text.replace(anchor, methods + anchor, 1)

ui_anchor = "                  if ((row['customer_note'] ?? '').toString().trim().isNotEmpty)"
ui = r"""
                  if (state == 'arrived') ...[
                    const SizedBox(height: 12),
                    Builder(builder: (context) {
                      final total = ((row['unit_price'] as num?)?.toDouble() ?? 0) *
                          ((row['quantity'] as num?)?.toInt() ?? 1);
                      final depositPaid = row['deposit_status'] == 'approved'
                          ? (row['deposit_amount'] as num?)?.toDouble() ?? 0 : 0.0;
                      final due = (total - depositPaid).clamp(0.0, double.infinity);
                      final paymentState = (row['remaining_payment_status'] ?? 'not_started').toString();
                      final canPay = due > 0 &&
                          (((row['deposit_amount'] as num?)?.toDouble() ?? 0) == 0 || depositPaid > 0) &&
                          paymentState != 'approved';
                      String paymentLabel() {
                        if (due <= 0) return 'تم تسديد قيمة الجهاز كاملة بالعربون.';
                        if (paymentState == 'approved') return 'تم اعتماد المبلغ المتبقي';
                        if (paymentState == 'cash_pending') return 'اخترت الدفع كاش — بانتظار تأكيد الاستلام';
                        if (paymentState == 'submitted') return 'تم إرسال إيصال التحويل — بانتظار مراجعة الإدارة';
                        if (paymentState == 'rejected') return 'تم رفض الدفعة: يمكنك إعادة الإرسال أو اختيار الكاش';
                        return 'اختر طريقة دفع المبلغ المتبقي';
                      }
                      return Container(
                        padding: const EdgeInsets.all(12),
                        decoration: BoxDecoration(color: const Color(0xFF122653),
                          borderRadius: BorderRadius.circular(12), border: Border.all(color: accent.withOpacity(.45))),
                        child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
                          const Text('استكمال الشراء', style: TextStyle(color: Colors.white, fontWeight: FontWeight.bold, fontSize: 16)),
                          const SizedBox(height: 8),
                          Text('إجمالي الجهاز: ${total.toStringAsFixed(2)} د.ل', style: const TextStyle(color: Colors.white70)),
                          Text('العربون المعتمد: ${depositPaid.toStringAsFixed(2)} د.ل', style: const TextStyle(color: Colors.white70)),
                          Text('المبلغ المتبقي: ${due.toStringAsFixed(2)} د.ل',
                            style: const TextStyle(color: Color(0xFF38BDF8), fontWeight: FontWeight.bold, fontSize: 16)),
                          const SizedBox(height: 8),
                          Text(paymentLabel(), style: const TextStyle(color: Colors.white70)),
                          if (canPay && paymentState != 'submitted' && paymentState != 'cash_pending') ...[
                            const SizedBox(height: 10),
                            OutlinedButton.icon(onPressed: () => _chooseRemainingCash(row),
                              icon: const Icon(Icons.payments_outlined), label: const Text('الدفع كاش عند الاستلام')),
                            ElevatedButton.icon(onPressed: () => _chooseRemainingTransfer(row),
                              icon: const Icon(Icons.account_balance_rounded), label: const Text('تحويل مصرفي وإرسال الإيصال')),
                          ],
                          if ((row['remaining_payment_review_note'] ?? '').toString().trim().isNotEmpty)
                            Text('ملاحظة الإدارة: ${row['remaining_payment_review_note']}',
                              style: const TextStyle(color: Color(0xFFFFD180))),
                        ]),
                      );
                    }),
                  ],
"""
if "استكمال الشراء" not in text:
    if text.count(ui_anchor) != 1: raise SystemExit("Reservation card insertion anchor mismatch.")
    text = text.replace(ui_anchor, ui + ui_anchor, 1)

account.write_text(text, encoding="utf-8")
required = ["remaining_payment_status","astro_submit_reservation_balance_cash",
 "astro_submit_reservation_balance_transfer","reservation_balances/","استكمال الشراء",
 "الدفع كاش عند الاستلام","تحويل مصرفي وإرسال الإيصال"]
missing = [x for x in required if x not in account.read_text(encoding="utf-8")]
if missing: raise SystemExit("Balance checkout verification failed: " + ", ".join(missing))
print("Customer reservation balance checkout installed.")
