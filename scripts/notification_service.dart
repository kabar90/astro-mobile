import 'dart:async';
import 'dart:convert';

import 'package:firebase_core/firebase_core.dart';
import 'package:firebase_app_installations/firebase_app_installations.dart';
import 'package:firebase_messaging/firebase_messaging.dart';
import 'package:flutter/foundation.dart';
import 'package:flutter/widgets.dart';
import 'package:flutter_local_notifications/flutter_local_notifications.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'package:supabase_flutter/supabase_flutter.dart';

const AndroidNotificationChannel _astroChannel = AndroidNotificationChannel(
  'astro_mobile_notifications',
  'ASTRO MOBILE',
  description: 'إشعارات الطلبات والعروض من ASTRO MOBILE',
  importance: Importance.high,
);

@pragma('vm:entry-point')
Future<void> astroFirebaseBackgroundHandler(RemoteMessage message) async {
  WidgetsFlutterBinding.ensureInitialized();
  if (Firebase.apps.isEmpty) {
    await Firebase.initializeApp();
  }
}

class NotificationService {
  NotificationService._();
  static final NotificationService instance = NotificationService._();

  static const String _phoneKey = 'astro_notification_phone';
  static const String _historyKey = 'astro_notification_history';

  final FlutterLocalNotificationsPlugin _local =
      FlutterLocalNotificationsPlugin();

  Future<void>? _initializing;
  StreamSubscription<RemoteMessage>? _foregroundSubscription;
  StreamSubscription<RemoteMessage>? _openedSubscription;
  StreamSubscription<String>? _tokenSubscription;
  StreamSubscription<AuthState>? _authSubscription;

  String? _phone;
  String? _registeredToken;
  bool _initialized = false;
  bool _installationResetAttempted = false;

  Future<void> initialize() {
    if (_initialized) return Future<void>.value();
    return _initializing ??= _initialize().whenComplete(() {
      _initializing = null;
    });
  }

  Future<void> _initialize() async {
    try {
      if (Firebase.apps.isEmpty) await Firebase.initializeApp();

      FirebaseMessaging.onBackgroundMessage(
        astroFirebaseBackgroundHandler,
      );

      const androidSettings =
          AndroidInitializationSettings('@mipmap/ic_launcher');
      await _local.initialize(
        const InitializationSettings(android: androidSettings),
      );

      final android = _local.resolvePlatformSpecificImplementation<
          AndroidFlutterLocalNotificationsPlugin>();
      await android?.createNotificationChannel(_astroChannel);
      await android?.requestNotificationsPermission();

      await FirebaseMessaging.instance.setAutoInitEnabled(true);
      await FirebaseMessaging.instance.requestPermission(
        alert: true,
        badge: true,
        sound: true,
      );

      _foregroundSubscription ??=
          FirebaseMessaging.onMessage.listen(_showForeground);
      _openedSubscription ??=
          FirebaseMessaging.onMessageOpenedApp.listen(_recordMessage);

      _tokenSubscription ??=
          FirebaseMessaging.instance.onTokenRefresh.listen((token) {
        _registeredToken = null;
        unawaited(_registerCurrentDevice(token: token));
      });

      _authSubscription ??=
          Supabase.instance.client.auth.onAuthStateChange.listen((state) {
        if (state.event == AuthChangeEvent.signedOut) {
          _phone = null;
          _registeredToken = null;
          unawaited(_clearSavedPhone());
        } else {
          unawaited(_bindFromCurrentUser());
        }
      });

      final prefs = await SharedPreferences.getInstance();
      _phone = prefs.getString(_phoneKey);

      // Mark Firebase as ready before binding the current user. This prevents
      // a concurrent login callback from racing Firebase initialization.
      _initialized = true;

      await _bindFromCurrentUser();
      final initial = await FirebaseMessaging.instance.getInitialMessage();
      if (initial != null) await _recordMessage(initial);

      debugPrint('ASTRO_FCM: notification service initialized');
    } catch (error, stack) {
      debugPrint('ASTRO_FCM_INIT_ERROR: $error');
      _initialized = false;
      debugPrintStack(stackTrace: stack);
      rethrow;
    }
  }

  Future<void> _clearSavedPhone() async {
    try {
      final prefs = await SharedPreferences.getInstance();
      await prefs.remove(_phoneKey);
    } catch (error) {
      debugPrint('ASTRO_FCM_PREFS_CLEAR_ERROR: $error');
    }
  }

  Future<void> _bindFromCurrentUser() async {
    final user = Supabase.instance.client.auth.currentUser;
    if (user == null) return;
    final phone = user.userMetadata?['phone']?.toString().trim() ?? '';
    if (phone.isNotEmpty) {
      await bindCurrentCustomerPhone(phone);
    }
  }

  Future<void> bindCurrentCustomerPhone(String phone) async {
    // If login happens while app background services are still starting,
    // wait for Firebase initialization before requesting the native FCM token.
    if (!_initialized) {
      await initialize();
    }
    final normalized = phone.trim();
    if (normalized.isEmpty) return;

    _phone = normalized;
    try {
      final prefs = await SharedPreferences.getInstance();
      await prefs.setString(_phoneKey, normalized);
    } catch (error) {
      debugPrint('ASTRO_FCM_PREFS_SAVE_ERROR: $error');
    }

    await _registerCurrentDevice();
  }

  Future<void> _registerCurrentDevice({String? token}) async {
    final phone = _phone;
    if (phone == null || phone.isEmpty) return;

    final user = Supabase.instance.client.auth.currentUser;
    if (user == null) {
      debugPrint('ASTRO_FCM: skip registration; no signed-in user');
      return;
    }

    String? currentToken = token;
    Object? lastError;

    for (var attempt = 1; attempt <= 3; attempt++) {
      try {
        if (currentToken == null) {
          // Separate Firebase Installations from FCM token acquisition.
          try {
            final fid = await FirebaseInstallations.instance
                .getId()
                .timeout(const Duration(seconds: 20));
            debugPrint(
              'ASTRO_FCM_FIS_OK: installation_id_length=${fid.length}',
            );
            await _reportRegistrationFailure(
              userId: user.id,
              phone: phone,
              attempt: attempt,
              stage: 'firebase_installations_get_id_succeeded',
              error: 'Firebase Installations returned an ID; length=${fid.length}.',
            );
          } catch (installationError, installationStack) {
            debugPrint('ASTRO_FCM_FIS_GET_ID_ERROR: $installationError');
            debugPrintStack(stackTrace: installationStack);
            await _reportRegistrationFailure(
              userId: user.id,
              phone: phone,
              attempt: attempt,
              stage: 'firebase_installations_get_id_failed',
              error: installationError,
            );
            throw StateError(
              'Firebase Installations getId failed: $installationError',
            );
          }

          try {
            currentToken = await FirebaseMessaging.instance
                .getToken()
                .timeout(const Duration(seconds: 25));
            final acquiredTokenLength = currentToken?.length ?? 0;
            debugPrint('ASTRO_FCM_TOKEN_ACQUIRED: length=$acquiredTokenLength');
            await _reportRegistrationFailure(
              userId: user.id,
              phone: phone,
              attempt: attempt,
              stage: 'firebase_messaging_get_token_succeeded',
              error: 'FCM token acquired; length=$acquiredTokenLength.',
            );
          } catch (messagingError, messagingStack) {
            debugPrint('ASTRO_FCM_GET_TOKEN_ERROR: $messagingError');
            debugPrintStack(stackTrace: messagingStack);
            await _reportRegistrationFailure(
              userId: user.id,
              phone: phone,
              attempt: attempt,
              stage: 'firebase_messaging_get_token_failed',
              error: messagingError,
            );
            rethrow;
          }
        }

        if (currentToken == null || currentToken!.isEmpty) {
          throw StateError('Firebase returned an empty FCM token');
        }

        if (_registeredToken == currentToken) return;

        final response = await Supabase.instance.client.functions.invoke(
          'fcm-notifications',
          body: {
            'action': 'register',
            'phone': phone,
            'token': currentToken,
            'platform': defaultTargetPlatform == TargetPlatform.iOS
                ? 'ios'
                : 'android',
          },
        );

        if (response.data is Map &&
            (response.data as Map)['success'] == true) {
          _registeredToken = currentToken;
          debugPrint('ASTRO_FCM: device token registered successfully');
          return;
        }

        throw StateError('FCM registration was not confirmed by server');
      } catch (error, stack) {
        lastError = error;
        debugPrint('ASTRO_FCM_REGISTER_ATTEMPT_$attempt: $error');
        debugPrintStack(stackTrace: stack);
        await _reportRegistrationFailure(
          userId: user.id,
          phone: phone,
          attempt: attempt,
          stage: 'device_registration_failed',
          error: error,
        );

        // Firebase can reject a duplicated/restored Installation ID (FID)
        // during FCM token creation. Deleting the local Firebase Installation
        // forces this app instance to obtain a fresh FID on the next attempt.
        // Do this once only, and only for the native FCM registration failure.
        final errorText = error.toString();
        final isFcmRegistrationFailure =
            errorText.contains('FCM Registration failed') ||
            errorText.contains('Invalid argument for the given fid');
        if (!_installationResetAttempted &&
            token == null &&
            currentToken == null &&
            isFcmRegistrationFailure) {
          _installationResetAttempted = true;
          try {
            await FirebaseInstallations.instance.delete();
            debugPrint('ASTRO_FCM: deleted Firebase Installation to recover FID');
          } catch (resetError) {
            debugPrint('ASTRO_FCM_FID_RESET_ERROR: $resetError');
          }
        }

        currentToken = token;
        if (attempt < 3) {
          await Future<void>.delayed(Duration(seconds: attempt * 3));
        }
      }
    }

    debugPrint('ASTRO_FCM_REGISTER_FAILED: $lastError');
  }

  Future<void> _reportRegistrationFailure({
    required String userId,
    required String phone,
    required int attempt,
    required String stage,
    required Object error,
  }) async {
    try {
      final digits = phone.replaceAll(RegExp(r'\D'), '');
      await Supabase.instance.client.functions.invoke(
        'fcm-notifications',
        body: {
          'action': 'diagnostic',
          'user_id': userId,
          'phone_suffix': digits.length > 4 ? digits.substring(digits.length - 4) : digits,
          'stage': stage,
          'attempt': attempt,
          'platform': defaultTargetPlatform == TargetPlatform.iOS ? 'ios' : 'android',
          'error': error.toString(),
        },
      );
    } catch (diagnosticError) {
      debugPrint('ASTRO_FCM_DIAGNOSTIC_SEND_ERROR: $diagnosticError');
    }
  }
  Future<void> _showForeground(RemoteMessage message) async {
    await _recordMessage(message);

    final title = message.notification?.title ??
        message.data['title']?.toString() ??
        'ASTRO MOBILE';
    final body = message.notification?.body ??
        message.data['body']?.toString() ??
        'لديك إشعار جديد';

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

  Future<void> _recordMessage(RemoteMessage message) async {
    try {
      final prefs = await SharedPreferences.getInstance();
      final rows = prefs.getStringList(_historyKey) ?? <String>[];
      rows.insert(0, jsonEncode({
        'title': message.notification?.title ??
            message.data['title']?.toString() ??
            'ASTRO MOBILE',
        'body': message.notification?.body ??
            message.data['body']?.toString() ??
            '',
        'date': DateTime.now().toIso8601String(),
      }));
      if (rows.length > 50) rows.removeRange(50, rows.length);
      await prefs.setStringList(_historyKey, rows);
    } catch (error) {
      debugPrint('ASTRO_FCM_HISTORY_ERROR: $error');
    }
  }

  Future<List<Map<String, dynamic>>> history() async {
    final prefs = await SharedPreferences.getInstance();
    final rows = prefs.getStringList(_historyKey) ?? <String>[];
    return rows
        .map((row) => jsonDecode(row) as Map<String, dynamic>)
        .toList();
  }

  Future<void> dispose() async {
    await _foregroundSubscription?.cancel();
    await _openedSubscription?.cancel();
    await _tokenSubscription?.cancel();
    await _authSubscription?.cancel();
    _foregroundSubscription = null;
    _openedSubscription = null;
    _tokenSubscription = null;
    _authSubscription = null;
    _initialized = false;
  }
}
