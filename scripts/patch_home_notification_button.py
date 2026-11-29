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

/// Customer notification inbox backed by Supabase RLS.
class AstroNotificationsCenterScreen extends StatefulWidget {
  const AstroNotificationsCenterScreen({super.key});

  @override
  State<AstroNotificationsCenterScreen> createState() =>
      _AstroNotificationsCenterScreenState();
}

class _AstroNotificationsCenterScreenState
    extends State<AstroNotificationsCenterScreen> {
  static const Color _background = Color(0xFF050B20);
  static const Color _surface = Color(0xFF0D1940);
  static const Color _accent = Color(0xFF38BDF8);

  late Future<List<Map<String, dynamic>>> _notifications;

  @override
  void initState() {
    super.initState();
    _notifications = _loadNotifications();
  }

  Future<List<Map<String, dynamic>>> _loadNotifications() async {
    final client = Supabase.instance.client;
    final user = client.auth.currentUser;
    if (user == null) return <Map<String, dynamic>>[];
    final rows = await client
        .from('astro_notifications')
        .select('id,title,body,notification_type,data,is_read,created_at')
        .eq('user_id', user.id)
        .order('created_at', ascending: false)
        .limit(100);
    return List<Map<String, dynamic>>.from(rows);
  }

  Future<void> _refresh() async {
    final next = _loadNotifications();
    setState(() => _notifications = next);
    await next;
  }

  Future<void> _markRead(Map<String, dynamic> item) async {
    if (item['is_read'] == true) return;
    try {
      await Supabase.instance.client
          .from('astro_notifications')
          .update({'is_read': true})
          .eq('id', item['id']);
      if (!mounted) return;
      setState(() { item['is_read'] = true; });
    } catch (error) {
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('تعذر تحديث حالة الإشعار')),
      );
    }
  }

  String _dateLabel(dynamic value) {
    final date = DateTime.tryParse(value?.toString() ?? '')?.toLocal();
    if (date == null) return '';
    final day = date.day.toString().padLeft(2, '0');
    final month = date.month.toString().padLeft(2, '0');
    final hour = date.hour.toString().padLeft(2, '0');
    final minute = date.minute.toString().padLeft(2, '0');
    return '$day/$month/${date.year}  $hour:$minute';
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      backgroundColor: _background,
      appBar: AppBar(
        title: const Text('الإشعارات'),
        backgroundColor: _background,
        foregroundColor: Colors.white,
        elevation: 0,
      ),
      body: FutureBuilder<List<Map<String, dynamic>>>(
        future: _notifications,
        builder: (context, snapshot) {
          if (snapshot.connectionState == ConnectionState.waiting) {
            return const Center(child: CircularProgressIndicator(color: _accent));
          }
          if (snapshot.hasError) {
            return Center(
              child: Padding(
                padding: const EdgeInsets.all(24),
                child: Column(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    const Icon(Icons.error_outline, color: Colors.orangeAccent, size: 48),
                    const SizedBox(height: 12),
                    const Text(
                      'تعذر تحميل الإشعارات. تحقق من اتصالك بالإنترنت.',
                      textAlign: TextAlign.center,
                      style: TextStyle(color: Colors.white, fontSize: 16),
                    ),
                    const SizedBox(height: 16),
                    ElevatedButton(onPressed: _refresh, child: const Text('إعادة المحاولة')),
                  ],
                ),
              ),
            );
          }

          final items = snapshot.data ?? <Map<String, dynamic>>[];
          if (items.isEmpty) {
            return RefreshIndicator(
              onRefresh: _refresh,
              color: _accent,
              child: ListView(
                physics: const AlwaysScrollableScrollPhysics(),
                children: const [
                  SizedBox(height: 230),
                  Icon(Icons.notifications_none_rounded, size: 68, color: _accent),
                  SizedBox(height: 18),
                  Center(
                    child: Text(
                      'لا توجد إشعارات حالياً',
                      style: TextStyle(color: Colors.white, fontSize: 19, fontWeight: FontWeight.w600),
                    ),
                  ),
                  SizedBox(height: 12),
                  Center(
                    child: Text(
                      'اسحب الشاشة للأسفل للتحديث',
                      style: TextStyle(color: Colors.white60, fontSize: 13),
                    ),
                  ),
                ],
              ),
            );
          }

          return RefreshIndicator(
            onRefresh: _refresh,
            color: _accent,
            child: ListView.separated(
              physics: const AlwaysScrollableScrollPhysics(),
              padding: const EdgeInsets.all(16),
              itemCount: items.length,
              separatorBuilder: (_, __) => const SizedBox(height: 10),
              itemBuilder: (context, index) {
                final item = items[index];
                final isRead = item['is_read'] == true;
                return Material(
                  color: _surface,
                  borderRadius: BorderRadius.circular(16),
                  child: InkWell(
                    borderRadius: BorderRadius.circular(16),
                    onTap: () => _markRead(item),
                    child: Padding(
                      padding: const EdgeInsets.all(16),
                      child: Row(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Icon(
                            isRead ? Icons.notifications_none : Icons.notifications_active,
                            color: isRead ? Colors.white54 : _accent,
                            size: 28,
                          ),
                          const SizedBox(width: 12),
                          Expanded(
                            child: Column(
                              crossAxisAlignment: CrossAxisAlignment.start,
                              children: [
                                Text(
                                  item['title']?.toString() ?? 'ASTRO MOBILE',
                                  style: TextStyle(
                                    color: Colors.white,
                                    fontWeight: isRead ? FontWeight.w500 : FontWeight.w800,
                                    fontSize: 16,
                                  ),
                                ),
                                const SizedBox(height: 6),
                                Text(
                                  item['body']?.toString() ?? '',
                                  style: const TextStyle(color: Colors.white70, fontSize: 14, height: 1.5),
                                ),
                                const SizedBox(height: 8),
                                Text(
                                  _dateLabel(item['created_at']),
                                  style: const TextStyle(color: Colors.white54, fontSize: 11),
                                ),
                              ],
                            ),
                          ),
                          if (!isRead)
                            Container(
                              width: 8,
                              height: 8,
                              margin: const EdgeInsets.only(top: 6, left: 8),
                              decoration: const BoxDecoration(color: _accent, shape: BoxShape.circle),
                            ),
                        ],
                      ),
                    ),
                  ),
                );
              },
            ),
          );
        },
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
