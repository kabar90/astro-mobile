from pathlib import Path
import re

root = Path("astro_mobile")
cart = root / "lib/services/cart_service.dart"
screen = root / "lib/screens/cart_screen.dart"

for p in (cart, screen):
    if not p.is_file():
        raise SystemExit(f"Required source missing: {p}")

s = cart.read_text(encoding="utf-8")

# Preserve preorder state when a cart line is saved locally.
old = "'specifications': product!.specifications,"
new = "'specifications': product!.specifications,\n      'availability_type': product!.availabilityType,\n      'preorder_lead_time': product!.preorderLeadTime,"
if old not in s:
    raise SystemExit("Cart product persistence anchor missing")
if "'availability_type': product!.availabilityType" not in s:
    s = s.replace(old, new, 1)

# Defense in depth: no code path may put a preorder product into the purchase cart.
if "if (product.isPreorder) return;" not in s:
    pattern = re.compile(r"(\bvoid\s+add\s*\(\s*Product\s+product\b[^)]*\)\s*\{)")
    s2, count = pattern.subn(r"\1\n    if (product.isPreorder) return;", s, count=1)
    if count != 1:
        raise SystemExit("Could not identify CartService.add(Product...) to guard preorder products")
    s = s2

# Reconcile old cart snapshots against the live product availability.
if "Future<void> removePreorderProductsFromCart()" not in s:
    if "import 'package:supabase_flutter/supabase_flutter.dart';" not in s:
        s = s.replace("import 'package:shared_preferences/shared_preferences.dart';",
                      "import 'package:shared_preferences/shared_preferences.dart';\nimport 'package:supabase_flutter/supabase_flutter.dart';", 1)
    anchor = "  Future<void> _persist() async {"
    method = """  Future<void> removePreorderProductsFromCart() async {
    final ids = _items
        .where((line) => !line.isInquiryOption && line.product != null)
        .map((line) => int.tryParse(line.product!.id))
        .whereType<int>()
        .toSet()
        .toList();
    if (ids.isEmpty) return;
    try {
      final rows = await Supabase.instance.client
          .from('products')
          .select('id,availability_type')
          .inFilter('id', ids);
      final preorderIds = List<Map<String, dynamic>>.from(rows)
          .where((row) => (row['availability_type'] ?? 'in_stock').toString() == 'preorder')
          .map((row) => row['id'].toString())
          .toSet();
      if (preorderIds.isEmpty) return;
      _items.removeWhere((line) =>
          !line.isInquiryOption && line.product != null &&
          preorderIds.contains(line.product!.id));
      await _persist();
      notifyListeners();
    } catch (e) {
      debugPrint('ASTRO preorder cart reconciliation failed: $e');
    }
  }

"""
    if anchor not in s:
        raise SystemExit("Cart persistence insertion point missing")
    s = s.replace(anchor, method + anchor, 1)

cart.write_text(s, encoding="utf-8")

# Remove any stale preorder item from the purchase cart when the cart screen opens.
d = screen.read_text(encoding="utf-8")
if "removePreorderProductsFromCart()" not in d:
    match = re.search(r"(?m)^class\\s+(\\w+)\\s+extends\\s+State<CartScreen>\\s*\\{", d)
    if not match:
        raise SystemExit("Could not identify the CartScreen State class")
    class_anchor = match.group(0)
    class_name = match.group(1)
    init = class_anchor + """
  @override
  void initState() {
    super.initState();
    CartService.instance.removePreorderProductsFromCart();
  }
"""
    d = d.replace(class_anchor, init, 1)
screen.write_text(d, encoding="utf-8")

print("Preorder products are excluded from purchase cart; legacy cart snapshots are reconciled against Supabase.")
