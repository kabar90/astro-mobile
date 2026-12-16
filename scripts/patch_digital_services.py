from pathlib import Path

root = Path("astro_mobile")
home = root / "lib/screens/home_screen.dart"
pubspec = root / "pubspec.yaml"
source = Path("scripts/digital_services_screen.dart")
target = root / "lib/screens/digital_services_screen.dart"

if not home.is_file() or not pubspec.is_file() or not source.is_file():
    raise SystemExit("Flutter home screen, pubspec, or digital services source is missing.")

target.parent.mkdir(parents=True, exist_ok=True)
target.write_text(source.read_text(encoding="utf-8"), encoding="utf-8")
text = home.read_text(encoding="utf-8")

anchor_import = "import 'service_inquiries_screen.dart';"
if anchor_import not in text:
    raise SystemExit("Service inquiries import anchor is missing.")
if "import 'digital_services_screen.dart';" not in text:
    text = text.replace(anchor_import, anchor_import + "\nimport 'digital_services_screen.dart';", 1)

anchor = """          if (selectedRoot != null &&
              (selectedRoot.name.contains('صيانة') || selectedRoot.name.toLowerCase().contains('soft'))) ...[
            SliverToBoxAdapter("""
if "DigitalServicesScreen()" not in text:
    at = text.find(anchor)
    if at < 0:
        raise SystemExit("Home category insertion anchor is missing.")
    card = """          if (selectedRoot != null &&
              selectedRoot.name.contains('خدمات رقمية')) ...[
            SliverToBoxAdapter(
              child: Padding(
                padding: const EdgeInsets.fromLTRB(16, 12, 16, 8),
                child: Card(
                  elevation: 0,
                  color: Colors.white,
                  shape: RoundedRectangleBorder(
                    borderRadius: BorderRadius.circular(18),
                    side: const BorderSide(color: Color(0xFFE0EAF5)),
                  ),
                  child: ListTile(
                    leading: const CircleAvatar(
                      backgroundColor: Color(0xFFEAF4FF),
                      child: Icon(Icons.bolt_rounded, color: astroBlue),
                    ),
                    title: const Text('الخدمات الرقمية', style: TextStyle(color: astroNavy, fontWeight: FontWeight.w900)),
                    subtitle: const Text('اشتراكات شاهد نت • شحن PUBG • Yalla Ludo'),
                    trailing: const Icon(Icons.arrow_forward_ios_rounded, size: 16, color: astroBlue),
                    onTap: () => Navigator.push(context, MaterialPageRoute(builder: (_) => const DigitalServicesScreen())),
                  ),
                ),
              ),
            ),
          ],
"""
    text = text[:at] + card + text[at:]

home.write_text(text, encoding="utf-8")
print("Digital services screen and category entry installed.")
