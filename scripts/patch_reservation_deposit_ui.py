from pathlib import Path
import re

root = Path("astro_mobile")
account = root / "lib/screens/account_screen.dart"
pubspec = root / "pubspec.yaml"
if not account.is_file() or not pubspec.is_file():
    raise SystemExit("Customer account screen or pubspec.yaml is missing.")

text = account.read_text(encoding="utf-8")
class_marker = "class AstroCustomerReservationsScreen extends StatefulWidget"
if class_marker not in text:
    raise SystemExit("Customer reservation tracker is missing; run preorder patch first.")

if "package:image_picker/image_picker.dart" not in text:
    supabase_import = "import 'package:supabase_flutter/supabase_flutter.dart';"
    if supabase_import not in text:
        raise SystemExit("Supabase import anchor missing in account screen.")
    text = text.replace(supabase_import, supabase_import + "\nimport 'package:image_picker/image_picker.dart';", 1)

method_anchor = "  String statusText(String value) {"
method = r"""
  Future<void> _uploadDepositReceipt(Map<String, dynamic> reservation) async {
    final client = Supabase.instance.client;
    final user = client.auth.currentUser;
    if (user == null) {
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('سجّل الدخول أولاً لإرسال إيصال العربون.')),
      );
      return;
    }

    try {
      final accounts = await client
          .from('bank_transfer_accounts')
          .select('bank_name,account_holder,branch_name,account_number,iban,account_details')
          .eq('is_active', true)
          .order('sort_order', ascending: true);

      if (!mounted) return;
      if (accounts.isEmpty) {
        ScaffoldMessenger.of(context).showSnackBar(
          const SnackBar(content: Text('لا توجد حسابات مصرفية مفعّلة حالياً. تواصل مع المتجر.')),
        );
        return;
      }

      final continueToReceipt = await showDialog<bool>(
        context: context,
        builder: (dialogContext) => AlertDialog(
          title: const Text('تحويل عربون الحجز'),
          content: SingleChildScrollView(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              mainAxisSize: MainAxisSize.min,
              children: [
                Text(
                  'المبلغ المطلوب: \${((reservation['deposit_amount'] as num?)?.toDouble() ?? 0).toStringAsFixed(2)} د.ل',
                  style: const TextStyle(fontWeight: FontWeight.bold, color: Color(0xFF087EBD), fontSize: 16),
                ),
                const SizedBox(height: 10),
                const Text('حوّل العربون إلى أحد الحسابات التالية، ثم أرفق صورة إيصال التحويل:'),
                const SizedBox(height: 10),
                ...accounts.map((account) => Container(
                  margin: const EdgeInsets.only(bottom: 10),
                  padding: const EdgeInsets.all(12),
                  decoration: BoxDecoration(
                    color: const Color(0xFF17264F),
                    borderRadius: BorderRadius.circular(10),
                  ),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.stretch,
                    children: [
                      Text((account['bank_name'] ?? 'مصرف').toString(),
                        style: const TextStyle(color: Colors.white, fontWeight: FontWeight.bold)),
                      if ((account['account_holder'] ?? '').toString().isNotEmpty)
                        Text('صاحب الحساب: \${account['account_holder']}', style: const TextStyle(color: Colors.white70)),
                      if ((account['branch_name'] ?? '').toString().isNotEmpty)
                        Text('الفرع: \${account['branch_name']}', style: const TextStyle(color: Colors.white70)),
                      if ((account['account_number'] ?? '').toString().isNotEmpty)
                        SelectableText('رقم الحساب: \${account['account_number']}', style: const TextStyle(color: Colors.white)),
                      if ((account['iban'] ?? '').toString().isNotEmpty)
                        SelectableText('IBAN: \${account['iban']}', style: const TextStyle(color: Colors.white)),
                      if ((account['account_details'] ?? '').toString().isNotEmpty)
                        Text(account['account_details'].toString(), style: const TextStyle(color: Colors.white70)),
                    ],
                  ),
                )),
              ],
            ),
          ),
          actions: [
            TextButton(
              onPressed: () => Navigator.pop(dialogContext, false),
              child: const Text('إلغاء'),
            ),
            ElevatedButton(
              onPressed: () => Navigator.pop(dialogContext, true),
              child: const Text('تم التحويل، اختيار الإيصال'),
            ),
          ],
        ),
      );
      if (continueToReceipt != true || !mounted) return;

      final picked = await ImagePicker().pickImage(
        source: ImageSource.gallery,
        imageQuality: 85,
        maxWidth: 1800,
      );
      if (picked == null) return;

      final extension = picked.name.toLowerCase().split('.').last;
      const allowed = {'jpg', 'jpeg', 'png', 'webp'};
      if (!allowed.contains(extension)) {
        throw Exception('صيغة الصورة غير مدعومة. اختر JPG أو PNG أو WEBP.');
      }
      final mime = extension == 'png'
          ? 'image/png'
          : extension == 'webp'
              ? 'image/webp'
              : 'image/jpeg';
      final bytes = await picked.readAsBytes();
      if (bytes.isEmpty || bytes.length > 5 * 1024 * 1024) {
        throw Exception('حجم صورة الإيصال يجب ألا يتجاوز 5 ميغابايت.');
      }

      final reservationId = reservation['id'].toString();
      final path = 'reservation_deposits/\${user.id}/$reservationId/\${DateTime.now().microsecondsSinceEpoch}.$extension';
      await client.storage.from('receipts').uploadBinary(
        path,
        bytes,
        fileOptions: FileOptions(contentType: mime, upsert: false),
      );

      try {
        await client.from('product_reservations').update({
          'deposit_status': 'submitted',
          'deposit_receipt_url': path,
          'deposit_review_note': null,
          'deposit_paid_at': null,
        }).eq('id', reservation['id']).eq('user_id', user.id);
      } catch (error) {
        await client.storage.from('receipts').remove([path]);
        rethrow;
      }

      await refreshRows();
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('تم إرسال إيصال العربون بنجاح. الحجز بانتظار مراجعة الإدارة.')),
      );
    } catch (error) {
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text('تعذر إرسال إيصال العربون: $error')),
      );
    }
  }

"""
if text.count(method_anchor) != 1:
    raise SystemExit("Reservation tracker method insertion point mismatch.")
text = text.replace(method_anchor, method + method_anchor, 1)

ui_anchor = "                  if ((row['customer_note'] ?? '').toString().trim().isNotEmpty)"
ui = r"""
                  if (((row['deposit_amount'] as num?)?.toDouble() ?? 0) > 0) ...[
                    const SizedBox(height: 10),
                    if ((row['deposit_status'] ?? 'pending') == 'pending' ||
                        (row['deposit_status'] ?? '') == 'rejected')
                      ElevatedButton.icon(
                        onPressed: () => _uploadDepositReceipt(row),
                        icon: const Icon(Icons.receipt_long_rounded),
                        label: Text((row['deposit_status'] ?? '') == 'rejected'
                            ? 'إعادة إرسال إيصال العربون'
                            : 'دفع العربون وإرفاق الإيصال'),
                      )
                    else
                      Text(
                        (row['deposit_status'] ?? '') == 'approved'
                            ? 'تم اعتماد العربون من الإدارة'
                            : 'تم استلام الإيصال — بانتظار مراجعة الإدارة',
                        style: const TextStyle(color: Color(0xFF38BDF8), fontWeight: FontWeight.bold),
                      ),
                    if ((row['deposit_review_note'] ?? '').toString().trim().isNotEmpty)
                      Text('ملاحظة مراجعة الإيصال: \${row['deposit_review_note']}',
                        style: const TextStyle(color: Color(0xFFFFD180))),
                  ],
"""
if text.count(ui_anchor) != 1:
    raise SystemExit("Reservation card deposit UI insertion point mismatch.")
text = text.replace(ui_anchor, ui + ui_anchor, 1)
account.write_text(text, encoding="utf-8")

manifest = pubspec.read_text(encoding="utf-8")
if not re.search(r"(?m)^  image_picker\s*:", manifest):
    deps = re.search(r"(?m)^dependencies:\s*$", manifest)
    if not deps:
        raise SystemExit("pubspec dependencies section not found.")
    insert_at = deps.end()
    manifest = manifest[:insert_at] + "\n  image_picker: ^1.2.1" + manifest[insert_at:]
    pubspec.write_text(manifest, encoding="utf-8")

verify = account.read_text(encoding="utf-8")
required = [
    "ImagePicker().pickImage",
    "from('bank_transfer_accounts')",
    "reservation_deposits/",
    "uploadBinary(",
    "'deposit_status': 'submitted'",
    "دفع العربون وإرفاق الإيصال",
]
missing = [needle for needle in required if needle not in verify]
if missing:
    raise SystemExit("Deposit UI verification failed: " + ", ".join(missing))
print("Reservation deposit payment, bank account display, receipt upload and review state verified.")
