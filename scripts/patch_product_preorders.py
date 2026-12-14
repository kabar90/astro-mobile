# Rebuild trigger: ensure the latest preorder reservation UI is included in the customer APK.
from pathlib import Path

model = Path("astro_mobile/lib/models/product.dart")
repository = Path("astro_mobile/lib/services/product_repository.dart")
detail = Path("astro_mobile/lib/screens/product_detail_screen.dart")
home = Path("astro_mobile/lib/screens/home_screen.dart")
for path in (model, repository, detail, home):
    if not path.is_file():
        raise SystemExit(f"Required source file missing: {path}")
m=model.read_text(encoding="utf-8"); r=repository.read_text(encoding="utf-8")
d=detail.read_text(encoding="utf-8"); h=home.read_text(encoding="utf-8")

anchor="  final bool allowPointsPayment;\n"
if m.count(anchor)!=1: raise SystemExit("Product model fields anchor mismatch.")
m=m.replace(anchor,anchor+"  final String availabilityType;\n  final String? preorderLeadTime;\n  final double reservationDepositAmount;\n",1)
anchor="    this.allowPointsPayment = false,\n"
if m.count(anchor)!=1: raise SystemExit("Product constructor anchor mismatch.")
m=m.replace(anchor,anchor+"    this.availabilityType = 'in_stock',\n    this.preorderLeadTime,\n    this.reservationDepositAmount = 0,\n",1)
anchor="      allowPointsPayment: data['allow_points_payment'] == true,\n"
if m.count(anchor)!=1: raise SystemExit("Product.fromMap return anchor mismatch.")
m=m.replace(anchor,anchor+"      availabilityType: (data['availability_type'] ?? 'in_stock').toString(),\n      preorderLeadTime: (data['preorder_lead_time'] ?? '').toString().trim().isEmpty\n          ? null\n          : data['preorder_lead_time'].toString().trim(),\n      reservationDepositAmount: (data['reservation_deposit_amount'] as num?)?.toDouble() ?? 0,\n",1)
anchor="  factory Product.fromMap(String id, Map<String, dynamic> data) {\n"
if m.count(anchor)!=1: raise SystemExit("Product factory anchor mismatch.")
m=m.replace(anchor,"  bool get isPreorder => availabilityType == 'preorder';\n\n"+anchor,1)

anchor="        'allow_points_payment': product.allowPointsPayment,\n"
if r.count(anchor)!=1: raise SystemExit("Product cache serialization anchor mismatch.")
r=r.replace(anchor,anchor+"        'availability_type': product.availabilityType,\n        'preorder_lead_time': product.preorderLeadTime,\n        'reservation_deposit_amount': product.reservationDepositAmount,\n",1)
old="id,name,price,category,stock,image_url,is_active,colors,subcategory_id,reward_points,allow_points_payment"
if r.count(old)!=2: raise SystemExit(f"Expected two catalogue select lists, found {r.count(old)}.")
r=r.replace(old,old+",availability_type,preorder_lead_time,reservation_deposit_amount")

imp="import 'package:flutter/material.dart';"
if d.count(imp)!=1: raise SystemExit("Detail screen import mismatch.")
d=d.replace(imp,imp+"\nimport 'package:supabase_flutter/supabase_flutter.dart';",1)
anchor="  void _addToCart() {\n    final product = widget.product;\n"
if d.count(anchor)!=1: raise SystemExit("Add-to-cart method anchor mismatch.")
d=d.replace(anchor,anchor+"    if (product.isPreorder) return;\n",1)

reserve = r"""
  Future<void> _reserveProduct() async {
    // The screen state receives the product through its widget constructor.
    // Keep a local reference so the reservation dialog uses the same product
    // instance as the detail page without relying on a nonexistent state getter.
    final product = widget.product;
    final client = Supabase.instance.client;
    final user = client.auth.currentUser;
    if (user == null) {
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('للحجز يجب تسجيل الدخول إلى حسابك أولاً.')),
      );
      return;
    }

    final metadata = user.userMetadata ?? const <String, dynamic>{};
    final customerName = (metadata['full_name'] ??
            metadata['name'] ??
            metadata['display_name'] ??
            '')
        .toString()
        .trim();
    final customerPhone = (metadata['phone'] ??
            user.phone ??
            '')
        .toString()
        .trim();
    if (customerName.isEmpty || customerPhone.isEmpty) {
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('بيانات حسابك ناقصة. حدّث الاسم ورقم الهاتف في حسابك ثم أعد الحجز.')),
      );
      return;
    }

    final noteController = TextEditingController();
    final confirmed = await showDialog<bool>(
      context: context,
      builder: (dialogContext) => AlertDialog(
        title: const Text('تأكيد حجز المنتج'),
        content: SingleChildScrollView(
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Text(
                'المنتج: ${product.name}\\nالسعر: ${product.price.toStringAsFixed(0)} د.ل\\nالكمية: $selectedQuantity'
                '${product.preorderLeadTime == null ? '' : '\\nمدة التوفير المتوقعة: ${product.preorderLeadTime}'}',
                textAlign: TextAlign.right,
              ),
              if (product.reservationDepositAmount > 0) ...[
                const SizedBox(height: 10),
                Text('العربون المطلوب: ${(product.reservationDepositAmount * selectedQuantity).toStringAsFixed(2)} د.ل',
                  style: const TextStyle(fontWeight: FontWeight.bold, color: Color(0xFF087EBD))),
                Text('المتبقي عند الاستلام: ${((product.price - product.reservationDepositAmount) * selectedQuantity).toStringAsFixed(2)} د.ل',
                  style: const TextStyle(fontWeight: FontWeight.bold)),
                const Text('سيتم تأكيد الحجز بعد دفع العربون ومراجعة الإيصال من الإدارة.',
                  style: TextStyle(fontSize: 12)),
              ],
              const SizedBox(height: 12),
              Text('الاسم: $customerName'),
              Text('رقم الهاتف: $customerPhone'),
              const SizedBox(height: 12),
              TextField(
                controller: noteController,
                maxLines: 2,
                decoration: const InputDecoration(labelText: 'ملاحظة (اختياري)'),
              ),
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
            child: const Text('تأكيد الحجز'),
          ),
        ],
      ),
    );
    if (confirmed != true) {
      noteController.dispose();
      return;
    }
    final customerNote = noteController.text.trim();
    noteController.dispose();

    final productId = int.tryParse(product.id);
    if (productId == null) {
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('تعذر تحديد المنتج. حاول مرة أخرى.')),
      );
      return;
    }
    try {
      await client.from('product_reservations').insert({
        'product_id': productId,
        'user_id': user.id,
        'customer_name': customerName,
        'customer_phone': customerPhone,
        'quantity': selectedQuantity,
        if (customerNote.isNotEmpty) 'customer_note': customerNote,
      });
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('تم إرسال طلب الحجز بنجاح، سنتواصل معك لتأكيده.')),
      );
    } catch (error) {
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text('تعذر إرسال الحجز: $error')),
      );
    }
  }

"""
anchor="  void _changeImage(int delta) {\n"
if d.count(anchor)!=1: raise SystemExit("Reservation method insertion point mismatch.")
d=d.replace(anchor,reserve+anchor,1)

anchor="    final hasStock = product.stockQuantity != null;\n"
if d.count(anchor)!=1: raise SystemExit("Product detail stock flag mismatch.")
d=d.replace(anchor,"    final hasStock = product.stockQuantity != null && !product.isPreorder;\n",1)
anchor="                if (hasStock)\n                  Row(\n"
if d.count(anchor)!=1: raise SystemExit("Product detail stock display mismatch.")
d=d.replace(anchor,"                if (product.isPreorder)\n                  const Text('متاح للحجز المسبق', style: TextStyle(color: Color(0xFF8A5A00), fontSize: 12, fontWeight: FontWeight.w900))\n                else if (hasStock)\n                  Row(\n",1)
anchor="    final maximum = product.stockQuantity;\n"
if d.count(anchor)!=1: raise SystemExit("Quantity maximum mismatch.")
d=d.replace(anchor,"    final maximum = product.isPreorder ? 99 : product.stockQuantity;\n",1)
anchor="""            onPressed: product.stockQuantity == 0 ? null : _addToCart,
            icon: const Icon(Icons.add_shopping_cart_rounded, size: 22),
            label: const Text(
              'أضف إلى السلة',
"""
if d.count(anchor)!=1: raise SystemExit("Bottom action mismatch.")
d=d.replace(anchor,"""            onPressed: product.isPreorder
                ? _reserveProduct
                : (product.stockQuantity == 0 ? null : _addToCart),
            icon: Icon(product.isPreorder ? Icons.bookmark_add_rounded : Icons.add_shopping_cart_rounded, size: 22),
            label: Text(
              product.isPreorder ? 'احجز المنتج الآن' : 'أضف إلى السلة',
""",1)

anchor="                      if (badge != null)\n                        Positioned(\n"
if h.count(anchor)!=1: raise SystemExit("Home badge anchor mismatch.")
h=h.replace(anchor,"                      if (badge != null || p.isPreorder)\n                        Positioned(\n",1)
anchor="                              badge,\n"
if h.count(anchor)!=1: raise SystemExit("Home badge label mismatch.")
h=h.replace(anchor,"                              p.isPreorder ? 'حجز مسبق' : badge!,\n",1)


# The standard grid product card also labels preorder items and must not quick-add them.
# The standard grid's category badge is intentionally kept compact by the
# preceding layout patches. Reuse that badge for preorder labeling instead of
# depending on an obsolete full-widget anchor.
old = """                        child: Text(
                          p.category,
                          style: const TextStyle(
"""
new = """                        child: Text(
                          p.isPreorder ? 'حجز مسبق' : p.category,
                          style: const TextStyle(
"""
if h.count(old) != 1:
    raise SystemExit(f"Standard grid category label anchor mismatch: {h.count(old)}")
h = h.replace(old, new, 1)

# Keep preorder products out of quick-add and route them to their detail screen.
old = """                              if (p.colors.isNotEmpty) {
                                Navigator.push(
"""
if h.count(old) != 1:
    raise SystemExit(f"Grid quick-add navigation anchor mismatch: {h.count(old)}")
h = h.replace(old, """                              if (p.isPreorder || p.colors.isNotEmpty) {
                                Navigator.push(
""", 1)
old = """                              child: Icon(Icons.shopping_cart_outlined, color: Colors.white, size: 17),
"""
if h.count(old) != 1:
    raise SystemExit(f"Grid quick-add icon anchor mismatch: {h.count(old)}")
h = h.replace(old, """                              child: Icon(p.isPreorder ? Icons.bookmark_add_rounded : Icons.shopping_cart_outlined, color: Colors.white, size: 17),
""", 1)

# The quick-action icon now depends on product data, so its SizedBox cannot
# remain const. Remove const only from this exact icon container.
old = """                            child: const SizedBox(
                              width: 32,
                              height: 30,
                              child: Icon(p.isPreorder ? Icons.bookmark_add_rounded : Icons.shopping_cart_outlined, color: Colors.white, size: 17),
"""
new = """                            child: SizedBox(
                              width: 32,
                              height: 30,
                              child: Icon(p.isPreorder ? Icons.bookmark_add_rounded : Icons.shopping_cart_outlined, color: Colors.white, size: 17),
"""
if h.count(old) != 1:
    raise SystemExit(f"Dynamic preorder icon const-container anchor mismatch: {h.count(old)}")
h = h.replace(old, new, 1)

# Persist every modified Flutter source file. Without these writes the patch
# only changed in-memory strings and the release workflow continued unchanged.
model.write_text(m, encoding="utf-8")
repository.write_text(r, encoding="utf-8")
detail.write_text(d, encoding="utf-8")
home.write_text(h, encoding="utf-8")

print("Preorder model, catalogue fields, reservation form, and customer UI patched and saved.")


# Customer reservation tracker: private to the authenticated account.
screen = r'''
class AstroCustomerReservationsScreen extends StatefulWidget {
  const AstroCustomerReservationsScreen({super.key});
  @override
  State<AstroCustomerReservationsScreen> createState() => _AstroCustomerReservationsScreenState();
}

class _AstroCustomerReservationsScreenState extends State<AstroCustomerReservationsScreen> {
  static const Color bg = Color(0xFF050B20);
  static const Color surface = Color(0xFF0D1940);
  static const Color accent = Color(0xFF38BDF8);
  late Future<List<Map<String, dynamic>>> future;

  @override
  void initState() {
    super.initState();
    future = loadRows();
  }

  Future<List<Map<String, dynamic>>> loadRows() async {
    final user = Supabase.instance.client.auth.currentUser;
    if (user == null) return <Map<String, dynamic>>[];
    final rows = await Supabase.instance.client
        .from('product_reservations')
        .select('id,product_name,quantity,unit_price,status,deposit_amount,deposit_status,customer_note,admin_note,created_at,updated_at')
        .eq('user_id', user.id)
        .order('created_at', ascending: false)
        .limit(100);
    return List<Map<String, dynamic>>.from(rows);
  }

  Future<void> refreshRows() async {
    final next = loadRows();
    setState(() => future = next);
    await next;
  }

  String statusText(String value) {
    const labels = {
      'new': 'قيد المراجعة',
      'confirmed': 'تم تأكيد الحجز',
      'arrived': 'وصل المنتج إلى المحل',
      'completed': 'اكتمل الحجز',
      'cancelled': 'تم إلغاء الحجز',
    };
    return labels[value] ?? 'تحت التحديث';
  }

  Color statusColor(String value) {
    if (value == 'completed') return const Color(0xFF4ADE80);
    if (value == 'cancelled') return const Color(0xFFF87171);
    if (value == 'confirmed' || value == 'arrived') return accent;
    return const Color(0xFFFBBF24);
  }

  String dateText(dynamic value) {
    final d = DateTime.tryParse(value?.toString() ?? '')?.toLocal();
    if (d == null) return '—';
    String two(int n) => n.toString().padLeft(2, '0');
    return two(d.day) + '/' + two(d.month) + '/' + d.year.toString() +
        '  ' + two(d.hour) + ':' + two(d.minute);
  }

  @override
  Widget build(BuildContext context) => Scaffold(
    backgroundColor: bg,
    appBar: AppBar(
      title: const Text('حجوزاتي'),
      backgroundColor: bg,
      foregroundColor: Colors.white,
      actions: [IconButton(onPressed: refreshRows, icon: const Icon(Icons.refresh_rounded))],
    ),
    body: FutureBuilder<List<Map<String, dynamic>>>(
      future: future,
      builder: (context, snap) {
        if (snap.connectionState == ConnectionState.waiting) {
          return const Center(child: CircularProgressIndicator(color: accent));
        }
        if (snap.hasError) {
          return Center(child: Column(mainAxisSize: MainAxisSize.min, children: [
            const Text('تعذر تحميل حجوزاتك', style: TextStyle(color: Colors.white)),
            ElevatedButton(onPressed: refreshRows, child: const Text('إعادة المحاولة')),
          ]));
        }
        final rows = snap.data ?? <Map<String, dynamic>>[];
        if (rows.isEmpty) {
          return RefreshIndicator(
            onRefresh: refreshRows,
            child: ListView(physics: const AlwaysScrollableScrollPhysics(), children: const [
              SizedBox(height: 190),
              Icon(Icons.bookmark_border_rounded, color: accent, size: 70),
              SizedBox(height: 18),
              Center(child: Text('لا توجد حجوزات حتى الآن', style: TextStyle(color: Colors.white, fontSize: 18))),
              SizedBox(height: 10),
              Center(child: Text('ستظهر حجوزاتك هنا بعد إرسالها', style: TextStyle(color: Colors.white60))),
            ]),
          );
        }
        return RefreshIndicator(
          onRefresh: refreshRows,
          child: ListView.separated(
            physics: const AlwaysScrollableScrollPhysics(),
            padding: const EdgeInsets.all(16),
            itemCount: rows.length,
            separatorBuilder: (_, __) => const SizedBox(height: 12),
            itemBuilder: (context, i) {
              final row = rows[i];
              final state = (row['status'] ?? 'new').toString();
              final color = statusColor(state);
              final price = (row['unit_price'] as num?)?.toDouble() ?? 0;
              return Container(
                padding: const EdgeInsets.all(16),
                decoration: BoxDecoration(
                  color: surface,
                  borderRadius: BorderRadius.circular(16),
                  border: Border.all(color: color.withOpacity(.45)),
                ),
                child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
                  Row(children: [
                    const Icon(Icons.bookmark_added_outlined, color: accent),
                    const SizedBox(width: 8),
                    Expanded(child: Text('حجز رقم ' + row['id'].toString(),
                      style: const TextStyle(color: Colors.white, fontWeight: FontWeight.bold))),
                    Text(statusText(state), style: TextStyle(color: color, fontWeight: FontWeight.bold)),
                  ]),
                  const SizedBox(height: 12),
                  Text((row['product_name'] ?? 'منتج').toString(),
                    style: const TextStyle(color: Colors.white, fontSize: 16, fontWeight: FontWeight.bold)),
                  const SizedBox(height: 8),
                  Text('الكمية: ' + (row['quantity'] ?? 1).toString(), style: const TextStyle(color: Colors.white70)),
                  Text('السعر وقت الحجز: ' + price.toStringAsFixed(2) + ' د.ل',
                    style: const TextStyle(color: Colors.white70)),
                  if (((row['deposit_amount'] as num?)?.toDouble() ?? 0) > 0) ...[
                    Text('العربون المطلوب: ' + ((row['deposit_amount'] as num).toDouble()).toStringAsFixed(2) + ' د.ل',
                      style: const TextStyle(color: Color(0xFF38BDF8), fontWeight: FontWeight.bold)),
                    Text('حالة العربون: ' + ((row['deposit_status'] ?? 'pending') == 'approved' ? 'تم قبول العربون' : (row['deposit_status'] ?? 'pending') == 'submitted' ? 'الإيصال قيد المراجعة' : (row['deposit_status'] ?? 'pending') == 'rejected' ? 'العربون مرفوض' : 'بانتظار دفع العربون'),
                      style: const TextStyle(color: Colors.white70)),
                  ],
                  if ((row['customer_note'] ?? '').toString().trim().isNotEmpty)
                    Text('ملاحظتك: ' + row['customer_note'].toString(), style: const TextStyle(color: Colors.white70)),
                  if ((row['admin_note'] ?? '').toString().trim().isNotEmpty) ...[
                    const SizedBox(height: 8),
                    Container(
                      padding: const EdgeInsets.all(10),
                      decoration: BoxDecoration(
                        color: const Color(0xFF17264F),
                        borderRadius: BorderRadius.circular(10),
                        border: Border.all(color: color.withOpacity(.35)),
                      ),
                      child: Text('ملاحظة المتجر: ' + row['admin_note'].toString(),
                        style: const TextStyle(color: Colors.white, height: 1.5)),
                    ),
                  ],
                  const SizedBox(height: 8),
                  Text('تاريخ الحجز: ' + dateText(row['created_at']), style: const TextStyle(color: Colors.white54, fontSize: 12)),
                  Text('آخر تحديث: ' + dateText(row['updated_at']), style: const TextStyle(color: Colors.white54, fontSize: 12)),
                ]),
              );
            },
          ),
        );
      },
    ),
  );
}
'''
account = Path("astro_mobile/lib/screens/account_screen.dart")
a = account.read_text(encoding="utf-8")
action_anchor = """        const SizedBox(height: 16),
        _buildRewardsSection(user),"""
action_replacement = """        const SizedBox(height: 12),
        _quickAccountAction(
          icon: Icons.bookmark_added_rounded,
          title: 'حجوزاتي',
          subtitle: 'تابع حالة حجوزات المنتجات',
          onTap: () => Navigator.push(
            context,
            MaterialPageRoute(builder: (_) => const AstroCustomerReservationsScreen()),
          ),
        ),
        const SizedBox(height: 16),
        _buildRewardsSection(user),"""
if a.count(action_anchor) != 1:
    raise SystemExit("Account profile insertion point mismatch.")
a = a.replace(action_anchor, action_replacement, 1)
a = a.rstrip() + "\n\n" + screen
account.write_text(a, encoding="utf-8")

verify = account.read_text(encoding="utf-8")
if "title: 'حجوزاتي'" not in verify or "class AstroCustomerReservationsScreen" not in verify:
    raise SystemExit("Account reservation tracker verification failed.")
print("Customer reservation tracker installed inside the Account page.")
