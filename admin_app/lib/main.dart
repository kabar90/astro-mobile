import 'dart:async';
import 'dart:convert';
import 'package:firebase_core/firebase_core.dart';
import 'package:firebase_messaging/firebase_messaging.dart';
import 'package:file_picker/file_picker.dart';
import 'package:flutter/material.dart';
import 'package:webview_flutter/webview_flutter.dart';
import 'package:webview_flutter_android/webview_flutter_android.dart';

const adminUrl = 'https://kabar90.github.io/astro-mobile/?utm_source=chatgpt.com';
const adminEmail = 'ahmedkabar.ak@gmail.com';

@pragma('vm:entry-point')
Future<void> firebaseMessagingBackgroundHandler(RemoteMessage message) async {
  await Firebase.initializeApp();
}

Future<void> main() async {
  WidgetsFlutterBinding.ensureInitialized();
  await Firebase.initializeApp();
  FirebaseMessaging.onBackgroundMessage(firebaseMessagingBackgroundHandler);
  runApp(const AstroAdminApp());
}

class AstroAdminApp extends StatelessWidget {
  const AstroAdminApp({super.key});
  @override
  Widget build(BuildContext context) => MaterialApp(
    title: 'ASTRO MOBILE ADMIN',
    debugShowCheckedModeBanner: false,
    theme: ThemeData(colorScheme: ColorScheme.fromSeed(seedColor: const Color(0xff082c5c)), useMaterial3: true),
    home: const AdminHome(),
  );
}

class AdminHome extends StatefulWidget {
  const AdminHome({super.key});
  @override
  State<AdminHome> createState() => _AdminHomeState();
}

class _AdminHomeState extends State<AdminHome> {
  late final WebViewController controller;
  Timer? syncTimer;
  String? fcmToken;
  String status = 'جارٍ تهيئة إشعارات Firebase...';
  bool pageReady = false;
  bool registering = false;
  bool permissionGranted = false;

  void setStatus(String value) {
    if (mounted) setState(() => status = value);
  }

  @override
  void initState() {
    super.initState();
    controller = WebViewController()
      ..setJavaScriptMode(JavaScriptMode.unrestricted)
      ..setBackgroundColor(const Color(0xff101820))
      ..addJavaScriptChannel('AdminBridge', onMessageReceived: (message) {
        _handleRegistrationResult(message.message);
      })
      ..setNavigationDelegate(NavigationDelegate(
        onPageFinished: (_) {
          pageReady = true;
          _syncTokenToAdminSession();
        },
      ));

    // Android WebView does not open HTML <input type="file"> controls unless
    // the native file-selector callback is connected to an Android picker.
    final platformController = controller.platform;
    if (platformController is AndroidWebViewController) {
      unawaited(platformController.setOnShowFileSelector(_handleFileSelection));
    }

    controller.loadRequest(Uri.parse(adminUrl));
    _initializeMessaging();
  }

  Future<List<String>> _handleFileSelection(FileSelectorParams params) async {
    try {
      final acceptsImages = params.acceptTypes.any(
        (type) => type.toLowerCase().contains('image'),
      );
      final result = await FilePicker.platform.pickFiles(
        type: acceptsImages ? FileType.image : FileType.any,
        allowMultiple: params.mode == FileSelectorMode.openMultiple,
        withData: false,
      );
      if (result == null) return <String>[];

      return result.files
          .where((file) => file.path != null && file.path!.isNotEmpty)
          .map((file) => Uri.file(file.path!).toString())
          .toList(growable: false);
    } catch (e) {
      setStatus('تعذر فتح معرض الصور أو مدير الملفات: $e');
      return <String>[];
    }
  }

  Future<void> _initializeMessaging() async {
    try {
      final settings = await FirebaseMessaging.instance.requestPermission(
        alert: true, badge: true, sound: true,
      );
      permissionGranted = settings.authorizationStatus == AuthorizationStatus.authorized ||
          settings.authorizationStatus == AuthorizationStatus.provisional;
      if (!permissionGranted) {
        setStatus('إذن إشعارات Android غير ممنوح. فعّل إشعارات تطبيق ASTRO MOBILE ADMIN من إعدادات الهاتف.');
        return;
      }
      fcmToken = await FirebaseMessaging.instance.getToken();
      if (fcmToken == null || fcmToken!.isEmpty) {
        setStatus('لم يستطع Firebase إنشاء رمز الجهاز. تحقق من اتصال الإنترنت وخدمات Google.');
        return;
      }
      setStatus('تم الحصول على رمز Firebase. جارٍ تسجيل جهاز المدير...');
      FirebaseMessaging.instance.onTokenRefresh.listen((token) {
        fcmToken = token;
        _syncTokenToAdminSession();
      });
      syncTimer = Timer.periodic(const Duration(seconds: 8), (_) => _syncTokenToAdminSession());
      FirebaseMessaging.onMessage.listen((message) {
        if (!mounted) return;
        final title = message.notification?.title ?? 'طلب جديد';
        final body = message.notification?.body ?? 'وصل إشعار جديد إلى لوحة الإدارة';
        ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text('$title\n$body')));
      });
      FirebaseMessaging.onMessageOpenedApp.listen((_) => controller.reload());
      final initial = await FirebaseMessaging.instance.getInitialMessage();
      if (initial != null) controller.reload();
      _syncTokenToAdminSession();
    } catch (e) {
      setStatus('فشل تهيئة Firebase: $e');
    }
  }

  void _handleRegistrationResult(String raw) {
    try {
      final data = jsonDecode(raw) as Map<String, dynamic>;
      if (data['ok'] == true) {
        setStatus('إشعارات Firebase مفعّلة: تم تسجيل هذا الجهاز بنجاح.');
        return;
      }
      final reason = data['reason']?.toString() ?? 'UNKNOWN';
      final detail = data['detail']?.toString();
      if (reason == 'ADMIN_NOT_LOGGED_IN') {
        setStatus('رمز Firebase جاهز، لكن لم يتم تسجيل دخول المدير. سجّل الدخول ثم اضغط إعادة المحاولة.');
      } else if (reason == 'WRONG_ADMIN_ACCOUNT') {
        setStatus('الحساب المسجل ليس حساب مدير ASTRO MOBILE المصرّح به.');
      } else if (reason == 'SUPABASE_CLIENT_NOT_FOUND') {
        setStatus('تعذر الوصول إلى اتصال قاعدة البيانات داخل لوحة الإدارة.');
      } else if (reason == 'DATABASE_ERROR') {
        setStatus('رفضت قاعدة البيانات تسجيل رمز الجهاز: $detail');
      } else {
        setStatus('تعذر تسجيل جهاز المدير: $reason ${detail ?? ''}');
      }
    } catch (e) {
      setStatus('تعذر قراءة نتيجة تسجيل الجهاز: $e');
    } finally {
      registering = false;
    }
  }

  Future<void> _syncTokenToAdminSession() async {
    if (!pageReady || fcmToken == null || registering) return;
    registering = true;
    try {
      setStatus('رمز Firebase جاهز. نتحقق من تسجيل دخول المدير...');
      final tokenJson = jsonEncode(fcmToken);
      final emailJson = jsonEncode(adminEmail);
      await controller.runJavaScript('''
        (async () => {
          const send = (value) => AdminBridge.postMessage(JSON.stringify(value));
          try {
            const sb = window.supabaseClient;
            if (!sb) return send({ok:false, reason:'SUPABASE_CLIENT_NOT_FOUND'});
            // لا تستدعِ getUser قبل وجود جلسة؛ فهذا يرجع Auth session missing
            // ويحوّل حالة ما قبل تسجيل الدخول الطبيعية إلى خطأ ظاهر للمستخدم.
            const sessionResult = await sb.auth.getSession();
            if (sessionResult.error) {
              return send({ok:false, reason:'AUTH_ERROR', detail:sessionResult.error.message});
            }
            const session = sessionResult?.data?.session;
            const user = session?.user;
            if (!user) return send({ok:false, reason:'ADMIN_NOT_LOGGED_IN'});
            if ((user.email || '').toLowerCase() !== $emailJson)
              return send({ok:false, reason:'WRONG_ADMIN_ACCOUNT'});
            const token = $tokenJson;
            const saved = await sb.from('astro_admin_device_tokens').upsert({
              user_id: user.id,
              fcm_token: token,
              app_package: 'ly.astromobile.admin',
              platform: 'android',
              device_label: 'ASTRO MOBILE ADMIN Android'
            }, { onConflict: 'fcm_token' }).select('id').single();
            if (saved.error) return send({ok:false, reason:'DATABASE_ERROR', detail:saved.error.message});
            send({ok:true, id:saved.data.id});
          } catch (e) {
            send({ok:false, reason:'JAVASCRIPT_ERROR', detail:String(e)});
          }
        })();
      ''');
    } catch (e) {
      registering = false;
      setStatus('خطأ أثناء تسجيل جهاز المدير: $e');
    }
  }

  @override
  void dispose() {
    syncTimer?.cancel();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => Scaffold(
    appBar: AppBar(
      title: const Text('ASTRO MOBILE | الإدارة', style: TextStyle(fontSize: 16, fontWeight: FontWeight.bold)),
      actions: [
        IconButton(tooltip: 'تحديث', onPressed: () => controller.reload(), icon: const Icon(Icons.refresh)),
      ],
    ),
    body: Column(children: [
      Material(
        color: const Color(0xffeaf5ff),
        child: Padding(
          padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
          child: Row(children: [
            Icon(permissionGranted ? Icons.notifications_active : Icons.notifications_outlined,
              color: permissionGranted ? Colors.green : Colors.orange),
            const SizedBox(width: 8),
            Expanded(child: Text(status, style: const TextStyle(fontSize: 12, color: Color(0xff17324d)))),
            TextButton(
              onPressed: () {
                if (fcmToken == null) {
                  _initializeMessaging();
                } else {
                  _syncTokenToAdminSession();
                }
              },
              child: const Text('إعادة المحاولة'),
            ),
          ]),
        ),
      ),
      Expanded(child: SafeArea(child: WebViewWidget(controller: controller))),
    ]),
  );
}

// Admin APK rebuild marker: keep the native dashboard container aligned with the latest web dashboard.
