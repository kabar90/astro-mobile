from pathlib import Path
import re

detail = Path("astro_mobile/lib/screens/product_detail_screen.dart")
account = Path("astro_mobile/lib/screens/account_screen.dart")
pubspec = Path("astro_mobile/pubspec.yaml")
d = detail.read_text(encoding="utf-8")
a = account.read_text(encoding="utf-8")
p = pubspec.read_text(encoding="utf-8")

if "package:image_picker/image_picker.dart" not in d:
    anchor = "import 'package:supabase_flutter/supabase_flutter.dart';"
    if d.count(anchor) != 1:
        raise SystemExit("Supabase import anchor missing from product detail screen.")
    d = d.replace(anchor, anchor + "\nimport 'package:image_picker/image_picker.dart';", 1)

method = r"""
  Future<bool> _payReservationDeposit(Map<String, dynamic> reservation) async {
    final client = Supabase.instance.client;
    final user = client.auth.currentUser;
    if (user == null) throw Exception('انتهت جلسة الدخول. سجّل الدخول ثم أعد المحاولة.');
    final accounts = await client
        .from('bank_transfer_accounts')
        .select('bank_name,account_holder,branch_name,account_number,iban,account_details')
        .eq('is_active', true)
        .order('sort_order', ascending: true);
    if (!mounted) return false;
    if (accounts.isEmpty) {
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('لا توجد حسابات مصرفية مفعّلة. تواصل مع المتجر قبل الدفع.')),
      );
      return false;
    }
    final amount = (reservation['deposit_amount'] as num?)?.toDouble() ?? 0;
    final proceed = await showDialog<bool>(
      context: context,
      builder: (dialogContext) => AlertDialog(
        title: const Text('دفع عربون الحجز'),
        content: SingleChildScrollView(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            mainAxisSize: MainAxisSize.min,
            children: [
              Text('العربون المطلوب: \${amount.toStringAsFixed(2)} د.ل',
                style: const TextStyle(fontSize: 17, fontWeight: FontWeight.bold, color: Color(0xFF087EBD))),
              const SizedBox(height: 10),
              const Text('حوّل المبلغ إلى أحد الحسابات التالية، ثم أرفق صورة إيصال التحويل.'),
              const SizedBox(height: 10),
              ...accounts.map((account) => Container(
                margin: const EdgeInsets.only(bottom: 10),
                padding: const EdgeInsets.all(12),
                decoration: BoxDecoration(color: const Color(0xFF17264F), borderRadius: BorderRadius.circular(10)),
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
          TextButton(onPressed: () => Navigator.pop(dialogContext, false), child: const Text('لاحقاً')),
          ElevatedButton(onPressed: () => Navigator.pop(dialogContext, true), child: const Text('تم التحويل — إرفاق الإيصال')),
        ],
      ),
    );
    if (proceed != true || !mounted) return false;
    final picked = await ImagePicker().pickImage(
      source: ImageSource.gallery,
      imageQuality: 85,
      maxWidth: 1800,
    );
    if (picked == null) return false;
    final extension = picked.name.toLowerCase().split('.').last;
    const allowed = {'jpg', 'jpeg', 'png', 'webp'};
    if (!allowed.contains(extension)) throw Exception('اختر صورة JPG أو PNG أو WEBP.');
    final bytes = await picked.readAsBytes();
    if (bytes.isEmpty || bytes.length > 5 * 1024 * 1024) {
      throw Exception('حجم صورة الإيصال يجب ألا يتجاوز 5 ميغابايت.');
    }
    final mime = extension == 'png' ? 'image/png' : extension == 'webp' ? 'image/webp' : 'image/jpeg';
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
    return true;
  }

"""
method = method.replace(r"\${", "${")
if "_payReservationDeposit(Map<String, dynamic> reservation)" not in d:
    anchor = "  Future<void> _reserveProduct() async {"
    if d.count(anchor) != 1:
        raise SystemExit("Reservation method insertion anchor mismatch.")
    d = d.replace(anchor, method + anchor, 1)

pattern = re.compile(r"      await client\.from\('product_reservations'\)\.insert\(\{([\s\S]*?)\n      \}\);")
matches = list(pattern.finditer(d))
if len(matches) != 1:
    raise SystemExit(f"Expected one reservation insert call, found {len(matches)}.")
m = matches[0]
replacement = (
    "      final createdReservation = await client.from('product_reservations').insert({" +
    m.group(1) +
    "\n      }).select('id,deposit_amount').single();\n"
    "      final depositRequired = (createdReservation['deposit_amount'] as num?)?.toDouble() ?? 0;\n"
    "      var receiptSubmitted = false;\n"
    "      if (depositRequired > 0) {\n"
    "        receiptSubmitted = await _payReservationDeposit(createdReservation);\n"
    "      }\n"
)
d = d[:m.start()] + replacement + d[m.end():]

old = "const SnackBar(content: Text('تم إرسال طلب الحجز بنجاح، سنتواصل معك لتأكيده.'))"
new = "SnackBar(content: Text(receiptSubmitted ? 'تم إرسال الحجز وإيصال العربون. الحجز بانتظار مراجعة الإدارة.' : 'تم إنشاء الحجز. يجب دفع العربون وإرفاق الإيصال من قسم حجوزاتي لإكماله.'))"
if d.count(old) != 1:
    raise SystemExit("Reservation success message anchor mismatch.")
d = d.replace(old, new, 1)

a = a.replace(
    "deposit_amount,deposit_status,customer_note,admin_note,created_at,updated_at",
    "deposit_amount,deposit_status,deposit_review_note,customer_note,admin_note,created_at,updated_at"
)

detail.write_text(d, encoding="utf-8")
account.write_text(a, encoding="utf-8")
if not re.search(r"(?m)^  image_picker\s*:", p):
    dep = re.search(r"(?m)^dependencies:\s*$", p)
    if not dep:
        raise SystemExit("pubspec dependencies section missing.")
    p = p[:dep.end()] + "\n  image_picker: ^1.2.1" + p[dep.end():]
    pubspec.write_text(p, encoding="utf-8")

verify = detail.read_text(encoding="utf-8")
checks = [
    "_payReservationDeposit(createdReservation)",
    "from('bank_transfer_accounts')",
    "ImagePicker().pickImage",
    "reservation_deposits/",
    "'deposit_status': 'submitted'",
    "تم إرسال الحجز وإيصال العربون",
]
missing = [item for item in checks if item not in verify]
if missing:
    raise SystemExit("Immediate deposit payment verification failed: " + ", ".join(missing))
print("Immediate reservation deposit transfer and receipt upload flow verified.")
