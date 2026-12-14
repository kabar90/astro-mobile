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
m=m.replace(anchor,anchor+"  final String availabilityType;\n  final String? preorderLeadTime;\n",1)
anchor="    this.allowPointsPayment = false,\n"
if m.count(anchor)!=1: raise SystemExit("Product constructor anchor mismatch.")
m=m.replace(anchor,anchor+"    this.availabilityType = 'in_stock',\n    this.preorderLeadTime,\n",1)
anchor="      allowPointsPayment: data['allow_points_payment'] == true,\n"
if m.count(anchor)!=1: raise SystemExit("Product.fromMap return anchor mismatch.")
m=m.replace(anchor,anchor+"      availabilityType: (data['availability_type'] ?? 'in_stock').toString(),\n      preorderLeadTime: (data['preorder_lead_time'] ?? '').toString().trim().isEmpty\n          ? null\n          : data['preorder_lead_time'].toString().trim(),\n",1)
anchor="  factory Product.fromMap(String id, Map<String, dynamic> data) {\n"
if m.count(anchor)!=1: raise SystemExit("Product factory anchor mismatch.")
m=m.replace(anchor,"  bool get isPreorder => availabilityType == 'preorder';\n\n"+anchor,1)

anchor="        'allow_points_payment': product.allowPointsPayment,\n"
if r.count(anchor)!=1: raise SystemExit("Product cache serialization anchor mismatch.")
r=r.replace(anchor,anchor+"        'availability_type': product.availabilityType,\n        'preorder_lead_time': product.preorderLeadTime,\n",1)
old="id,name,price,category,stock,image_url,is_active,colors,subcategory_id,reward_points,allow_points_payment"
if r.count(old)!=2: raise SystemExit(f"Expected two catalogue select lists, found {r.count(old)}.")
r=r.replace(old,old+",availability_type,preorder_lead_time")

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
