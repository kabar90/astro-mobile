from pathlib import Path
import re

root = Path("astro_mobile")
if not (root / "pubspec.yaml").is_file():
    raise SystemExit("Flutter source not found; refusing to continue.")

changed = []
removed = []

# Remove any late-generated references left after the feature patch sequence.
for path in root.rglob("*.dart"):
    source = path.read_text(encoding="utf-8")
    updated = re.sub(
        r"(?m)^\s*import\s+['\"][^'\"]*(?:notification_service|notifications_screen)\.dart['\"];\s*\n",
        "",
        source,
    )
    updated = re.sub(
        r"(?m)^\s*(?:await\s+)?NotificationService\.instance\.[^;]*;\s*\n?",
        "",
        updated,
    )
    if updated != source:
        path.write_text(updated, encoding="utf-8")
        changed.append(str(path.relative_to(root)))

# Remove legacy implementation/configuration and its dedicated documentation.
legacy_files = [
    "lib/services/notification_service.dart",
    "lib/screens/notifications_screen.dart",
    "lib/firebase_options.dart",
    "NOTIFICATIONS_README_AR.txt",
    "android/app/google-services.json",
    "ios/Runner/GoogleService-Info.plist",
]
for rel in legacy_files:
    path = root / rel
    if path.is_file():
        path.unlink()
        removed.append(rel)

# Remove stale historical statements that claim the retired notification system is still part of the app.
doc_replacements = {
    " الإشعارات دون تعديل ملفاتها": " دون تعديل ملفاتها",
    " أو الإشعارات.": ".",
    " أو اختبار الإشعارات على الهاتف": "",
    " أو الإشعارات": "",
    " والإشعارات": "",
    "والإشعارات": "",
}
for path in root.rglob("*.txt"):
    try:
        source = path.read_text(encoding="utf-8")
    except UnicodeDecodeError:
        continue
    updated = source
    for old, new in doc_replacements.items():
        updated = updated.replace(old, new)
    if updated != source:
        path.write_text(updated, encoding="utf-8")
        changed.append(str(path.relative_to(root)))

# Final source-level guard: no old FCM implementation, config, or backend binding may survive.
blocked = re.compile(
    r"NotificationService|NotificationsScreen|FirebaseMessaging|firebase_core|"
    r"firebase_messaging|flutter_local_notifications|firebase_app_installations|"
    r"notification_service\.dart|notifications_screen\.dart|google-services\.json|"
    r"GoogleService-Info\.plist|firebase_options\.dart|fcm-send|fcm-notifications|"
    r"astro_device_tokens|astro_admin_device_tokens|astro_notification_history|"
    r"send_promo_notification|notify_new_order_admin|notify_order_status_change|"
    r"notify_new_product_inquiry_admin|notify_new_service_inquiry|"
    r"notify_service_inquiry_answered|notify_service_payment_submitted",
    re.IGNORECASE,
)
scan_ext = {".dart", ".yaml", ".yml", ".gradle", ".kts", ".xml", ".json", ".js", ".ts", ".plist", ".properties", ".txt"}
remaining = []
for path in root.rglob("*"):
    if not path.is_file() or path.suffix.lower() not in scan_ext:
        continue
    try:
        content = path.read_text(encoding="utf-8")
    except (UnicodeDecodeError, OSError):
        continue
    if blocked.search(content):
        remaining.append(str(path.relative_to(root)))

if remaining:
    raise SystemExit("Legacy notification references remain: " + ", ".join(remaining))

print("Legacy notification implementation, platform config, and obsolete documentation removed.")
print("Removed: " + (", ".join(removed) if removed else "none"))
print("Updated: " + (", ".join(sorted(set(changed))) if changed else "none"))
print("Final source scan passed: no legacy FCM code/config/backend bindings remain.")
