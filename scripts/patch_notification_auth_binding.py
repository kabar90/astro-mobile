from pathlib import Path
import shutil

root = Path("astro_mobile")
service_source = Path("scripts/notification_service.dart")
service_target = root / "lib/services/notification_service.dart"
account = root / "lib/screens/account_screen.dart"

if not service_source.is_file():
    raise SystemExit("Missing rebuilt FCM service source: scripts/notification_service.dart")
if not account.is_file():
    raise SystemExit("Missing account_screen.dart")

service_target.parent.mkdir(parents=True, exist_ok=True)
shutil.copyfile(service_source, service_target)

text = account.read_text(encoding="utf-8")
import_line = "import '../services/notification_service.dart';"
if import_line not in text:
    anchor = "import '../main.dart';"
    if anchor not in text:
        raise SystemExit("Account screen import anchor not found")
    text = text.replace(anchor, anchor + "\n" + import_line, 1)

registration = """      // Read the phone from the authenticated Supabase user. In login mode
      // the phone TextField is hidden, so _normalizedPhone() would return
      // only +218 and cause the Edge Function to reject device registration.
      final authenticatedPhone =
          _db.auth.currentUser?.userMetadata?['phone']?.toString().trim();
      final phoneForFcm = (authenticatedPhone != null &&
              authenticatedPhone.isNotEmpty)
          ? authenticatedPhone
          : (_isRegister ? _normalizedPhone() : '');
      if (phoneForFcm.isNotEmpty) {
        unawaited(
          NotificationService.instance
              .bindCurrentCustomerPhone(phoneForFcm)
              .catchError((error) {
            debugPrint('ASTRO_FCM_ACCOUNT_BIND_ERROR: $error');
          }),
        );
      }
"""
if "bindCurrentCustomerPhone(_normalizedPhone())" in text:
    old_registration = """      // FCM registration runs independently so login is never blocked.
      unawaited(
        NotificationService.instance
            .bindCurrentCustomerPhone(_normalizedPhone())
            .catchError((error) {
          debugPrint('ASTRO_FCM_ACCOUNT_BIND_ERROR: $error');
        }),
      );
"""
    text = text.replace(old_registration, registration, 1)
elif "bindCurrentCustomerPhone(phoneForFcm)" not in text:
    anchor = "      if (mounted) setState(() {});"
    if anchor not in text:
        raise SystemExit("Account submit completion anchor not found")
    text = text.replace(anchor, registration + "\\n" + anchor, 1)

account.write_text(text, encoding="utf-8")
print("Rebuilt FCM service copied and account login binding installed.")
