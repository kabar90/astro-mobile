from pathlib import Path

p = Path("astro_mobile/lib/screens/home_screen.dart")
if not p.is_file():
    raise SystemExit("home_screen.dart not found; refusing notification UI patch.")
s = p.read_text(encoding="utf-8")

if "AstroNotificationsCenterScreen" in s or "tooltip: 'الإشعارات'" in s:
    raise SystemExit("Notification shortcut already exists; refusing duplicate insertion.")

anchor = """            actions: [
              const SizedBox(width: 7),
              AnimatedBuilder(
                animation: CartService.instance,"""
replacement = """            actions: [
              IconButton(
                tooltip: 'الإشعارات',
                icon: const Icon(Icons.notifications_none_rounded),
                onPressed: () => Navigator.push(
                  context,
                  MaterialPageRoute(
                    builder: (_) => const AstroNotificationsCenterScreen(),
                  ),
                ),
              ),
              const SizedBox(width: 7),
              AnimatedBuilder(
                animation: CartService.instance,"""
if anchor not in s:
    raise SystemExit("Exact AppBar actions/cart anchor not found; no files changed.")
s = s.replace(anchor, replacement, 1)

screen = r'''

/// Temporary in-app notification center UI.
/// The persistent notification feed will be connected after its database schema
/// and sender payload contract are verified.
class AstroNotificationsCenterScreen extends StatelessWidget {
  const AstroNotificationsCenterScreen({super.key});

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      backgroundColor: const Color(0xFF050B20),
      appBar: AppBar(
        title: const Text('الإشعارات'),
        backgroundColor: const Color(0xFF050B20),
        foregroundColor: Colors.white,
        elevation: 0,
      ),
      body: Center(
        child: Padding(
          padding: const EdgeInsets.all(24),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: const [
              Icon(
                Icons.notifications_none_rounded,
                size: 64,
                color: const Color(0xFF38BDF8),
              ),
              SizedBox(height: 16),
              Text(
                'لا توجد إشعارات حالياً',
                style: const TextStyle(
                  color: const Color(0xFFFFFFFF),
                  fontSize: 18,
                  fontWeight: FontWeight.w700,
                ),
                textAlign: TextAlign.center,
              ),
            ],
          ),
        ),
      ),
    );
  }
}
'''
s = s.rstrip() + screen + "\n"
p.write_text(s, encoding="utf-8")

check = p.read_text(encoding="utf-8")
for needle in ("tooltip: 'الإشعارات'", "AstroNotificationsCenterScreen", "لا توجد إشعارات حالياً"):
    if needle not in check:
        raise SystemExit(f"Notification UI verification failed: {needle}")
print("Verified: notification bell is added to the home AppBar and opens the in-app notification center screen.")
