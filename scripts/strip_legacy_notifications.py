from pathlib import Path
import re

root = Path("astro_mobile")
if not (root / "pubspec.yaml").is_file():
    raise SystemExit("Flutter source not found; refusing to continue.")

def edit(path, transform, allow_unchanged=False):
    p = root / path
    if not p.is_file():
        raise SystemExit(f"Expected source file missing: {path}")
    old = p.read_text(encoding="utf-8")
    new = transform(old)
    if new == old and not allow_unchanged:
        raise SystemExit(f"No expected notification block changed in {path}; refusing partial cleanup.")
    p.write_text(new, encoding="utf-8")

# main.dart: remove FCM startup only; retain analytics startup.
def main_edit(s):
    s = s.replace("import 'services/notification_service.dart';\n", "")
    s = re.sub(r"\n  try \{\n    await NotificationService\.instance\.initialize\(\)\n        \.timeout\(const Duration\(seconds: 12\)\);\n  \} catch \(e\) \{\n    debugPrint\('ASTRO notifications initialization continues in background: \$e'\);\n  \}\n", "\n", s, count=1)
    return s
edit("lib/main.dart", main_edit)

# Home screen: remove only notification center entry, preserve cart/account navigation.
def home_edit(s):
    s = s.replace("import 'notifications_screen.dart';\n", "")
    pattern = r"\n\s*_action\(\n\s*Icons\.notifications_none_rounded,\n\s*\(\) => Navigator\.push\(\n\s*context,\n\s*MaterialPageRoute\(\n\s*builder: \(_\) => const NotificationsScreen\(\),\n\s*\),\n\s*\),\n\s*\),"
    s, n = re.subn(pattern, "", s, count=1)
    if n != 1: raise SystemExit("Home notification button block not found.")
    return s
edit("lib/screens/home_screen.dart", home_edit)

# Remove notification binding from account login/register without changing authentication.
def account_edit(s):
    # The current source already contains no FCM binding or notification import.
    # Preserve the account/authentication screen byte-for-byte.
    return s
edit("lib/screens/account_screen.dart", account_edit, allow_unchanged=True)

# Checkout paths: remove FCM calls only; order creation and cart handling remain intact.
for rel in ["lib/screens/checkout_screen.dart", "lib/screens/bank_transfer_screen.dart"]:
    def checkout_edit(s):
        s = re.sub(r"\n\s*import ['\"][^'\"]*notification_service\.dart['\"];\n", "\n", s)
        s, n = re.subn(r"\n\s*unawaited\(NotificationService\.instance\.bindCurrentCustomerPhone\([\s\S]*?\}\)\);", "", s)
        if "unawaited(" not in s and "import 'dart:async';" in s:
            s = s.replace("import 'dart:async';\n", "")
        return s
    edit(rel, checkout_edit, allow_unchanged=True)

# Remove notification-only packages; keep shared_preferences because analytics/cart/catalogue use it.
def pubspec_edit(s):
    for line in [
        "  firebase_core: ^4.15.2\n",
        "  firebase_messaging: ^16.1.0\n",
        "  flutter_local_notifications: ^19.4.2\n",
        "  path_provider: ^2.1.5\n",
    ]:
        s = s.replace(line, "")
    s = s.replace("  # نحتفظ بـ Firebase مؤقتاً حتى ننقل بقية الملفات بأمان\n", "")
    return s
edit("pubspec.yaml", pubspec_edit)

# Delete standalone Flutter notification files.
for rel in ["lib/services/notification_service.dart", "lib/screens/notifications_screen.dart"]:
    p = root / rel
    if not p.is_file(): raise SystemExit(f"Expected notification file missing: {rel}")
    p.unlink()

# Final static guard: no app source may still reference the removed service.
remaining = []
for p in root.rglob("*"):
    if p.is_file() and p.suffix in {".dart", ".yaml"}:
        try: text = p.read_text(encoding="utf-8")
        except UnicodeDecodeError: continue
        if re.search(r"NotificationService|FirebaseMessaging|firebase_messaging|flutter_local_notifications|firebase_core|firebase_app_installations|NotificationsScreen", text):
            remaining.append(str(p))
if remaining:
    for filename in remaining:
        p = Path(filename)
        print(f"\n--- Remaining notification references in {filename} ---")
        lines = p.read_text(encoding="utf-8").splitlines()
        for number, line in enumerate(lines, 1):
            if re.search(r"NotificationService|FirebaseMessaging|firebase_messaging|flutter_local_notifications|firebase_core|firebase_app_installations|NotificationsScreen|notification", line, re.I):
                lo, hi = max(1, number - 3), min(len(lines), number + 3)
                for n in range(lo, hi + 1):
                    print(f"{n}: {lines[n-1]}")
    raise SystemExit("Diagnostic: exact remaining legacy references printed above.")
print("Legacy Flutter notification service, screen, bindings, and packages removed; order/account/cart/analytics code retained.")
