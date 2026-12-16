import 'package:flutter/material.dart';
import 'package:image_picker/image_picker.dart';
import 'package:supabase_flutter/supabase_flutter.dart';

// ASTRO DIGITAL SERVICES: manually fulfilled subscriptions and game top-ups.
class DigitalServicesScreen extends StatefulWidget {
  const DigitalServicesScreen({super.key});
  @override
  State<DigitalServicesScreen> createState() => _DigitalServicesScreenState();
}

class _DigitalServicesScreenState extends State<DigitalServicesScreen> {
  final db = Supabase.instance.client;
  final picker = ImagePicker();
  bool loading = true, busy = false;
  String? error;
  List<Map<String, dynamic>> groups = [], services = [], packages = [], orders = [];
  Map<String, dynamic>? group, service;
  final Map<String, TextEditingController> fields = {};
  static const blue = Color(0xFF087EBD), navy = Color(0xFF17264F);

  @override
  void initState() { super.initState(); load(); }
  @override
  void dispose() { for (final c in fields.values) { c.dispose(); } super.dispose(); }

  Future<void> load() async {
    setState(() { loading = true; error = null; });
    try {
      final g = await db.from('digital_service_groups').select('id,name,slug,description').eq('is_active', true).order('sort_order');
      final currentUser = db.auth.currentUser;
      final o = currentUser == null
          ? <Map<String,dynamic>>[]
          : await db.from('digital_service_orders').select('id,service_name_snapshot,package_name_snapshot,total_price,status,payment_status,admin_note').order('created_at', ascending: false).limit(30);
      if (!mounted) return;
      setState(() {
        groups = List<Map<String,dynamic>>.from(g);
        orders = List<Map<String,dynamic>>.from(o);
        group = groups.isEmpty ? null : groups.first;
        loading = false;
      });
      await loadServices();
    } catch (e) { if (mounted) setState(() { loading = false; error = e.toString(); }); }
  }

  Future<void> loadServices() async {
    if (group == null) return;
    final rows = await db.from('digital_services').select('id,name,description,image_url,customer_fields').eq('group_id', group!['id']).eq('is_active', true).order('sort_order');
    if (!mounted) return;
    setState(() { services = List<Map<String,dynamic>>.from(rows); service = null; packages = []; });
  }

  Future<void> chooseService(Map<String,dynamic> s) async {
    for (final c in fields.values) { c.dispose(); }
    fields.clear();
    final defs = (s['customer_fields'] as List? ?? []);
    for (final item in defs) {
      final f = Map<String,dynamic>.from(item as Map);
      fields[f['key'].toString()] = TextEditingController();
    }
    setState(() { service = s; busy = true; packages = []; });
    try {
      final rows = await db.from('digital_service_packages').select('id,name,description,amount_label,price').eq('service_id', s['id']).eq('is_active', true).order('sort_order');
      if (!mounted) return;
      setState(() { packages = List<Map<String,dynamic>>.from(rows); busy = false; });
      await Navigator.push(context, MaterialPageRoute(builder: (_) => _serviceDetailsPage(s)));
    } catch (e) { if (mounted) setState(() { busy = false; error = e.toString(); }); }
  }

  IconData serviceIcon(Map<String,dynamic> s) {
    final key = (s['slug'] ?? s['name'] ?? '').toString().toLowerCase();
    if (key.contains('shahid') || key.contains('شاهد')) return Icons.live_tv_rounded;
    if (key.contains('pubg')) return Icons.sports_esports_rounded;
    if (key.contains('yalla') || key.contains('لودو')) return Icons.casino_rounded;
    return Icons.bolt_rounded;
  }

  Color serviceColor(Map<String,dynamic> s) {
    final key = (s['slug'] ?? s['name'] ?? '').toString().toLowerCase();
    if (key.contains('shahid') || key.contains('شاهد')) return const Color(0xFF6B3DB8);
    if (key.contains('pubg')) return const Color(0xFFD18B24);
    if (key.contains('yalla') || key.contains('لودو')) return const Color(0xFF168B75);
    return blue;
  }

  Widget serviceArtwork(Map<String,dynamic> s) {
    final url = (s['image_url'] ?? '').toString().trim();
    if (url.isNotEmpty) {
      return ClipRRect(borderRadius: BorderRadius.circular(20),child: Image.network(url,width: 72,height: 72,fit: BoxFit.cover,errorBuilder: (_,__,___) => _serviceFallback(s)));
    }
    return _serviceFallback(s);
  }

  Widget _serviceFallback(Map<String,dynamic> s) => Container(
    width: 72,height: 72,
    decoration: BoxDecoration(color: serviceColor(s).withOpacity(.12),borderRadius: BorderRadius.circular(20),border: Border.all(color: serviceColor(s).withOpacity(.25))),
    child: Icon(serviceIcon(s),size: 38,color: serviceColor(s)),
  );

  Widget _serviceDetailsPage(Map<String,dynamic> s) => Scaffold(
    backgroundColor: const Color(0xFFF5F8FC),
    appBar: AppBar(title: Text(s['name'].toString()),backgroundColor: navy,foregroundColor: Colors.white),
    body: ListView(padding: const EdgeInsets.all(18),children: [
      Center(child: serviceArtwork(s)),
      const SizedBox(height: 12),
      Text(s['name'].toString(),textAlign: TextAlign.center,style: const TextStyle(fontSize: 23,fontWeight: FontWeight.w900,color: navy)),
      if ((s['description'] ?? '').toString().isNotEmpty) Padding(padding: const EdgeInsets.only(top:8,bottom:18),child: Text(s['description'].toString(),textAlign: TextAlign.center,style: const TextStyle(color: Color(0xFF53627A),fontSize:15))),
      panel(Column(crossAxisAlignment: CrossAxisAlignment.stretch,children: [
        const Text('البيانات المطلوبة',style: TextStyle(fontSize:18,fontWeight: FontWeight.w900,color: navy)),
        const SizedBox(height:8),
        ...((s['customer_fields'] as List? ?? []).map((raw) {
          final f = Map<String,dynamic>.from(raw as Map), key = f['key'].toString();
          return Padding(padding: const EdgeInsets.only(top:12),child: TextField(
            controller: fields[key],
            keyboardType: f['type']=='email'?TextInputType.emailAddress:(f['type']=='phone'?TextInputType.phone:TextInputType.text),
            decoration: InputDecoration(labelText: f['label'].toString() + (f['required']==true?' *':''),filled:true,fillColor: const Color(0xFFF8FAFD),border: OutlineInputBorder(borderRadius: BorderRadius.circular(12))),
          ));
        })),
      ])),
      const SizedBox(height:16),
      const Text('الباقات والأسعار',style: TextStyle(fontSize:18,fontWeight:FontWeight.w900,color:navy)),
      const SizedBox(height:8),
      if (busy) const Center(child:CircularProgressIndicator()),
      if (!busy && packages.isEmpty) panel(const Text('لا توجد باقات مفعّلة حالياً. يرجى مراجعة المتجر.',style:TextStyle(color:navy))),
      ...packages.map((p) => panel(ListTile(
        contentPadding: EdgeInsets.zero,
        title: Text(p['name'].toString(),style:const TextStyle(fontWeight:FontWeight.w900,color:navy)),
        subtitle: Text((p['description'] ?? p['amount_label'] ?? '').toString(),style:const TextStyle(color:Color(0xFF53627A))),
        trailing: Text((p['price'] as num).toStringAsFixed(2)+' د.ل',style:const TextStyle(color:blue,fontWeight:FontWeight.w900,fontSize:16)),
        onTap: busy ? null : () => createOrder(p),
      ))),
      const SizedBox(height:8),
      const Text('يتم تنفيذ الشحن يدوياً بعد تأكيد التحويل البنكي وإرسال الإيصال.',textAlign:TextAlign.center,style:TextStyle(color:Color(0xFF53627A))),
    ]),
  );

  String statusText(String s) => const {
    'awaiting_payment':'بانتظار الدفع','payment_review':'الإيصال قيد المراجعة',
    'paid':'تم تأكيد الدفع','processing':'جارٍ تنفيذ الشحن','completed':'مكتمل',
    'rejected':'مرفوض','cancelled':'ملغي'
  }[s] ?? s;

  Future<void> createOrder(Map<String,dynamic> p) async {
    final user = db.auth.currentUser;
    if (user == null || service == null) { message('سجّل الدخول أولاً.'); return; }
    final data = <String,String>{};
    for (final item in (service!['customer_fields'] as List? ?? [])) {
      final f = Map<String,dynamic>.from(item as Map);
      final key = f['key'].toString(), value = fields[key]?.text.trim() ?? '';
      if (f['required'] == true && value.isEmpty) { message('يرجى إدخال ' + f['label'].toString()); return; }
      if (value.isNotEmpty) data[key] = value;
    }
    setState(() => busy = true);
    try {
      final row = await db.from('digital_service_orders').insert({
        'user_id': user.id, 'service_id': service!['id'], 'package_id': p['id'], 'customer_data': data
      }).select('id').single();
      if (!mounted) return;
      setState(() => busy = false);
      await loadOrders();
      message('تم إنشاء الطلب رقم #' + row['id'].toString());
      await showPayment(row['id'] as int);
    } catch (e) { if (mounted) setState(() => busy = false); message('تعذر إنشاء الطلب: ' + e.toString()); }
  }

  Future<void> loadOrders() async {
    final rows = await db.from('digital_service_orders').select('id,service_name_snapshot,package_name_snapshot,total_price,status,payment_status,admin_note').order('created_at', ascending: false).limit(30);
    if (mounted) setState(() => orders = List<Map<String,dynamic>>.from(rows));
  }

  Future<void> showPayment(int id) async {
    try {
      final accounts = await db.from('bank_transfer_accounts').select('bank_name,account_holder,branch_name,account_number,iban,account_details').eq('is_active', true).order('sort_order');
      if (!mounted) return;
      if ((accounts as List).isEmpty) { message('لا توجد حسابات مصرفية مفعّلة حالياً.'); return; }
      await showDialog<void>(context: context, builder: (ctx) => AlertDialog(
        title: const Text('تحويل قيمة الخدمة'),
        content: SizedBox(width: double.maxFinite, child: SingleChildScrollView(child: Column(
          mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            const Text('حوّل قيمة الطلب إلى أحد الحسابات التالية، ثم أرفق صورة الإيصال.'),
            const SizedBox(height: 10),
            ...accounts.map((a) => Container(
              margin: const EdgeInsets.only(bottom: 8), padding: const EdgeInsets.all(12),
              decoration: BoxDecoration(color: navy, borderRadius: BorderRadius.circular(12)),
              child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                Text(a['bank_name'].toString(), style: const TextStyle(color: Colors.white,fontWeight: FontWeight.bold)),
                if ((a['account_holder'] ?? '').toString().isNotEmpty) Text('صاحب الحساب: ' + a['account_holder'].toString(),style: const TextStyle(color: Colors.white)),
                if ((a['account_number'] ?? '').toString().isNotEmpty) SelectableText('رقم الحساب: ' + a['account_number'].toString(),style: const TextStyle(color: Colors.white)),
                if ((a['iban'] ?? '').toString().isNotEmpty) SelectableText('IBAN: ' + a['iban'].toString(),style: const TextStyle(color: Colors.white)),
                if ((a['branch_name'] ?? '').toString().isNotEmpty) Text('الفرع: ' + a['branch_name'].toString(),style: const TextStyle(color: Colors.white70)),
                if ((a['account_details'] ?? '').toString().isNotEmpty) Text(a['account_details'].toString(),style: const TextStyle(color: Colors.white70)),
              ]),
            )),
          ],
        ))),
        actions: [
          TextButton(onPressed: () => Navigator.pop(ctx), child: const Text('لاحقاً')),
          FilledButton(onPressed: () { Navigator.pop(ctx); uploadReceipt(id); }, child: const Text('إرفاق الإيصال')),
        ],
      ));
    } catch (e) { message('تعذر تحميل الحسابات: ' + e.toString()); }
  }

  Future<void> uploadReceipt(int id) async {
    final user = db.auth.currentUser;
    if (user == null) return;
    try {
      final file = await picker.pickImage(source: ImageSource.gallery, imageQuality: 82, maxWidth: 1600);
      if (file == null) return;
      final ext = file.name.toLowerCase().split('.').last;
      if (!['jpg','jpeg','png','webp'].contains(ext)) throw Exception('اختر JPG أو PNG أو WEBP.');
      final bytes = await file.readAsBytes();
      if (bytes.isEmpty || bytes.length > 5 * 1024 * 1024) throw Exception('حجم الإيصال يجب ألا يتجاوز 5 ميغابايت.');
      final mime = ext == 'png' ? 'image/png' : (ext == 'webp' ? 'image/webp' : 'image/jpeg');
      final path = user.id + '/' + id.toString() + '/' + DateTime.now().microsecondsSinceEpoch.toString() + '.' + ext;
      await db.storage.from('digital-service-receipts').uploadBinary(path, bytes, fileOptions: FileOptions(contentType: mime, upsert: false));
      try {
        await db.rpc('astro_submit_digital_service_receipt', params: {'p_order_id':id,'p_receipt_path':path});
      } catch (e) { await db.storage.from('digital-service-receipts').remove([path]); rethrow; }
      await loadOrders();
      message('تم إرسال الإيصال. الشحن بعد تأكيد الدفع.');
    } catch (e) { message('تعذر إرسال الإيصال: ' + e.toString()); }
  }

  void message(String s) { if (mounted) ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(s))); }

  Widget panel(Widget child) => Container(
    margin: const EdgeInsets.only(bottom: 10), padding: const EdgeInsets.all(12),
    decoration: BoxDecoration(color: Colors.white,borderRadius: BorderRadius.circular(14),border: Border.all(color: const Color(0xFFE3EAF2))),
    child: child,
  );

  @override
  Widget build(BuildContext context) => Scaffold(
    backgroundColor: const Color(0xFFF5F8FC),
    appBar: AppBar(title: const Text('الخدمات الرقمية'),backgroundColor: navy,foregroundColor: Colors.white),
    body: loading ? const Center(child: CircularProgressIndicator()) : RefreshIndicator(
      onRefresh: load,
      child: ListView(padding: const EdgeInsets.all(16), children: [
        if (error != null) panel(Text(error!,style: const TextStyle(color: Colors.red))),
        const Text('اختر المجموعة',style: TextStyle(fontSize: 17,fontWeight: FontWeight.w900,color: navy)),
        const SizedBox(height: 10),
        Wrap(spacing: 10,runSpacing: 8,children: groups.map((g) => ChoiceChip(
          label: Text(g['name'].toString(),style: const TextStyle(color: navy,fontWeight: FontWeight.w700)), selected: group?['id']==g['id'],
          onSelected: (_) { setState(() { group=g; services=[]; }); loadServices(); },
        )).toList()),
        const SizedBox(height: 22),
        const Text('اختر الخدمة',style: TextStyle(fontSize: 19,fontWeight: FontWeight.w900,color: navy)),
        const SizedBox(height: 12),
        if (services.isEmpty) panel(const Text('لا توجد خدمات مفعّلة في هذه المجموعة حالياً.',style: TextStyle(color: navy))),
        GridView.builder(
          shrinkWrap: true,physics: const NeverScrollableScrollPhysics(),
          itemCount: services.length,gridDelegate: const SliverGridDelegateWithFixedCrossAxisCount(crossAxisCount:2,crossAxisSpacing:12,mainAxisSpacing:12,childAspectRatio:0.92),
          itemBuilder: (context,index) {
            final s=services[index];
            return InkWell(
              borderRadius: BorderRadius.circular(20),
              onTap: busy ? null : () => chooseService(s),
              child: Container(
                padding: const EdgeInsets.all(14),
                decoration: BoxDecoration(color:Colors.white,borderRadius:BorderRadius.circular(20),border:Border.all(color:const Color(0xFFE1E8F1)),boxShadow:[BoxShadow(color:Colors.black.withOpacity(.035),blurRadius:10,offset:const Offset(0,4))]),
                child: Column(mainAxisAlignment:MainAxisAlignment.center,children:[
                  serviceArtwork(s),const SizedBox(height:12),
                  Text(s['name'].toString(),textAlign:TextAlign.center,maxLines:2,overflow:TextOverflow.ellipsis,style:const TextStyle(fontSize:16,fontWeight:FontWeight.w900,color:navy)),
                  const SizedBox(height:5),
                  Text('عرض الباقات والأسعار',textAlign:TextAlign.center,style:TextStyle(fontSize:12,color:serviceColor(s),fontWeight:FontWeight.w700)),
                ]),
              ),
            );
          },
        ),
        const SizedBox(height: 18),
        const Text('طلباتي الرقمية',style: TextStyle(fontSize: 17,fontWeight: FontWeight.w900,color: navy)),
        if (orders.isEmpty) panel(const Text('لا توجد طلبات رقمية حتى الآن.',style: TextStyle(color: navy))),
        ...orders.map((o) => panel(Column(crossAxisAlignment: CrossAxisAlignment.start,children: [
          Text('#' + o['id'].toString() + ' · ' + o['service_name_snapshot'].toString(),style: const TextStyle(fontWeight: FontWeight.w900)),
          Text(o['package_name_snapshot'].toString() + ' · ' + (o['total_price'] as num).toStringAsFixed(2) + ' د.ل'),
          Text(statusText(o['status'].toString()),style: const TextStyle(color: blue,fontWeight: FontWeight.bold)),
          if ((o['admin_note'] ?? '').toString().isNotEmpty) Text('ملاحظة المتجر: ' + o['admin_note'].toString()),
          if (o['status']=='awaiting_payment' && o['payment_status']=='unpaid')
            TextButton.icon(onPressed: () => showPayment(o['id'] as int),icon: const Icon(Icons.receipt_long),label: const Text('إرسال إيصال التحويل')),
        ]))),
      ]),
    ),
  );
}
