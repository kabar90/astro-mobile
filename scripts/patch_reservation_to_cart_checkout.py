from pathlib import Path
root=Path('astro_mobile')
def rep(rel,old,new):
 p=root/rel;s=p.read_text()
 if old not in s: raise SystemExit('Missing patch anchor: '+rel+' '+old[:80])
 p.write_text(s.replace(old,new,1))

p=root/'lib/services/cart_service.dart';s=p.read_text()
s=s.replace("  final String? inquiryDeviceModel;\n  final double? inquiryPrice;\n","  final String? inquiryDeviceModel;\n  final double? inquiryPrice;\n  final int? reservationId;\n  final double? reservationDepositPaid;\n  final double? reservationRemainingTotal;\n")
s=s.replace("    this.imageUrl, this.inquiryDeviceModel, this.inquiryPrice, this.quantity=1});\n  bool get isInquiryOption","    this.imageUrl, this.inquiryDeviceModel, this.inquiryPrice, this.reservationId,\n    this.reservationDepositPaid, this.reservationRemainingTotal, this.quantity=1});\n  bool get isReservation => reservationId != null;\n  bool get isInquiryOption")
s=s.replace("  double get price => isInquiryOption ? (inquiryPrice ?? 0) : (product?.price ?? 0);","  double get price => isInquiryOption ? (inquiryPrice ?? 0) : isReservation ? ((reservationRemainingTotal ?? 0) / quantity) : (product?.price ?? 0);")
s=s.replace("    'inquiry_price': inquiryPrice, 'quantity': quantity,","    'inquiry_price': inquiryPrice, 'reservation_id': reservationId, 'reservation_deposit_paid': reservationDepositPaid, 'reservation_remaining_total': reservationRemainingTotal, 'quantity': quantity,")
s=s.replace("      inquiryPrice: (data['inquiry_price'] as num?)?.toDouble(),\n      quantity:","      inquiryPrice: (data['inquiry_price'] as num?)?.toDouble(),\n      reservationId: (data['reservation_id'] as num?)?.toInt(),\n      reservationDepositPaid: (data['reservation_deposit_paid'] as num?)?.toDouble(),\n      reservationRemainingTotal: (data['reservation_remaining_total'] as num?)?.toDouble(),\n      quantity:")
s=s.replace("  Map<String,dynamic> toOrderJson() => isInquiryOption ? {","  Map<String,dynamic> toOrderJson() => isReservation ? {'item_type':'reservation_product','reservation_id':reservationId,'product_id':product!.id,'product_name':product!.name,'quantity':quantity,'unit_price':price,'color':color,'deposit_paid':reservationDepositPaid,'full_total':product!.price*quantity} : isInquiryOption ? {")
s=s.replace("          !line.isInquiryOption && line.product != null &&\n          preorderIds.contains(line.product!.id));","          !line.isInquiryOption && !line.isReservation && line.product != null &&\n          preorderIds.contains(line.product!.id));")
needle="  bool addInquiryOption({required String inquiryId, required String optionId,"
add="""  bool addReservation({required Product product, required int reservationId, required int quantity, required double depositPaid, required double remainingTotal}) {
    if (reservationId<=0 || quantity<1 || remainingTotal<0 || _items.any((x)=>x.reservationId==reservationId)) return false;
    _items.add(CartLine(product:product,color:null,quantity:quantity,reservationId:reservationId,reservationDepositPaid:depositPaid,reservationRemainingTotal:remainingTotal));
    _persist(); notifyListeners(); return true;
  }

"""
if needle not in s: raise SystemExit('Cart add anchor missing')
s=s.replace(needle,add+needle,1)
s=s.replace("    if(line.isInquiryOption && delta > 0) return;","    if(line.isReservation || (line.isInquiryOption && delta > 0)) return;")
p.write_text(s)

p=root/'lib/screens/checkout_screen.dart';s=p.read_text()
marker="  double get _orderTotal => CartService.instance.total + _deliveryFee;\n"
extra="""  double get _reservationFullTotal => CartService.instance.items.where((x)=>x.isReservation).fold(0.0,(sum,x)=>sum+(x.product!.price*x.quantity));
  double get _reservationDepositTotal => CartService.instance.items.where((x)=>x.isReservation).fold(0.0,(sum,x)=>sum+(x.reservationDepositPaid??0));
"""
if marker not in s: raise SystemExit('checkout getter anchor missing')
s=s.replace(marker,marker+extra,1)
s=s.replace("return items.isNotEmpty && items.every((item) => !item.isInquiryOption && (item.product?.allowPointsPayment ?? false));","return items.isNotEmpty && items.every((item) => !item.isInquiryOption && !item.isReservation && (item.product?.allowPointsPayment ?? false));")
summary="""                      _totalLine('قيمة المنتجات', CartService.instance.total),
                      const SizedBox(height: 8),"""
summary_new="""                      if (_reservationFullTotal > 0) ...[
                        _totalLine('السعر الكامل للأجهزة المحجوزة', _reservationFullTotal),
                        const SizedBox(height: 6),
                        _totalLine('العربون المدفوع مسبقاً', -_reservationDepositTotal),
                        const SizedBox(height: 6),
                        _totalLine('المبلغ المستحق الآن مع بقية السلة', CartService.instance.total),
                      ] else
                        _totalLine('قيمة المنتجات', CartService.instance.total),
                      const SizedBox(height: 8),"""
if summary not in s: raise SystemExit('checkout summary anchor missing')
s=s.replace(summary,summary_new,1)
p.write_text(s)
s=s.replace("_db.rpc('astro_create_mixed_order', params: {","_db.rpc('astro_create_mixed_order_with_reservations', params: {",1);p.write_text(s)
p=root/'lib/screens/bank_transfer_screen.dart';s=p.read_text().replace("_db.rpc('astro_create_mixed_order', params: {","_db.rpc('astro_create_mixed_order_with_reservations', params: {",1);p.write_text(s)

p=root/'lib/screens/account_screen.dart';s=p.read_text()
s=s.replace("import '../services/astro_fcm_service.dart';","import '../services/astro_fcm_service.dart';\nimport '../services/cart_service.dart';\nimport '../models/product.dart';\nimport 'cart_screen.dart';")
s=s.replace("import 'orders_screen.dart';","import 'orders_screen.dart';\nimport '../services/cart_service.dart';\nimport '../models/product.dart';\nimport 'cart_screen.dart';")
s=s.replace(".select('id,product_name,quantity,unit_price,status,deposit_amount,deposit_status,customer_note,admin_note,created_at,updated_at,remaining_payment_method,remaining_payment_status,remaining_receipt_url,remaining_payment_review_note,remaining_paid_amount,remaining_paid_at')",".select('id,product_id,product_name,quantity,unit_price,status,deposit_amount,deposit_status,customer_note,admin_note,created_at,updated_at,remaining_payment_method,remaining_payment_status,remaining_receipt_url,remaining_payment_review_note,remaining_paid_amount,remaining_paid_at,order_id')")
old="""                          if (canPay && paymentState != 'submitted' && paymentState != 'cash_pending') ...[
                            const SizedBox(height: 10),
                            OutlinedButton.icon(onPressed: () => _chooseRemainingCash(row),
                              icon: const Icon(Icons.payments_outlined), label: const Text('الدفع كاش عند الاستلام')),
                            ElevatedButton.icon(onPressed: () => _chooseRemainingTransfer(row),
                              icon: const Icon(Icons.account_balance_rounded), label: const Text('تحويل مصرفي وإرسال الإيصال')),
                          ],"""
new="""                          if (row['order_id'] != null)
                            const Padding(padding: EdgeInsets.only(top: 10), child: Text('تمت إضافة هذا الحجز إلى طلب شراء بالفعل.', style: TextStyle(color: Color(0xFF4ADE80), fontWeight: FontWeight.bold)))
                          else if (canPay && row['deposit_status'] == 'approved' && paymentState != 'submitted' && paymentState != 'cash_pending') ...[
                            const SizedBox(height: 10),
                            ElevatedButton.icon(onPressed: () async {
                              try {
                                final pid=row['product_id']?.toString();
                                if(pid==null || pid.isEmpty) throw Exception('تعذر تحديد المنتج المرتبط بالحجز.');
                                final raw=await Supabase.instance.client.from('products').select().eq('id',int.parse(pid)).single();
                                final productData=Map<String,dynamic>.from(raw)..['price']=(row['unit_price'] as num).toDouble();
                                final product=Product.fromMap(pid,productData);
                                final added=CartService.instance.addReservation(product:product,reservationId:(row['id'] as num).toInt(),quantity:(row['quantity'] as num?)?.toInt()??1,depositPaid:depositPaid,remainingTotal:due.toDouble());
                                if(!mounted) return;
                                ScaffoldMessenger.of(context).showSnackBar(SnackBar(content:Text(added?'تمت إضافة الجهاز إلى السلة مع خصم العربون.':'هذا الحجز موجود بالفعل في السلة.')));
                                await Navigator.push(context,MaterialPageRoute(builder:(_)=>const CartScreen()));
                                await refreshRows();
                              } catch(e) { if(mounted) ScaffoldMessenger.of(context).showSnackBar(SnackBar(content:Text('تعذرت إضافة الحجز إلى السلة: $e'))); }
                            },icon:const Icon(Icons.shopping_cart_checkout_rounded),label:const Text('شراء المنتج — أضف إلى السلة')),
                          ],"""
if old not in s: raise SystemExit('reservation buttons anchor missing')
s=s.replace(old,new,1);p.write_text(s)

p=root/'lib/screens/orders_screen.dart';s=p.read_text()
old="""          _detail('الإجمالي', _money(order['total_price'] ?? order['total'])),
          const SizedBox(height: 8),"""
new="""          _detail('الإجمالي المطلوب في هذا الطلب', _money(order['total_price'] ?? order['total'])),
          if ((order['reservation_full_total'] as num?)?.toDouble() != null && ((order['reservation_full_total'] as num?)?.toDouble() ?? 0) > 0) ...[
            _detail('السعر الكامل للأجهزة المحجوزة', _money(order['reservation_full_total'])),
            _detail('العربون المدفوع والمعتمد', _money(order['reservation_deposit_total'])),
            _detail('المتبقي بعد خصم العربون', _money(((order['reservation_full_total'] as num).toDouble())-((order['reservation_deposit_total'] as num?)?.toDouble()??0))),
          ],
          const SizedBox(height: 8),"""
if old not in s: raise SystemExit('customer order total anchor missing')
s=s.replace(old,new,1)
old2="""                  subtitle: Text('الكمية: ${item['quantity'] ?? 1}${item['color'] == null ? '' : ' • اللون: ${item['color']}'}'),
                  trailing: Text(_money(item['unit_price'])),"""
new2="""                  subtitle: Text(item['reservation_id'] == null
                    ? 'الكمية: ${item['quantity'] ?? 1}${item['color'] == null ? '' : ' • اللون: ${item['color']}'}'
                    : 'حجز رقم #${item['reservation_id']} • السعر الكامل: ${_money(item['reservation_full_total'])} • العربون: ${_money(item['reservation_deposit_paid'])} • المتبقي: ${_money(item['reservation_remaining_total'])}'),
                  trailing: Text(_money(item['unit_price'])),"""
if old2 not in s: raise SystemExit('customer order item anchor missing')
s=s.replace(old2,new2,1)
p.write_text(s)

p=root/'lib/screens/cart_screen.dart';s=p.read_text()
old="""                                      const SizedBox(height: 5),
                                      Text(
                                        '${item.price.toStringAsFixed(2)} د.ل',
                                        style: const TextStyle(
                                            color: astroBlue,
                                            fontSize: 16,
                                            fontWeight: FontWeight.w900),
                                      ),
                                      const SizedBox(height: 8),
                                      Row(
                                        children: [
                                          _quantityButton(
                                            icon: Icons.remove_rounded,
                                            onTap: () => cart.changeQuantity(item, -1),
                                          ),
                                          SizedBox(
                                            width: 34,
                                            child: Text('${item.quantity}',
                                                textAlign: TextAlign.center,
                                                style: const TextStyle(
                                                    color: astroNavy,
                                                    fontWeight: FontWeight.w900)),
                                          ),
                                          _quantityButton(
                                            icon: Icons.add_rounded,
                                            onTap: () => cart.changeQuantity(item, 1),
                                          ),
                                          const Spacer(),
                                          Text(
                                            '${item.total.toStringAsFixed(2)} د.ل',
                                            style: const TextStyle(
                                                color: astroNavy,
                                                fontWeight: FontWeight.w800,
                                                fontSize: 12),
                                          ),
                                        ],
                                      ),"""
new="""                                      const SizedBox(height: 5),
                                      if(item.isReservation) ...[
                                        Text('السعر الكامل: ${(item.product!.price*item.quantity).toStringAsFixed(2)} د.ل',style:const TextStyle(color:Color(0xFF64748B),fontSize:11)),
                                        Text('العربون المدفوع: ${(item.reservationDepositPaid??0).toStringAsFixed(2)} د.ل',style:const TextStyle(color:Color(0xFF0F766E),fontSize:11,fontWeight:FontWeight.bold)),
                                        Text('المتبقي بعد خصم العربون: ${item.total.toStringAsFixed(2)} د.ل',style:const TextStyle(color:astroBlue,fontSize:15,fontWeight:FontWeight.w900)),
                                      ] else Text('${item.price.toStringAsFixed(2)} د.ل',style:const TextStyle(color:astroBlue,fontSize:16,fontWeight:FontWeight.w900)),
                                      const SizedBox(height:8),
                                      Row(children:[
                                        if(!item.isReservation) ...[
                                          _quantityButton(icon:Icons.remove_rounded,onTap:()=>cart.changeQuantity(item,-1)),
                                          SizedBox(width:34,child:Text('${item.quantity}',textAlign:TextAlign.center,style:const TextStyle(color:astroNavy,fontWeight:FontWeight.w900))),
                                          _quantityButton(icon:Icons.add_rounded,onTap:()=>cart.changeQuantity(item,1)),
                                        ] else Text('الكمية: ${item.quantity}',style:const TextStyle(color:astroNavy,fontWeight:FontWeight.w800)),
                                        const Spacer(),
                                        Text('${item.total.toStringAsFixed(2)} د.ل',style:const TextStyle(color:astroNavy,fontWeight:FontWeight.w800,fontSize:12)),
                                      ]),"""
if old not in s: raise SystemExit('cart display anchor missing')
s=s.replace(old,new,1);p.write_text(s)

print('Reservation-to-cart and standard checkout patch applied.')
