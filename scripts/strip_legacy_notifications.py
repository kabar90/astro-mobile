from pathlib import Path
import re

root = Path("astro_mobile")
if not (root / "pubspec.yaml").is_file():
    raise SystemExit("Flutter source not found; refusing to continue.")

def edit(path, transform):
    p = root / path
    if not p.is_file():
        raise SystemExit(f"Expected source file missing: {path}")
    old = p.read_text(encoding="utf-8")
    new = transform(old)
    if new == old:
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
    s = re.sub(r"\n\s*import ['\"][^'\"]*notification_service\.dart['\"];?\n", "\n", s)
    # Remove the FCM bind call itself, regardless of whether it is awaited or
    # wrapped in unawaited(). Keep the surrounding Supabase auth flow intact.
    token = "NotificationService.instance.bindCurrentCustomerPhone("
    count = 0
    while token in s:
        pos = s.index(token)
        line_start = s.rfind("\n", 0, pos) + 1
        prefix = s[line_start:pos]
        call_start = pos
        wrapper = "unawaited("
        if prefix.rstrip().endswith(wrapper):
            call_start = line_start + prefix.rfind(wrapper)
        elif prefix.rstrip().endswith("await "):
            call_start = line_start + prefix.rfind("await ")
        # Balance parentheses from the NotificationService call, then include
        # the optional unawaited wrapper and trailing semicolon.
        open_pos = s.index("(", pos)
        depth = 0
        close_pos = None
        for i in range(open_pos, len(s)):
            if s[i] == "(":
                depth += 1
            elif s[i] == ")":
                depth -= 1
                if depth == 0:
                    close_pos = i
                    break
        if close_pos is None:
            raise SystemExit("Unclosed account notification call.")
        finish = close_pos + 1
        if s[finish:finish+1] == ")":
            finish += 1
        if s[finish:finish+1] == ";":
            finish += 1
        s = s[:call_start] + s[finish:]
        count += 1
    if count != 1:
        raise SystemExit(f"Expected exactly one account FCM binding call, found {count}.")
    return s
edit("lib/screens/account_screen.dart", account_edit)

# Checkout paths: remove FCM calls only; order creation and cart handling remain intact.
for rel in ["lib/screens/checkout_screen.dart", "lib/screens/bank_transfer_screen.dart", "lib/screens/bundle_checkout_screen.dart"]:
    def checkout_edit(s):
        s = re.sub(r"\n\s*import ['\"][^'\"]*notification_service\.dart['\"];\n", "\n", s)
        s, n = re.subn(r"\n\s*unawaited\(NotificationService\.instance\.bindCurrentCustomerPhone\([\s\S]*?\}\)\);", "", s)
        if n < 1: raise SystemExit(f"No FCM post-checkout binding found in {rel}")
        if "unawaited(" not in s and "import 'dart:async';" in s:
            s = s.replace("import 'dart:async';\n", "")
        return s
    edit(rel, checkout_edit)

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
    raise SystemExit("Legacy notification references remain: " + ", ".join(remaining))
print("Legacy Flutter notification service, screen, bindings, and packages removed; order/account/cart/analytics code retained.")
