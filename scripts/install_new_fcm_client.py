from pathlib import Path
import re, os, base64

root = Path("astro_mobile")
pubspec = root / "pubspec.yaml"
main = root / "lib/main.dart"
account = root / "lib/screens/account_screen.dart"
if not all(p.is_file() for p in [pubspec, main, account]):
    raise SystemExit("Required Flutter source files missing; refusing notification patch.")

# Add only the Firebase client packages; the old implementation was stripped earlier.
p = pubspec.read_text()
deps = {
    "firebase_core": "  firebase_core: ^4.15.2",
    "firebase_messaging": "  firebase_messaging: ^16.1.0",
    "flutter_local_notifications": "  flutter_local_notifications: ^19.4.2",
}
for name, line in deps.items():
    if re.search(rf"(?m)^\s*{re.escape(name)}\s*:", p):
        raise SystemExit(f"{name} unexpectedly remains in pubspec after legacy cleanup.")
anchor = "  supabase_flutter: ^2.15.4"
if anchor not in p:
    raise SystemExit("Could not find pinned Supabase dependency anchor.")
p = p.replace(anchor, anchor + "\n\n  # New FCM integration\n" + "\n".join(deps.values()), 1)
pubspec.write_text(p)

service = r'''import 'dart:async';
import 'package:firebase_core/firebase_core.dart';
import 'package:firebase_messaging/firebase_messaging.dart';
import 'package:flutter/foundation.dart';
import 'package:flutter_local_notifications/flutter_local_notifications.dart';
import 'package:supabase_flutter/supabase_flutter.dart';

const AndroidNotificationChannel _astroChannel = AndroidNotificationChannel(
  'astro_mobile_v2',
  'ASTRO MOBILE',
  description: 'إشعارات الطلبات والردود من ASTRO MOBILE',
  importance: Importance.high,
);

@pragma('vm:entry-point')
Future<void> astroFcmBackgroundHandler(RemoteMessage message) async {
  await Firebase.initializeApp();
}

class AstroFcmService {
  AstroFcmService._();
  static final AstroFcmService instance = AstroFcmService._();

  final FlutterLocalNotificationsPlugin _local = FlutterLocalNotificationsPlugin();
  StreamSubscription<String>? _refreshSubscription;
  StreamSubscription<RemoteMessage>? _foregroundSubscription;
  StreamSubscription<AuthState>? _authSubscription;
  bool _initialized = false;
  String? _lastRegisteredUser;

  SupabaseClient get _db => Supabase.instance.client;

  Future<void> initialize() async {
    if (_initialized) return;
    await Firebase.initializeApp();
    FirebaseMessaging.onBackgroundMessage(astroFcmBackgroundHandler);

    const androidSettings = AndroidInitializationSettings('@mipmap/ic_launcher');
    await _local.initialize(const InitializationSettings(android: androidSettings));
    final android = _local.resolvePlatformSpecificImplementation<
        AndroidFlutterLocalNotificationsPlugin>();
    await android?.createNotificationChannel(_astroChannel);

    await FirebaseMessaging.instance.requestPermission(
      alert: true, badge: true, sound: true,
    );

    _foregroundSubscription = FirebaseMessaging.onMessage.listen(_showForeground);
    _refreshSubscription = FirebaseMessaging.instance.onTokenRefresh.listen((token) {
      unawaited(registerCurrentUser(token: token));
    });

    // Register on every authenticated session, not only from the account screen.
    // This covers login, app relaunch with a saved session, and refreshed sessions.
    _authSubscription = _db.auth.onAuthStateChange.listen((state) {
      final event = state.event;
      if (event == AuthChangeEvent.signedIn ||
          event == AuthChangeEvent.initialSession ||
          event == AuthChangeEvent.tokenRefreshed ||
          event == AuthChangeEvent.userUpdated) {
        Future<void>.delayed(const Duration(milliseconds: 700), () {
          unawaited(registerCurrentUser());
        });
      }
    });

    _initialized = true;
    if (_db.auth.currentUser != null) {
      await registerCurrentUser();
    }
  }

  Future<void> registerCurrentUser({String? token}) async {
    final user = _db.auth.currentUser;
    if (user == null) {
      debugPrint('ASTRO_FCM: skipped; no authenticated customer session');
      return;
    }

    // Retry transient network/database failures. Registration is idempotent
    // because fcm_token has a unique constraint and is upserted.
    for (var attempt = 1; attempt <= 4; attempt++) {
      try {
        final currentUser = _db.auth.currentUser;
        if (currentUser == null || currentUser.id != user.id) return;

        final deviceToken = token ?? await FirebaseMessaging.instance.getToken();
        if (deviceToken == null || deviceToken.length < 20) {
          debugPrint('ASTRO_FCM: token unavailable (attempt $attempt)');
          return;
        }

        await _db.from('astro_fcm_device_tokens').upsert({
          'user_id': user.id,
          'fcm_token': deviceToken,
          'platform': defaultTargetPlatform == TargetPlatform.iOS ? 'ios' : 'android',
          'app_package': 'ly.astromobile.store',
          'device_label': defaultTargetPlatform.name,
        }, onConflict: 'fcm_token');

        // Confirm the row is visible to this authenticated user under RLS.
        final confirmed = await _db.from('astro_fcm_device_tokens')
            .select('id')
            .eq('fcm_token', deviceToken)
            .eq('user_id', user.id)
            .maybeSingle();
        if (confirmed == null) {
          throw StateError('FCM token upsert was not visible after registration');
        }

        _lastRegisteredUser = user.id;
        debugPrint('ASTRO_FCM_REGISTERED: user=${user.id} package=ly.astromobile.store platform=${defaultTargetPlatform.name}');
        return;
      } catch (error, stack) {
        debugPrint('ASTRO_FCM_REGISTER_ERROR attempt=$attempt: $error');
        if (attempt == 4) {
          debugPrintStack(stackTrace: stack);
          return;
        }
        await Future<void>.delayed(Duration(seconds: attempt * 2));
      }
    }
  }

  Future<void> unregisterCurrentDevice() async {
    final user = _db.auth.currentUser;
    if (user == null) return;
    try {
      final token = await FirebaseMessaging.instance.getToken();
      if (token != null) {
        await _db.from('astro_fcm_device_tokens')
            .delete()
            .eq('user_id', user.id)
            .eq('fcm_token', token);
      }
      _lastRegisteredUser = null;
    } catch (error) {
      debugPrint('ASTRO_FCM_UNREGISTER_ERROR: $error');
    }
  }

  Future<void> _showForeground(RemoteMessage message) async {
    final title = message.notification?.title ?? message.data['title']?.toString() ?? 'ASTRO MOBILE';
    final body = message.notification?.body ?? message.data['body']?.toString() ?? 'لديك إشعار جديد';
    await _local.show(
      message.messageId?.hashCode ?? DateTime.now().millisecondsSinceEpoch,
      title,
      body,
      NotificationDetails(
        android: AndroidNotificationDetails(
          _astroChannel.id,
          _astroChannel.name,
          channelDescription: _astroChannel.description,
          importance: Importance.high,
          priority: Priority.high,
          icon: '@mipmap/ic_launcher',
        ),
      ),
    );
  }

  Future<void> dispose() async {
    await _refreshSubscription?.cancel();
    await _foregroundSubscription?.cancel();
    await _authSubscription?.cancel();
    _initialized = false;
  }
}
'''
(root / "lib/services/astro_fcm_service.dart").parent.mkdir(parents=True, exist_ok=True)
(root / "lib/services/astro_fcm_service.dart").write_text(service)

m = main.read_text()
if "astro_fcm_service.dart" in m or "AstroFcmService" in m:
    raise SystemExit("New FCM service already appears in main.dart; refusing duplicate patch.")
m = m.replace("import 'screens/home_screen.dart';", "import 'screens/home_screen.dart';\nimport 'services/astro_fcm_service.dart';", 1)
m = m.replace("  runApp(const AstroMobileApp());", """  try {
    await AstroFcmService.instance.initialize();
  } catch (error, stack) {
    debugPrint('ASTRO_FCM_INITIALIZATION_ERROR: $error');
    debugPrintStack(stackTrace: stack);
  }

  runApp(const AstroMobileApp());""", 1)
main.write_text(m)

a = account.read_text()
if "astro_fcm_service.dart" in a:
    raise SystemExit("Account screen already imports new FCM service.")
a = a.replace("import '../main.dart';", "import '../main.dart';\nimport '../services/astro_fcm_service.dart';", 1)
# Re-register whenever Supabase emits a valid authenticated session, including app relaunch.
needle = """        case AuthChangeEvent.userUpdated:
          setState(() {});"""
replacement = """        case AuthChangeEvent.userUpdated:
          if (_db.auth.currentUser != null) {
            unawaited(AstroFcmService.instance.registerCurrentUser());
          }
          setState(() {});"""
if needle not in a:
    raise SystemExit("Could not find account auth-state switch insertion point.")
a = a.replace(needle, replacement, 1)
# Explicitly register immediately after sign-in/signup returns a session.
needle = """      if (mounted) setState(() {});
    } on AuthException"""
replacement = """      if (_db.auth.currentUser != null) {
        await AstroFcmService.instance.registerCurrentUser();
      }
      if (mounted) setState(() {});
    } on AuthException"""
if needle not in a:
    raise SystemExit("Could not find post-auth insertion point.")
a = a.replace(needle, replacement, 1)
# Remove device token while the user's session is still valid.
a = a.replace("  Future<void> _signOut() async {\n    await _db.auth.signOut();", "  Future<void> _signOut() async {\n    await AstroFcmService.instance.unregisterCurrentDevice();\n    await _db.auth.signOut();", 1)
account.write_text(a)

# Add Android notification runtime permission to generated host manifest.
manifest = root / "android/app/src/main/AndroidManifest.xml"
if manifest.exists():
    s = manifest.read_text()
    permission = '<uses-permission android:name="android.permission.POST_NOTIFICATIONS" />'
    if permission not in s:
        s = s.replace("<manifest", "<manifest", 1)
        pos = s.find(">", s.find("<manifest"))
        if pos < 0: raise SystemExit("Malformed Android manifest.")
        s = s[:pos+1] + "\n    " + permission + s[pos+1:]
        manifest.write_text(s)

# Require Firebase client config from GitHub Actions secret; never store it in the repository.
raw_text = os.environ.get("GOOGLE_SERVICES_JSON", "")
if not raw_text:
    raise SystemExit("GOOGLE_SERVICES_JSON secret is required for the Android build.")
raw = raw_text.encode("utf-8")
import json
config = json.loads(raw_text)
if config.get("project_info", {}).get("project_id") != "astro-mobile-notifications":
    raise SystemExit("Firebase client config belongs to a different Firebase project.")
clients = config.get("client", [])
if not any(c.get("client_info", {}).get("android_client_info", {}).get("package_name") == "ly.astromobile.store" for c in clients):
    raise SystemExit("Firebase client config does not contain package ly.astromobile.store.")
dest = root / "android/app/google-services.json"
dest.parent.mkdir(parents=True, exist_ok=True)
dest.write_bytes(raw)

# Apply the Google Services Gradle plugin to the generated Android host.
settings = next((x for x in [root/"android/settings.gradle.kts", root/"android/settings.gradle"] if x.exists()), None)
app = next((x for x in [root/"android/app/build.gradle.kts", root/"android/app/build.gradle"] if x.exists()), None)
if not settings or not app:
    raise SystemExit("Generated Android Gradle files missing.")
kts = settings.suffix == ".kts"
s = settings.read_text()
if "com.google.gms.google-services" not in s:
    plugin_line = '    id("com.google.gms.google-services") version "4.4.2" apply false' if kts else "    id 'com.google.gms.google-services' version '4.4.2' apply false"
    s = re.sub(r'(?m)^plugins\s*\{', lambda m: m.group(0) + "\n" + plugin_line, s, count=1)
    settings.write_text(s)
kts = app.suffix == ".kts"
s = app.read_text()
if "com.google.gms.google-services" not in s:
    plugin_line = '    id("com.google.gms.google-services")' if kts else "    id 'com.google.gms.google-services'"
    s = re.sub(r'(?m)^plugins\s*\{', lambda m: m.group(0) + "\n" + plugin_line, s, count=1)
    app.write_text(s)

# Source-level assertions.
for path, needle in [
    (root/"lib/main.dart", "AstroFcmService.instance.initialize()"),
    (root/"lib/screens/account_screen.dart", "registerCurrentUser()"),
    (root/"lib/services/astro_fcm_service.dart", "astro_fcm_device_tokens"),
    (dest, '"project_id": "astro-mobile-notifications"'),
]:
    content = path.read_text(errors="ignore")
    if needle not in content:
        raise SystemExit(f"FCM integration assertion failed: {path}")
print("New FCM client integration installed: Firebase startup, authenticated token registration/refresh, foreground display, sign-out cleanup, Android config.")
