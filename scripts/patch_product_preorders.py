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
    final product = widget.product;
    final nameController = TextEditingController();
    final phoneController = TextEditingController();
    final noteController = TextEditingController();
    final confirmed = await showDialog<bool>(
      context: context,
      builder: (dialogContext) => AlertDialog(
        title: const Text('حجز المنتج عند الطلب'),
        content: SingleChildScrollView(
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              Text(
                'المنتج: ${product.name}\nالسعر: ${product.price.toStringAsFixed(0)} د.ل\nالكمية: $selectedQuantity'
                '${product.preorderLeadTime == null ? '' : '\nمدة التوفير المتوقعة: ${product.preorderLeadTime}'}',
                textAlign: TextAlign.right,
              ),
              const SizedBox(height: 14),
              TextField(controller: nameController, textInputAction: TextInputAction.next,
                decoration: const InputDecoration(labelText: 'الاسم')),
              TextField(controller: phoneController, keyboardType: TextInputType.phone,
                textInputAction: TextInputAction.next,
                decoration: const InputDecoration(labelText: 'رقم الهاتف')),
              TextField(controller: noteController, maxLines: 2,
                decoration: const InputDecoration(labelText: 'ملاحظة (اختياري)')),
            ],
          ),
        ),
        actions: [
          TextButton(onPressed: () => Navigator.pop(dialogContext, false),
            child: const Text('إلغاء')),
          ElevatedButton(onPressed: () => Navigator.pop(dialogContext, true),
            child: const Text('تأكيد الحجز')),
        ],
      ),
    );
    if (confirmed != true) {
      nameController.dispose(); phoneController.dispose(); noteController.dispose();
      return;
    }
    final customerName=nameController.text.trim();
    final customerPhone=phoneController.text.trim();
    final customerNote=noteController.text.trim();
    nameController.dispose(); phoneController.dispose(); noteController.dispose();
    if (customerName.isEmpty || customerPhone.isEmpty) {
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('يرجى إدخال الاسم ورقم الهاتف لإتمام الحجز')));
      return;
    }
    final productId=int.tryParse(product.id);
    if (productId==null) {
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('تعذر تحديد المنتج. حاول مرة أخرى.')));
      return;
    }
    try {
      final userId=Supabase.instance.client.auth.currentUser?.id;
      await Supabase.instance.client.from('product_reservations').insert({
        'product_id': productId,
        if (userId != null) 'user_id': userId,
        'customer_name': customerName,
        'customer_phone': customerPhone,
        'quantity': selectedQuantity,
        if (customerNote.isNotEmpty) 'customer_note': customerNote,
      });
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('تم إرسال طلب الحجز بنجاح، سنتواصل معك لتأكيده.')));
    } catch (error) {
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text('تعذر إرسال الحجز: $error')));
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
grid_badge = """                    Positioned(
                      top: 9,
                      right: 9,
                      child: Container(
                        padding: const EdgeInsets.symmetric(
                          horizontal: 9,
                          vertical: 5,
                        ),
                        decoration: BoxDecoration(
                          color: const Color(0xFFE6F4FF),
                          borderRadius: BorderRadius.circular(20),
                        ),
                        child: Text(
                          p.category,
                          style: const TextStyle(
                            fontSize: 10,
                            color: astroNavy,
                            fontWeight: FontWeight.bold,
                          ),
                        ),
                      ),
                    ),
"""
if h.count(grid_badge) != 1:
    raise SystemExit("Standard grid category badge anchor mismatch.")
h = h.replace(grid_badge, grid_badge + """                    if (p.isPreorder)
                      Positioned(
                        top: 9,
                        left: 9,
                        child: Container(
                          padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 5),
                          decoration: BoxDecoration(
                            color: const Color(0xFFFFF1D6),
                            borderRadius: BorderRadius.circular(18),
                          ),
                          child: const Text('حجز مسبق',
                            style: TextStyle(color: Color(0xFF8A5A00), fontSize: 9, fontWeight: FontWeight.w900)),
                        ),
                      ),
""", 1)

old = """                              if (p.colors.isNotEmpty) {
                                Navigator.push(
"""
if h.count(old) != 1:
    raise SystemExit("Grid quick-add navigation anchor mismatch.")
h = h.replace(old, """                              if (p.isPreorder || p.colors.isNotEmpty) {
                                Navigator.push(
""", 1)
old = """                              child: Icon(Icons.shopping_cart_outlined, color: Colors.white, size: 17),
"""
if h.count(old) != 1:
    raise SystemExit("Grid quick-add icon anchor mismatch.")
h = h.replace(old, """                              child: Icon(p.isPreorder ? Icons.bookmark_add_rounded : Icons.shopping_cart_outlined, color: Colors.white, size: 17),
""", 1)

model.write_text(m,encoding="utf-8"); repository.write_text(r,encoding="utf-8")
detail.write_text(d,encoding="utf-8"); home.write_text(h,encoding="utf-8")
print("Preorder model, catalogue fields, reservation form, and customer UI patched.")
