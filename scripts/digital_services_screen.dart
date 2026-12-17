import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:image_picker/image_picker.dart';
import 'package:supabase_flutter/supabase_flutter.dart';

// ASTRO DIGITAL SERVICES: manually fulfilled subscriptions and game top-ups.
// Theme constants are local to this screen (blue/navy); avoid undefined app theme getters.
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
  String selectedShahidType = 'shahid_renewal';
  List<Map<String, dynamic>> services = [], packages = [], orders = [];
  Map<String, dynamic>? service, selectedPackage;
  dynamic _ordersChannel;
  final Map<String, TextEditingController> fields = {};
  static const blue = Color(0xFF45C9F5), navy = Color(0xFF050B20), cardNavy = Color(0xFF101B3D), neonPurple = Color(0xFF8B4DCE), cyan = Color(0xFF35C8F2);

  @override
  void initState() { super.initState(); load(); subscribeOrders(); }
  @override
  void dispose() {
    if (_ordersChannel != null) db.removeChannel(_ordersChannel);
    for (final c in fields.values) { c.dispose(); }
    super.dispose();
  }
  void subscribeOrders() {
    final user = db.auth.currentUser;
    if (user == null) return;
    _ordersChannel = db.channel('astro-digital-orders-${user.id}')
      .onPostgresChanges(
        event: PostgresChangeEvent.all, schema: 'public', table: 'digital_service_orders',
        filter: PostgresChangeFilter(type: PostgresChangeFilterType.eq, column: 'user_id', value: user.id),
        callback: (payload) { loadOrders(); },
      ).subscribe();
  }

  Future<void> load() async {
    setState(() { loading = true; error = null; });
    try {
      final allServices = await db.from('digital_services').select('id,name,slug,description,image_url,customer_fields,customer_input_mode').eq('is_active', true).order('sort_order');
      final currentUser = db.auth.currentUser;
      final o = currentUser == null
          ? <Map<String,dynamic>>[]
          : await db.from('digital_service_orders').select('id,service_name_snapshot,package_name_snapshot,service_kind_snapshot,total_price,status,payment_status,admin_note,fulfillment_reference,created_at,updated_at').order('created_at', ascending: false).limit(30);
      if (!mounted) return;
      setState(() {
        services = List<Map<String,dynamic>>.from(allServices);
        orders = List<Map<String,dynamic>>.from(o);
        loading = false;
      });
    } catch (e) { if (mounted) setState(() { loading = false; error = e.toString(); }); }
  }

  Future<void> chooseService(Map<String,dynamic> s) async {
    for (final c in fields.values) { c.dispose(); }
    fields.clear();
    final defs = (s['customer_fields'] as List? ?? []);
    for (final item in defs) {
      final f = Map<String,dynamic>.from(item as Map);
      fields[f['key'].toString()] = TextEditingController();
    }
    setState(() { service = s; selectedPackage = null; selectedShahidType = 'shahid_renewal'; busy = true; packages = []; });
    try {
      final rows = await db.from('digital_service_packages').select('id,name,description,amount_label,price,option_key,availability_status').eq('service_id', s['id']).eq('is_active', true).order('sort_order');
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
    width: 84,height: 84,
    decoration: BoxDecoration(color: const Color(0xFF18264F),borderRadius: BorderRadius.circular(24),border: Border.all(color: cyan.withOpacity(.85),width: 1.5),boxShadow: [BoxShadow(color: cyan.withOpacity(.12),blurRadius: 12)]),
    child: Icon(serviceIcon(s),size: 42,color: serviceColor(s)),
  );

  Widget _serviceDetailsPage(Map<String,dynamic> s) => AnnotatedRegion<SystemUiOverlayStyle>(
    value: const SystemUiOverlayStyle(statusBarColor: navy,statusBarIconBrightness: Brightness.light,systemNavigationBarColor: navy,systemNavigationBarIconBrightness: Brightness.light,systemNavigationBarDividerColor: navy,systemNavigationBarContrastEnforced: false),
    child: Scaffold(
    backgroundColor: navy,
    appBar: AppBar(title: Text(s['name'].toString()),backgroundColor: navy,foregroundColor: Colors.white,elevation: 0),
    body: StatefulBuilder(builder: (context, refreshDetails) => ListView(padding: const EdgeInsets.fromLTRB(18,18,18,36),children: [
      if (s['customer_input_mode'] != 'code_only' && s['slug'] == 'shahid-vip') ...[
        const Text('نوع الاشتراك',style: TextStyle(fontSize:18,fontWeight:FontWeight.w900,color:Colors.white)),
        const SizedBox(height:10),
        panel(Column(children:[
          RadioListTile<String>(value:'shahid_renewal',groupValue:selectedShahidType,activeColor:cyan,title:const Text('تجديد حساب',style:TextStyle(color:Colors.white,fontWeight:FontWeight.bold)),subtitle:const Text('أدخل البريد الإلكتروني وكلمة المرور للحساب الحالي',style:TextStyle(color:Color(0xFFB8C6E2))),onChanged:(v){if(v!=null)refreshDetails(() { selectedShahidType = v; selectedPackage = null; });}),
          RadioListTile<String>(value:'shahid_new',groupValue:selectedShahidType,activeColor:cyan,title:const Text('اشتراك حساب جديد',style:TextStyle(color:Colors.white,fontWeight:FontWeight.bold)),subtitle:const Text('اشتراك جديد دون بيانات حساب حالي',style:TextStyle(color:Color(0xFFB8C6E2))),onChanged:(v){if(v!=null)refreshDetails(() { selectedShahidType = v; selectedPackage = null; });}),
        ])),
        const SizedBox(height:16),
      ],
      Center(child: serviceArtwork(s)),
      const SizedBox(height: 12),
      Text(s['name'].toString(),textAlign: TextAlign.center,style: const TextStyle(fontSize: 23,fontWeight: FontWeight.w900,color: Colors.white)),
      if ((s['description'] ?? '').toString().isNotEmpty) Padding(padding: const EdgeInsets.only(top:8,bottom:18),child: Text(s['description'].toString(),textAlign: TextAlign.center,style: const TextStyle(color: Color(0xFFB8C6E2),fontSize:15))),
      if (s['customer_input_mode'] == 'code_only') panel(const Row(crossAxisAlignment: CrossAxisAlignment.start, children: [Icon(Icons.confirmation_number_outlined,color:cyan),SizedBox(width:8),Expanded(child:Text('هذه الخدمة لا تحتاج أي بيانات من العميل. بعد تأكيد الدفع سنرسل لك كود التعبئة.',style:TextStyle(color:Color(0xFFB8C6E2),fontWeight:FontWeight.w700)))])),
      if (s['customer_input_mode'] != 'code_only' && (s['customer_fields'] as List? ?? []).any((raw) {
        final f = Map<String,dynamic>.from(raw as Map);
        return f['visible_when'] == null || f['visible_when'] == selectedShahidType;
      })) panel(Column(crossAxisAlignment: CrossAxisAlignment.stretch,children: [
        const Text('البيانات المطلوبة',style: TextStyle(fontSize:18,fontWeight: FontWeight.w900,color: Colors.white)),
        const SizedBox(height:8),
        ...((s['customer_fields'] as List? ?? []).map((raw) {
          final f = Map<String,dynamic>.from(raw as Map), key = f['key'].toString();
          if (f['visible_when'] != null && f['visible_when'] != selectedShahidType) return const SizedBox.shrink();
          return Padding(padding: const EdgeInsets.only(top:12),child: TextField(
            controller: fields[key],
            keyboardType: f['type']=='email'?TextInputType.emailAddress:(f['type']=='phone'?TextInputType.phone:TextInputType.text),
            style: const TextStyle(color: Colors.white,fontSize:16),
            obscureText: f['type']=='password',
            cursorColor: cyan,
            decoration: InputDecoration(labelText: f['label'].toString() + (f['required']==true?' *':''),labelStyle: const TextStyle(color: Color(0xFFB8C6E2)),hintStyle: const TextStyle(color: Color(0xFF8292B2)),filled:true,fillColor: const Color(0xFF101B3D),enabledBorder: OutlineInputBorder(borderRadius: BorderRadius.circular(16),borderSide: BorderSide(color: neonPurple.withOpacity(.8))),focusedBorder: OutlineInputBorder(borderRadius: BorderRadius.circular(16),borderSide: const BorderSide(color: cyan,width:1.7))),
          ));
        })),
      ])),
      const SizedBox(height:16),
      const Text('الباقات والأسعار',style: TextStyle(fontSize:18,fontWeight:FontWeight.w900,color:Colors.white)),
      const SizedBox(height:8),
      if (busy) const Center(child:CircularProgressIndicator()),
      if (!busy && packages.where((p) => s['slug'] != 'shahid-vip' || p['option_key'] == selectedShahidType).isEmpty) panel(const Text('لا توجد باقات مفعّلة لهذا النوع حالياً. يرجى مراجعة المتجر.',style:TextStyle(color:Color(0xFFB8C6E2)))),
      ...packages.where((p) => s['slug'] != 'shahid-vip' || p['option_key'] == selectedShahidType).map((p) {
        final comingSoon = p['availability_status'] == 'coming_soon';
        return panel(ListTile(
          contentPadding: EdgeInsets.zero,
          leading: Icon(comingSoon ? Icons.schedule_rounded : (selectedPackage?['id'] == p['id'] ? Icons.radio_button_checked : Icons.radio_button_off),color: comingSoon ? const Color(0xFFFFC46B) : (selectedPackage?['id'] == p['id'] ? cyan : const Color(0xFFB8C6E2))),
          title: Text(p['name'].toString(),style:const TextStyle(fontWeight:FontWeight.w900,color:Colors.white)),
          subtitle: Text((p['description'] ?? p['amount_label'] ?? '').toString(),style:const TextStyle(color:Color(0xFFB8C6E2))),
          trailing: comingSoon
              ? const Text('قريباً',style:TextStyle(color:Color(0xFFFFC46B),fontWeight:FontWeight.w900,fontSize:15))
              : Column(mainAxisAlignment:MainAxisAlignment.center,crossAxisAlignment:CrossAxisAlignment.end,children:[
                  Text((p['price'] as num).toStringAsFixed(2)+' د.ل',style:const TextStyle(color:cyan,fontWeight:FontWeight.w900,fontSize:15)),
                  const Text('متوفر',style:TextStyle(color:Color(0xFF65D69A),fontWeight:FontWeight.bold,fontSize:11)),
                ]),
          onTap: (busy || comingSoon) ? null : () => refreshDetails(() => selectedPackage = p),
        ));
      }),
      if (selectedPackage != null) ...[
        const SizedBox(height:12),
        SizedBox(width:double.infinity,child:FilledButton.icon(
          style:FilledButton.styleFrom(backgroundColor:cyan,foregroundColor:navy,padding:const EdgeInsets.symmetric(vertical:16),shape:RoundedRectangleBorder(borderRadius:BorderRadius.circular(16))),
          onPressed:busy ? null : () => createOrder(selectedPackage!),
          icon:const Icon(Icons.account_balance_wallet_outlined),
          label:const Text('متابعة إلى الدفع وإرسال الطلب',style:TextStyle(fontWeight:FontWeight.w900,fontSize:16)),
        )),
      ],
      const SizedBox(height:8),
      const Text('يتم تنفيذ الشحن يدوياً بعد تأكيد التحويل البنكي وإرسال الإيصال.',textAlign:TextAlign.center,style:TextStyle(color:Color(0xFFB8C6E2))),
    ])),
  ));

  String paymentText(String s) => const {
    'unpaid':'بانتظار التحويل','submitted':'الإيصال قيد المراجعة',
    'confirmed':'تم تأكيد الدفع','rejected':'الإيصال مرفوض'
  }[s] ?? s;

  String statusText(String s) => const {
    'awaiting_payment':'بانتظار الدفع','payment_review':'الإيصال قيد المراجعة',
    'paid':'تم تأكيد الدفع','processing':'جارٍ تنفيذ الشحن','completed':'مكتمل',
    'rejected':'مرفوض','cancelled':'ملغي'
  }[s] ?? s;

  Future<void> createOrder(Map<String,dynamic> p) async {
    final user = db.auth.currentUser;
    if (user == null || service == null) { message('سجّل الدخول أولاً.'); return; }
    final data = <String,String>{};
    if (service!['slug'] == 'shahid-vip') data['account_type'] = selectedShahidType;
    for (final item in (service!['customer_fields'] as List? ?? [])) {
      final f = Map<String,dynamic>.from(item as Map);
      if (f['visible_when'] != null && f['visible_when'] != selectedShahidType) continue;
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
    final rows = await db.from('digital_service_orders').select('id,service_name_snapshot,package_name_snapshot,total_price,status,payment_status,admin_note,fulfillment_reference,created_at,updated_at').order('created_at', ascending: false).limit(30);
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

  Widget _myOrdersPage() => AnnotatedRegion<SystemUiOverlayStyle>(
    value: const SystemUiOverlayStyle(statusBarColor: navy,statusBarIconBrightness: Brightness.light,systemNavigationBarColor: navy,systemNavigationBarIconBrightness: Brightness.light,systemNavigationBarContrastEnforced: false),
    child: Scaffold(
      backgroundColor: navy,
      appBar: AppBar(title: const Text('طلباتي الرقمية'),backgroundColor: navy,foregroundColor: Colors.white,elevation: 0),
      body: RefreshIndicator(onRefresh: loadOrders,child: ListView(padding: const EdgeInsets.all(16),children: [
        const Text('تابع حالة الدفع وتنفيذ كل طلب من هنا. يتم تحديث القائمة تلقائياً عند تغيير الحالة.',style:TextStyle(color:Color(0xFFB8C6E2))),
        const SizedBox(height:12),
        if(orders.isEmpty) panel(const Text('لا توجد طلبات رقمية حتى الآن.',style:TextStyle(color:Colors.white))),
        ...orders.map((o) => panel(Column(crossAxisAlignment:CrossAxisAlignment.start,children:[
          Text('طلب رقم #${o['id']} · ${o['service_name_snapshot']}',style:const TextStyle(color:Colors.white,fontWeight:FontWeight.w900,fontSize:17)),
          const SizedBox(height:6),
          Text(o['package_name_snapshot'].toString()+' · '+(o['total_price'] as num).toStringAsFixed(2)+' د.ل',style:const TextStyle(color:Color(0xFFB8C6E2))),
          const Divider(color:Color(0xFF34436A)),
          _orderInfo('حالة الطلب',statusText(o['status'].toString()),cyan),
          _orderInfo('حالة الدفع',paymentText(o['payment_status'].toString()),const Color(0xFFB69AE8)),
          if((o['admin_note']??'').toString().trim().isNotEmpty) _orderInfo('ملاحظة المتجر',o['admin_note'].toString(),Colors.white),
          if((o['fulfillment_reference']??'').toString().trim().isNotEmpty) _orderInfo(o['service_kind_snapshot']=='card'?'رقم الكرت':'مرجع التنفيذ',o['fulfillment_reference'].toString(),Colors.white),
          if(o['status']=='awaiting_payment' && o['payment_status']=='unpaid')
            Align(alignment:Alignment.centerRight,child:TextButton.icon(onPressed:()=>showPayment(o['id'] as int),icon:const Icon(Icons.receipt_long,color:cyan),label:const Text('عرض بيانات التحويل وإرسال الإيصال',style:TextStyle(color:cyan)))),
        ]))),
      ])),
    ),
  );

  Widget _orderInfo(String label,String value,Color color) => Padding(
    padding:const EdgeInsets.symmetric(vertical:4),
    child:Row(crossAxisAlignment:CrossAxisAlignment.start,children:[
      SizedBox(width:105,child:Text(label,style:const TextStyle(color:Color(0xFF9AA9C8)))),
      Expanded(child:SelectableText(value,style:TextStyle(color:color,fontWeight:FontWeight.w700))),
    ]),
  );

  void message(String s) { if (mounted) ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(s))); }

  Widget panel(Widget child) => Container(
    margin: const EdgeInsets.only(bottom: 10), padding: const EdgeInsets.all(12),
    decoration: BoxDecoration(color: cardNavy,borderRadius: BorderRadius.circular(18),border: Border.all(color: neonPurple.withOpacity(.8),width:1.2),boxShadow:[BoxShadow(color: neonPurple.withOpacity(.08),blurRadius:10,offset:const Offset(0,3))]),
    child: child,
  );

  @override
  Widget build(BuildContext context) => AnnotatedRegion<SystemUiOverlayStyle>(
    value: const SystemUiOverlayStyle(statusBarColor: navy,statusBarIconBrightness: Brightness.light,systemNavigationBarColor: navy,systemNavigationBarIconBrightness: Brightness.light,systemNavigationBarDividerColor: navy,systemNavigationBarContrastEnforced: false),
    child: Scaffold(
    backgroundColor: navy,
    appBar: AppBar(title: const Text('الخدمات الرقمية'),backgroundColor: navy,foregroundColor: Colors.white,elevation: 0,actions:[IconButton(tooltip:'طلباتي الرقمية',onPressed:()=>Navigator.push(context,MaterialPageRoute(builder:(_) => _myOrdersPage())),icon:const Icon(Icons.receipt_long_rounded))]),
    body: loading ? const Center(child: CircularProgressIndicator()) : RefreshIndicator(
      onRefresh: load,
      child: ListView(padding: const EdgeInsets.all(16), children: [
        if (error != null) panel(Text(error!,style: const TextStyle(color: Colors.red))),
        const Text('اختر الخدمة',style: TextStyle(fontSize: 20,fontWeight: FontWeight.w900,color: Colors.white)),
        const SizedBox(height: 3),
        const Text('اختر الخدمة لعرض المتطلبات والباقات',style: TextStyle(fontSize: 13,color: Color(0xFF9AA9C8))),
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
                decoration: BoxDecoration(color:cardNavy,borderRadius:BorderRadius.circular(26),border:Border.all(color:neonPurple,width:1.5),boxShadow:[BoxShadow(color:neonPurple.withOpacity(.16),blurRadius:14,offset:const Offset(0,5))]),
                child: Column(mainAxisAlignment:MainAxisAlignment.center,children:[
                  Container(padding: const EdgeInsets.all(7),decoration: BoxDecoration(color: const Color(0xFF101B3D),borderRadius: BorderRadius.circular(28),border: Border.all(color: cyan.withOpacity(.55),width: 1.2)),child: serviceArtwork(s)),const SizedBox(height:12),
                  Text(s['name'].toString(),textAlign:TextAlign.center,maxLines:2,overflow:TextOverflow.ellipsis,style:const TextStyle(fontSize:16,fontWeight:FontWeight.w900,color:Colors.white)),
                  const SizedBox(height:5),
                  Text('عرض الباقات والأسعار',textAlign:TextAlign.center,style:const TextStyle(fontSize:12,color:cyan,fontWeight:FontWeight.w700)),
                ]),
              ),
            );
          },
        ),
        const SizedBox(height: 18),
        SizedBox(width:double.infinity,child:OutlinedButton.icon(
          style:OutlinedButton.styleFrom(foregroundColor:cyan,side:const BorderSide(color:neonPurple),padding:const EdgeInsets.symmetric(vertical:14)),
          onPressed:() => Navigator.push(context,MaterialPageRoute(builder:(_) => _myOrdersPage())),
          icon:const Icon(Icons.receipt_long),label:Text('طلباتي الرقمية (${orders.length})',style:const TextStyle(fontWeight:FontWeight.w900)),
        )),
      ]),
    ),
  ));
}

// Digital order tracking: dedicated customer history, realtime status refresh, payment and fulfillment details.
