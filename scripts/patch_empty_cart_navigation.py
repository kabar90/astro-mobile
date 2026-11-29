from pathlib import Path

root = Path("astro_mobile")
cart_path = root / "lib/screens/cart_screen.dart"
home_path = root / "lib/screens/home_screen.dart"

cart = cart_path.read_text(encoding="utf-8")
old_decl = """class CartScreen extends StatelessWidget {
  const CartScreen({super.key});
"""
new_decl = """class CartScreen extends StatelessWidget {
  final VoidCallback? onContinueShopping;

  const CartScreen({super.key, this.onContinueShopping});
"""
if old_decl in cart:
    cart = cart.replace(old_decl, new_decl, 1)
elif "final VoidCallback? onContinueShopping;" not in cart:
    raise SystemExit("Could not safely add the cart return callback.")

old_action = "onPressed: () => Navigator.pop(context),\n                icon: const Icon(Icons.storefront_outlined),"
old_root_action = "onPressed: () => Navigator.of(context).popUntil((route) => route.isFirst),\n                icon: const Icon(Icons.storefront_outlined),"
new_action = "onPressed: onContinueShopping ?? () => Navigator.of(context).popUntil((route) => route.isFirst),\n                icon: const Icon(Icons.storefront_outlined),"
if old_action in cart:
    cart = cart.replace(old_action, new_action, 1)
elif old_root_action in cart:
    cart = cart.replace(old_root_action, new_action, 1)
elif new_action not in cart:
    raise SystemExit("Could not safely locate the empty-cart Continue Shopping action.")
cart_path.write_text(cart, encoding="utf-8")

home = home_path.read_text(encoding="utf-8")
old_home = """: nav == 2
                      ? const CartScreen()"""
new_home = """: nav == 2
                      ? CartScreen(onContinueShopping: () => setState(() => nav = 0))"""
if old_home in home:
    home = home.replace(old_home, new_home, 1)
elif new_home not in home:
    raise SystemExit("Could not safely locate the embedded cart tab in HomeScreen.")
home_path.write_text(home, encoding="utf-8")

cart_check = cart_path.read_text(encoding="utf-8")
home_check = home_path.read_text(encoding="utf-8")
if "final VoidCallback? onContinueShopping;" not in cart_check:
    raise SystemExit("Cart callback declaration verification failed.")
if "onPressed: onContinueShopping ??" not in cart_check:
    raise SystemExit("Cart action callback verification failed.")
if "CartScreen(onContinueShopping: () => setState(() => nav = 0))" not in home_check:
    raise SystemExit("Embedded cart tab callback verification failed.")

print("Verified: embedded cart tab switches HomeScreen to the store tab; pushed cart page returns to its root route.")
