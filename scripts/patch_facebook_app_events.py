#!/usr/bin/env python3
from pathlib import Path
import re

root = Path("astro_mobile")

def replace(rel, old, new, label):
    p = root / rel
    if not p.is_file():
        raise SystemExit(f"Missing {rel}")
    s = p.read_text(encoding="utf-8")
    if new.strip() in s:
        return
    if old not in s:
        raise SystemExit(f"Missing safe patch anchor: {rel}: {label}")
    p.write_text(s.replace(old, new, 1), encoding="utf-8")

service = root / "lib/services/meta_app_events.dart"
service.parent.mkdir(parents=True, exist_ok=True)
service.write_text("""import 'package:flutter/services.dart';

/// Best-effort bridge to Meta AppEventsLogger. Never blocks store actions.
class MetaAppEvents {
  MetaAppEvents._();
  static const MethodChannel _channel =
      MethodChannel('ly.astromobile.store/meta_app_events');

  static Future<void> logEvent(String eventName, {
    double? valueToSum,
    Map<String, Object?> parameters = const <String, Object?>{},
  }) async {
    try {
      await _channel.invokeMethod<bool>('logEvent', <String, Object?>{
        'eventName': eventName,
        if (valueToSum != null) 'valueToSum': valueToSum,
        'parameters': parameters,
      });
    } catch (_) {
      // Analytics failures must never affect browsing, cart, payment, or orders.
    }
  }

  static Future<void> viewedProduct({required String id, required double price}) =>
      logEvent('fb_mobile_content_view', valueToSum: price, parameters: {
        'fb_content_id': id, 'fb_content_type': 'product', 'fb_currency': 'LYD',
      });

  static Future<void> addedToCart({required String id, required double value, required int quantity}) =>
      logEvent('fb_mobile_add_to_cart', valueToSum: value, parameters: {
        'fb_content_id': id, 'fb_content_type': 'product',
        'fb_currency': 'LYD', 'fb_num_items': quantity,
      });

  static Future<void> initiatedCheckout({required double value, required int quantity}) =>
      logEvent('fb_mobile_initiated_checkout', valueToSum: value, parameters: {
        'fb_currency': 'LYD', 'fb_num_items': quantity,
      });

  static Future<void> addedPaymentInfo({required double value, required String method}) =>
      logEvent('fb_mobile_add_payment_info', valueToSum: value, parameters: {
        'fb_currency': 'LYD', 'fb_payment_info_available': '1',
        'payment_method': method,
      });

  static Future<void> purchase({required double value, required String contentType}) =>
      logEvent('fb_mobile_purchase', valueToSum: value, parameters: {
        'fb_currency': 'LYD', 'fb_content_type': contentType,
      });

  static Future<void> search(String query) {
    final value = query.trim();
    return logEvent('fb_mobile_search', parameters: {
      'fb_search_string': value.length > 100 ? value.substring(0, 100) : value,
    });
  }
}
""", encoding="utf-8")

# Attach Flutter's MethodChannel to the native Meta AppEventsLogger.
android = root / "android/app/src/main"
activities = list(android.rglob("MainActivity.kt"))
if len(activities) != 1:
    raise SystemExit(f"Expected one MainActivity.kt, found {len(activities)}")
p = activities[0]
s = p.read_text(encoding="utf-8")
if "ly.astromobile.store/meta_app_events" not in s:
    imports = """import android.os.Bundle
import com.facebook.appevents.AppEventsLogger
import io.flutter.embedding.engine.FlutterEngine
import io.flutter.plugin.common.MethodChannel
"""
    anchor = "import io.flutter.embedding.android.FlutterActivity\n"
    if anchor not in s:
        raise SystemExit("Unexpected MainActivity imports")
    s = s.replace(anchor, anchor + imports, 1)
    replacement = """class MainActivity: FlutterActivity() {
    override fun configureFlutterEngine(flutterEngine: FlutterEngine) {
        super.configureFlutterEngine(flutterEngine)
        MethodChannel(flutterEngine.dartExecutor.binaryMessenger,
            "ly.astromobile.store/meta_app_events").setMethodCallHandler { call, result ->
            if (call.method != "logEvent") {
                result.notImplemented()
            } else {
                try {
                    val eventName = call.argument<String>("eventName")
                    if (eventName.isNullOrBlank()) {
                        result.error("INVALID_EVENT", "Missing event name", null)
                    } else {
                        val raw = call.argument<Map<String, Any?>>("parameters") ?: emptyMap()
                        val params = Bundle()
                        raw.forEach { (key, value) ->
                            when (value) {
                                is String -> params.putString(key, value.take(100))
                                is Int -> params.putInt(key, value)
                                is Long -> params.putLong(key, value)
                                is Double -> params.putDouble(key, value)
                                is Float -> params.putDouble(key, value.toDouble())
                                is Boolean -> params.putBoolean(key, value)
                                is Number -> params.putDouble(key, value.toDouble())
                            }
                        }
                        val logger = AppEventsLogger.newLogger(this)
                        val value = call.argument<Number>("valueToSum")?.toDouble()
                        if (value == null) logger.logEvent(eventName, params)
                        else logger.logEvent(eventName, value, params)
                        result.success(true)
                    }
                } catch (error: Exception) {
                    result.error("META_EVENT_FAILED", error.message, null)
                }
            }
        }
    }
}"""
    s, count = re.subn(r"(?m)^class MainActivity\s*:\s*FlutterActivity\(\)\s*\{?$", replacement, s, count=1)
    if count != 1:
        raise SystemExit("Unexpected MainActivity class declaration")
    p.write_text(s, encoding="utf-8")

replace("lib/screens/product_detail_screen.dart",
"""import '../services/cart_service.dart';
""",
"""import '../services/cart_service.dart';
import '../services/meta_app_events.dart';
""", "product detail import")
replace("lib/screens/product_detail_screen.dart",
"""    super.initState();
    _productDescription = widget.product.description;""",
"""    super.initState();
    MetaAppEvents.viewedProduct(id: widget.product.id, price: widget.product.price);
    _productDescription = widget.product.description;""", "view product")
replace("lib/screens/product_detail_screen.dart",
"""    CartService.instance.add(product, selectedColor, quantity: selectedQuantity);
    _showCartAddedMessage(product.name);""",
"""    CartService.instance.add(product, selectedColor, quantity: selectedQuantity);
    MetaAppEvents.addedToCart(id: product.id, value: product.price * selectedQuantity, quantity: selectedQuantity);
    _showCartAddedMessage(product.name);""", "add to cart")

replace("lib/screens/home_screen.dart",
"""import '../services/cart_service.dart';
""",
"""import '../services/cart_service.dart';
import '../services/meta_app_events.dart';
""", "home import")
replace("lib/screens/home_screen.dart",
"""                      onChanged: (_) => setState(() {}),
                      decoration: const InputDecoration(
                        hintText: 'ابحث عن هاتف أو إكسسوار...',""",
"""                      onChanged: (_) => setState(() {}),
                      onSubmitted: (value) { if (value.trim().isNotEmpty) MetaAppEvents.search(value); },
                      decoration: const InputDecoration(
                        hintText: 'ابحث عن هاتف أو إكسسوار...',""", "search")

replace("lib/screens/checkout_screen.dart",
"""import '../services/cart_service.dart';
""",
"""import '../services/cart_service.dart';
import '../services/meta_app_events.dart';
""", "checkout import")
replace("lib/screens/checkout_screen.dart",
"""  void initState() {
    super.initState();
    _prefillCustomer();""",
"""  void initState() {
    super.initState();
    final checkoutCart = CartService.instance;
    if (checkoutCart.items.isNotEmpty) MetaAppEvents.initiatedCheckout(value: checkoutCart.total, quantity: checkoutCart.count);
    _prefillCustomer();""", "checkout started")
replace("lib/screens/checkout_screen.dart",
"""      });
      cart.clear();
      if (!mounted) return;""",
"""      });
      MetaAppEvents.purchase(value: cart.total + _deliveryFee, contentType: 'product');
      cart.clear();
      if (!mounted) return;""", "cash purchase")
replace("lib/screens/checkout_screen.dart",
"""      });
      CartService.instance.clear();
      if (!mounted) return;""",
"""      });
      MetaAppEvents.purchase(value: CartService.instance.total + _deliveryFee, contentType: 'product_points');
      CartService.instance.clear();
      if (!mounted) return;""", "points purchase")

replace("lib/screens/bank_transfer_screen.dart",
"""import '../services/cart_service.dart';
""",
"""import '../services/cart_service.dart';
import '../services/meta_app_events.dart';
""", "bank transfer import")
replace("lib/screens/bank_transfer_screen.dart",
"""      });
      cart.clear();
      if (!mounted) return;""",
"""      });
      MetaAppEvents.addedPaymentInfo(value: cart.total + widget.deliveryFee, method: 'bank_transfer');
      cart.clear();
      if (!mounted) return;""", "bank payment info")

replace("lib/screens/bundle_checkout_screen.dart",
"""import '../main.dart';
""",
"""import '../main.dart';
import '../services/meta_app_events.dart';
""", "bundle import")
replace("lib/screens/bundle_checkout_screen.dart",
"""  void initState() {
    super.initState();
    final user = db.auth.currentUser;""",
"""  void initState() {
    super.initState();
    MetaAppEvents.initiatedCheckout(value: widget.bundlePrice, quantity: 1);
    final user = db.auth.currentUser;""", "bundle checkout")
replace("lib/screens/bundle_checkout_screen.dart",
"""      });
if (!mounted) return;""",
"""      });
      if (payment == 'transfer') {
        MetaAppEvents.addedPaymentInfo(value: widget.bundlePrice + fee, method: 'bank_transfer');
      } else {
        MetaAppEvents.purchase(value: widget.bundlePrice + fee, contentType: 'product_bundle');
      }
if (!mounted) return;""", "bundle event")

print("Meta App Events bridge and store event hooks installed.")
