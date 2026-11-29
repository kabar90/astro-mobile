import 'dart:async';
import 'dart:convert';
import 'package:firebase_core/firebase_core.dart';
import 'package:firebase_messaging/firebase_messaging.dart';
import 'package:flutter/material.dart';
import 'package:webview_flutter/webview_flutter.dart';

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
  bool pageReady = false;
  bool registering = false;

  @override
  void initState() {
    super.initState();
    controller = WebViewController()
      ..setJavaScriptMode(JavaScriptMode.unrestricted)
      ..setBackgroundColor(const Color(0xff101820))
      ..setNavigationDelegate(NavigationDelegate(
        onPageFinished: (_) {
          pageReady = true;
          _syncTokenToAdminSession();
        },
      ))
      ..loadRequest(Uri.parse(adminUrl));
    _initializeMessaging();
  }

  Future<void> _initializeMessaging() async {
    try {
      await FirebaseMessaging.instance.requestPermission(alert: true, badge: true, sound: true);
      fcmToken = await FirebaseMessaging.instance.getToken();
      FirebaseMessaging.instance.onTokenRefresh.listen((token) {
        fcmToken = token;
        _syncTokenToAdminSession();
      });
      syncTimer = Timer.periodic(const Duration(seconds: 5), (_) => _syncTokenToAdminSession());
      FirebaseMessaging.onMessage.listen((message) {
        if (!mounted) return;
        final title = message.notification?.title ?? 'طلب جديد';
        final body = message.notification?.body ?? 'وصل إشعار جديد إلى لوحة الإدارة';
        ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text('$title\n$body')));
      });
      FirebaseMessaging.onMessageOpenedApp.listen((_) => controller.reload());
      final initial = await FirebaseMessaging.instance.getInitialMessage();
      if (initial != null) controller.reload();
    } catch (e) {
      debugPrint('FCM initialization failed: $e');
    }
  }

  Future<void> _syncTokenToAdminSession() async {
    if (!pageReady || fcmToken == null || registering) return;
    registering = true;
    try {
      final tokenJson = jsonEncode(fcmToken);
      final emailJson = jsonEncode(adminEmail);
      await controller.runJavaScript('''
        (async () => {
          try {
            const sb = window.supabaseClient || window.sb;
            if (!sb) return;
            const result = await sb.auth.getUser();
            const user = result?.data?.user;
            if (!user || (user.email || '').toLowerCase() !== $emailJson) return;
            const token = $tokenJson;
            const { error } = await sb.from('astro_admin_device_tokens').upsert({
              user_id: user.id,
              fcm_token: token,
              app_package: 'ly.astromobile.admin',
              platform: 'android',
              device_label: 'ASTRO MOBILE ADMIN Android'
            }, { onConflict: 'fcm_token' });
            if (error) console.error('Admin FCM token registration failed', error.message);
            else console.log('Admin FCM token registered');
          } catch (e) { console.error('Admin token sync error', e); }
        })();
      ''');
    } catch (e) {
      debugPrint('Admin token sync failed: $e');
    } finally {
      registering = false;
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
    body: SafeArea(child: WebViewWidget(controller: controller)),
  );
}
