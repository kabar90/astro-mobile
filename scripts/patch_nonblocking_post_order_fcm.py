from pathlib import Path

root = Path("astro_mobile")
targets = [
    root / "lib/screens/checkout_screen.dart",
    root / "lib/screens/bank_transfer_screen.dart",
    root / "lib/screens/bundle_checkout_screen.dart",
]

old = "await NotificationService.instance.bindCurrentCustomerPhone("
new = "unawaited(NotificationService.instance.bindCurrentCustomerPhone("
changed = []

for path in targets:
    if not path.exists():
        continue
    source = path.read_text(encoding="utf-8")
    if old not in source:
        continue

    if "import 'dart:async';" not in source:
        source = "import 'dart:async';\n" + source

    source = source.replace(old, new)
    # Each former await call ends with );. Add a non-blocking error handler.
    # These are the only bindCurrentCustomerPhone invocations in these files.
    source = source.replace(
        "unawaited(NotificationService.instance.bindCurrentCustomerPhone(_phone.text.trim());",
        "unawaited(NotificationService.instance.bindCurrentCustomerPhone(_phone.text.trim()).catchError((error) {\n"
        "        debugPrint('ASTRO_FCM_POST_ORDER_BIND_ERROR: $error');\n"
        "      }));"
    )
    source = source.replace(
        "unawaited(NotificationService.instance.bindCurrentCustomerPhone(widget.customerPhone);",
        "unawaited(NotificationService.instance.bindCurrentCustomerPhone(widget.customerPhone).catchError((error) {\n"
        "        debugPrint('ASTRO_FCM_POST_ORDER_BIND_ERROR: $error');\n"
        "      }));"
    )
    source = source.replace(
        "unawaited(NotificationService.instance.bindCurrentCustomerPhone(phone.text.trim());",
        "unawaited(NotificationService.instance.bindCurrentCustomerPhone(phone.text.trim()).catchError((error) {\n"
        "        debugPrint('ASTRO_FCM_POST_ORDER_BIND_ERROR: $error');\n"
        "      }));"
    )

    if "await NotificationService.instance.bindCurrentCustomerPhone(" in source:
        raise SystemExit(f"Blocking post-order FCM await remains in {path}")
    if "unawaited(NotificationService.instance.bindCurrentCustomerPhone(" not in source:
        raise SystemExit(f"Non-blocking FCM registration missing in {path}")

    path.write_text(source, encoding="utf-8")
    changed.append(str(path))

if len(changed) != 3:
    raise SystemExit(f"Expected 3 order flows to be patched, found {len(changed)}: {changed}")

print("Verified: post-order FCM registration is non-blocking in cash, bank-transfer, and bundle checkout.")
print("Order success UI and cart cleanup no longer wait for Firebase token retrieval or Supabase FCM registration.")
