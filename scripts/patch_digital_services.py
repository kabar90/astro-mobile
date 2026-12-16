from pathlib import Path

root = Path("astro_mobile")
home = root / "lib/screens/home_screen.dart"
pubspec = root / "pubspec.yaml"
source = Path("scripts/digital_services_screen.dart")
target = root / "lib/screens/digital_services_screen.dart"

if not home.is_file() or not pubspec.is_file() or not source.is_file():
    raise SystemExit("Flutter home screen, pubspec, or digital services source is missing.")

target.parent.mkdir(parents=True, exist_ok=True)
screen_text = source.read_text(encoding="utf-8")
# The generated screen owns its own palette; normalize any stale app-theme aliases
# that are not defined in this standalone State class.
screen_text = screen_text.replace("astroSurfaceAccent", "blue")
target.write_text(screen_text, encoding="utf-8")
if "astroSurfaceAccent" in target.read_text(encoding="utf-8"):
    raise SystemExit("Undefined digital-services theme alias remains.")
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


# Route the real customer-facing category taps directly into the digital-services
# screen; do not leave this category on the ordinary products catalogue.
grid_old = """                          onTap: () => setState(() {
                            categoryPageRootId = item.id;
                            categoryPageSubcategoryId = null;
                          }),"""
grid_new = """                          onTap: () {
                            if (item.name.contains('خدمات رقمية')) {
                              Navigator.push(context, MaterialPageRoute(builder: (_) => const DigitalServicesScreen()));
                              return;
                            }
                            if (item.name.contains('العروض') || item.name.contains('تخفيض')) {
                              Navigator.push(context, MaterialPageRoute(builder: (_) => _AllOffersScreen(products: products)));
                              return;
                            }
                            setState(() {
                              categoryPageRootId = item.id;
                              categoryPageSubcategoryId = null;
                            });
                          },"""
if grid_old in text:
    text = text.replace(grid_old, grid_new, 1)
elif "item.name.contains('خدمات رقمية')" not in text:
    raise SystemExit("All-categories card tap handler anchor is missing.")

carousel_old = """                            onTap: () => setState(() {
                              category = item.name;
                              selectedCategoryId = item.id;
                              selectedSubcategoryId = null;
                              categoryPageRootId = item.id;
                              categoryPageSubcategoryId = null;
                              nav = 1;
                            }),"""
carousel_new = """                            onTap: () {
                              if (item.name.contains('خدمات رقمية')) {
                                Navigator.push(context, MaterialPageRoute(builder: (_) => const DigitalServicesScreen()));
                                return;
                              }
                              if (item.name.contains('العروض') || item.name.contains('تخفيض')) {
                                Navigator.push(context, MaterialPageRoute(builder: (_) => _AllOffersScreen(products: products)));
                                return;
                              }
                              setState(() {
                                category = item.name;
                                selectedCategoryId = item.id;
                                selectedSubcategoryId = null;
                                categoryPageRootId = item.id;
                                categoryPageSubcategoryId = null;
                                nav = 1;
                              });
                            },"""
if carousel_old in text:
    text = text.replace(carousel_old, carousel_new, 1)
elif "category = item.name;" not in text:
    raise SystemExit("Home category carousel tap handler anchor is missing.")

home.write_text(text, encoding="utf-8")
home.write_text(text, encoding="utf-8")
print("Digital services screen and category entry installed.")
