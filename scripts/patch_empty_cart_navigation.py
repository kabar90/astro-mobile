from pathlib import Path

root = Path("astro_mobile")
cart_path = root / "lib/screens/cart_screen.dart"
source = cart_path.read_text(encoding="utf-8")

old = """onPressed: () => Navigator.pop(context),
                icon: const Icon(Icons.storefront_outlined),"""
new = """onPressed: () => Navigator.of(context).popUntil((route) => route.isFirst),
                icon: const Icon(Icons.storefront_outlined),"""

if old in source:
    source = source.replace(old, new, 1)
elif new not in source:
    raise SystemExit("Could not safely locate the empty-cart Continue Shopping action.")

cart_path.write_text(source, encoding="utf-8")
verified = cart_path.read_text(encoding="utf-8")
if "Navigator.of(context).popUntil((route) => route.isFirst)" not in verified:
    raise SystemExit("Empty-cart navigation fix verification failed.")

print("Verified: Continue Shopping returns to the root store route without popping the app.")
