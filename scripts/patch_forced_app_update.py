from pathlib import Path
import re

root = Path("astro_mobile")
main = root / "lib/main.dart"
pubspec = root / "pubspec.yaml"
if not main.is_file() or not pubspec.is_file():
    raise SystemExit("Flutter main.dart or pubspec.yaml missing; refusing forced-update patch.")

p = pubspec.read_text(encoding="utf-8")
deps = {
    "package_info_plus": "  package_info_plus: ^8.3.1",
    "url_launcher": "  url_launcher: ^6.3.2",
}
for name, line in deps.items():
    if not re.search(rf"(?m)^\s*{re.escape(name)}\s*:", p):
        anchor = "  supabase_flutter: ^2.15.4"
        if anchor not in p:
            raise SystemExit("Pinned Supabase dependency anchor missing.")
        p = p.replace(anchor, anchor + "\n" + line, 1)
pubspec.write_text(p, encoding="utf-8")

gate = r'''import 'package:flutter/material.dart';
import 'package:package_info_plus/package_info_plus.dart';
import 'package:supabase_flutter/supabase_flutter.dart';
import 'package:url_launcher/url_launcher.dart';

class AstroUpdateGate extends StatefulWidget {
  final Widget child;
  const AstroUpdateGate({super.key, required this.child});

  @override
  State<AstroUpdateGate> createState() => _AstroUpdateGateState();
}

class _AstroUpdateGateState extends State<AstroUpdateGate> {
  Future<Map<String, dynamic>?>? _checkFuture;

  @override
  void initState() {
    super.initState();
    _checkFuture = _checkPolicy();
  }

  Future<Map<String, dynamic>?> _checkPolicy() async {
    try {
      final info = await PackageInfo.fromPlatform();
      final build = int.tryParse(info.buildNumber) ?? 0;
      final row = await Supabase.instance.client
          .from('astro_app_update_policy')
          .select('minimum_version_code,latest_version_code,force_update,store_url,update_message')
          .eq('id', true)
          .maybeSingle();
      if (row == null) return null;
      final minimum = (row['minimum_version_code'] as num?)?.toInt() ?? 1;
      final forced = row['force_update'] == true && build < minimum;
      if (!forced) return null;
      return <String, dynamic>{
        'store_url': row['store_url']?.toString() ??
            'https://play.google.com/store/apps/details?id=ly.astromobile.store',
        'message': row['update_message']?.toString() ??
            'يتوفر تحديث جديد. يرجى تحديث التطبيق للمتابعة.',
        'build': build,
        'minimum': minimum,
      };
    } catch (error) {
      // Fail open on connectivity/API errors so a temporary outage cannot lock customers out.
      debugPrint('ASTRO_UPDATE_CHECK_ERROR: $error');
      return null;
    }
  }

  Future<void> _openStore(String value) async {
    final uri = Uri.tryParse(value);
    if (uri == null) return;
    await launchUrl(uri, mode: LaunchMode.externalApplication);
  }

  @override
  Widget build(BuildContext context) {
    return FutureBuilder<Map<String, dynamic>?>(
      future: _checkFuture,
      builder: (context, snapshot) {
        if (snapshot.connectionState != ConnectionState.done) {
          return const MaterialApp(
            debugShowCheckedModeBanner: false,
            home: Scaffold(
              backgroundColor: Color(0xFF050B20),
              body: Center(
                child: CircularProgressIndicator(color: Color(0xFF38BDF8)),
              ),
            ),
          );
        }
        final policy = snapshot.data;
        if (policy == null) return widget.child;
        return MaterialApp(
          debugShowCheckedModeBanner: false,
          theme: ThemeData.dark(),
          home: PopScope(
            canPop: false,
            child: Scaffold(
              backgroundColor: const Color(0xFF050B20),
              body: SafeArea(
                child: Center(
                  child: Padding(
                    padding: const EdgeInsets.all(28),
                    child: Column(
                      mainAxisSize: MainAxisSize.min,
                      children: [
                        const Icon(Icons.system_update_alt_rounded,
                            size: 76, color: Color(0xFF38BDF8)),
                        const SizedBox(height: 22),
                        const Text(
                          'تحديث إجباري',
                          style: TextStyle(
                            color: Colors.white,
                            fontSize: 25,
                            fontWeight: FontWeight.bold,
                          ),
                        ),
                        const SizedBox(height: 14),
                        Text(
                          policy['message'].toString(),
                          textAlign: TextAlign.center,
                          style: const TextStyle(
                            color: Colors.white70,
                            fontSize: 16,
                            height: 1.7,
                          ),
                        ),
                        const SizedBox(height: 26),
                        SizedBox(
                          width: double.infinity,
                          child: ElevatedButton.icon(
                            onPressed: () => _openStore(policy['store_url'].toString()),
                            icon: const Icon(Icons.download_rounded),
                            label: const Text('تحديث التطبيق الآن'),
                            style: ElevatedButton.styleFrom(
                              backgroundColor: const Color(0xFF168BFF),
                              foregroundColor: Colors.white,
                              padding: const EdgeInsets.symmetric(vertical: 15),
                            ),
                          ),
                        ),
                        const SizedBox(height: 12),
                        TextButton(
                          onPressed: () => setState(() => _checkFuture = _checkPolicy()),
                          child: const Text('إعادة التحقق'),
                        ),
                      ],
                    ),
                  ),
                ),
              ),
            ),
          ),
        );
      },
    );
  }
}
'''
dest = root / "lib/services/astro_update_gate.dart"
dest.parent.mkdir(parents=True, exist_ok=True)
dest.write_text(gate, encoding="utf-8")

s = main.read_text(encoding="utf-8")
if "AstroUpdateGate" not in s:
    s = s.replace(
        "import 'screens/home_screen.dart';",
        "import 'screens/home_screen.dart';\nimport 'services/astro_update_gate.dart';",
        1,
    )
    old = "runApp(const AstroMobileApp());"
    if old not in s:
        raise SystemExit("Exact runApp anchor missing; refusing to alter startup.")
    s = s.replace(old, "runApp(const AstroUpdateGate(child: AstroMobileApp()));", 1)
main.write_text(s, encoding="utf-8")

verify = main.read_text(encoding="utf-8")
if "AstroUpdateGate(child: AstroMobileApp())" not in verify:
    raise SystemExit("Forced update gate startup verification failed.")
if "astro_app_update_policy" not in dest.read_text(encoding="utf-8"):
    raise SystemExit("Update policy table integration verification failed.")
print("Forced-update gate installed: checks package build number against Supabase policy; fail-open on network errors.")
