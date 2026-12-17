(() => {
const $=id=>document.getElementById(id), email='ahmedkabar.ak@gmail.com';
let groups=[],services=[],packages=[],orders=[],activeOrder=null,editGroup=null,editService=null,editPackage=null,digitalOrdersChannel=null,digitalOrderIds=new Set(),activeTab='orders';
const sb=()=>window.sb||window.supabaseClient;
const say=(s,bad=false)=>{const n=$('dsMsg');if(n){n.textContent=s;n.style.color=bad?'#b42318':'#087eBD';}};
const node=(tag,text)=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=text;return n;};
const btn=(text,fn)=>{const b=node('button',text);b.type='button';b.onclick=e=>fn(e);return b;};
const wrap=(title)=>{const d=node('div');d.style.cssText='border:1px solid #dce5ef;border-radius:12px;padding:14px;margin:12px 0;background:#fff';d.append(node('h3',title));return d;};
const input=(label,id,value='',type='text')=>{const l=node('label',label),i=node('input');i.id=id;i.type=type;i.value=value??'';i.style.cssText='display:block;width:100%;padding:9px;box-sizing:border-box';l.style.display='block';l.append(i);return l;};
const textarea=(label,id,value='')=>{const l=node('label',label),i=node('textarea');i.id=id;i.rows=3;i.value=value??'';i.style.cssText='display:block;width:100%;padding:9px;box-sizing:border-box';l.style.display='block';l.append(i);return l;};
const select=(label,id,opts,value)=>{const l=node('label',label),s=node('select');s.id=id;s.style.cssText='display:block;width:100%;padding:9px';opts.forEach(o=>{const x=node('option',o.label);x.value=o.value;if(String(o.value)===String(value))x.selected=true;s.append(x);});l.style.display='block';l.append(s);return l;};
async function admin(){const u=(await sb().auth.getUser()).data.user;if(!u||(u.email||'').toLowerCase()!==email)throw Error('غير مصرح');}
function init(){
 const nav=document.querySelector('#dash nav'),dash=$('dash');if(!nav||!dash||$('digitalServicesView'))return;
 const b=nav.querySelector('[data-view="digitalServicesView"]')||node('button','الخدمات الرقمية');
 if(!b.isConnected){b.dataset.view='digitalServicesView';nav.append(b);}
 const v=node('section');v.id='digitalServicesView';v.className='card hide';
 v.innerHTML='<h2>إدارة الخدمات الرقمية</h2><p>إدارة المجموعات والخدمات والباقات والأسعار وطلبات الشحن اليدوي.</p><div style="display:flex;gap:8px;flex-wrap:wrap"><button type="button" id="dsReload">تحديث</button><button type="button" id="dsServices">الخدمات</button><button type="button" id="dsPackages">الباقات والأسعار</button><button type="button" id="dsOrders">طلبات العملاء</button></div><p id="dsMsg" role="status"></p><div id="dsWork"></div>';
 dash.append(v);b.onclick=()=>{dash.querySelectorAll(':scope > .card').forEach(x=>x.classList.add('hide'));v.classList.remove('hide');nav.querySelectorAll('button').forEach(x=>x.classList.remove('active'));b.classList.add('active');load();};
 $('dsReload').onclick=()=>load();$('dsServices').onclick=()=>{activeTab='services';renderServices();};$('dsPackages').onclick=()=>{activeTab='packages';renderPackages();};$('dsOrders').onclick=()=>{activeTab='orders';renderOrders();};
}
function subscribeDigitalServiceOrders(){
 if(digitalOrdersChannel)return;
 digitalOrdersChannel=sb().channel('astro-admin-digital-service-orders')
  .on('postgres_changes',{event:'INSERT',schema:'public',table:'digital_service_orders'},payload=>{
   const o=payload.new||{};if(!o.id||digitalOrderIds.has(String(o.id)))return;
   digitalOrderIds.add(String(o.id));
   if(!$('digitalServicesView')?.classList.contains('hide'))load();
  })
  .on('postgres_changes',{event:'UPDATE',schema:'public',table:'digital_service_orders'},payload=>{
   if(!$('digitalServicesView')?.classList.contains('hide'))load();
  })
  .subscribe(status=>{if(status==='CHANNEL_ERROR'||status==='TIMED_OUT')say('تنبيه: الاتصال الفوري بطلبات الخدمات الرقمية غير مستقر.',true);});
}
async function load(){say('جارٍ التحميل...');try{await admin();const r=await Promise.all([sb().from('digital_service_groups').select('*').order('sort_order'),sb().from('digital_services').select('*').order('sort_order'),sb().from('digital_service_packages').select('*').order('sort_order'),sb().from('digital_service_orders').select('*').order('created_at',{ascending:false}).limit(250)]);for(const x of r)if(x.error)throw x.error;groups=r[0].data||[];services=r[1].data||[];packages=r[2].data||[];orders=r[3].data||[];subscribeDigitalServiceOrders();say('تم تحميل البيانات.');if(activeTab==='services')renderServices();else if(activeTab==='packages')renderPackages();else if(activeTab==='groups')renderGroups();else renderOrders();}catch(e){say('تعذر التحميل: '+e.message,true);}}
function renderGroups(){
 const w=$('dsWork');w.replaceChildren();const f=wrap(editGroup?'تعديل مجموعة':'إضافة مجموعة');
 f.append(input('اسم المجموعة','gName',editGroup?.name),input('المعرّف slug','gSlug',editGroup?.slug),input('الوصف','gDesc',editGroup?.description),input('الأيقونة','gIcon',editGroup?.icon||'apps'),input('ترتيب العرض','gSort',editGroup?.sort_order??0,'number'));
 const c=node('input');c.type='checkbox';c.id='gActive';c.checked=editGroup?.is_active??true;const l=node('label',' مفعّلة');l.prepend(c);f.append(l);
 f.append(btn('حفظ المجموعة',saveGroup),btn('إلغاء',()=>{editGroup=null;renderGroups();}));w.append(f);
 const list=wrap('المجموعات الحالية');groups.forEach(g=>{const row=node('div',g.name+' · '+g.slug+' · '+(g.is_active?'مفعّلة':'متوقفة'));row.style.cssText='padding:10px;border-top:1px solid #eee';row.append(btn('تعديل',()=>{editGroup=g;renderGroups();}),btn(g.is_active?'إيقاف':'تفعيل',()=>toggle('digital_service_groups',g.id,!g.is_active)));list.append(row);});w.append(list);
}
async function saveGroup(){const p={name:$('gName').value.trim(),slug:$('gSlug').value.trim(),description:$('gDesc').value.trim()||null,icon:$('gIcon').value.trim()||'apps',sort_order:Number($('gSort').value)||0,is_active:$('gActive').checked,updated_at:new Date().toISOString()};if(!p.name||!p.slug)return say('أدخل الاسم والمعرّف.',true);const q=editGroup?sb().from('digital_service_groups').update(p).eq('id',editGroup.id):sb().from('digital_service_groups').insert(p);const {error}=await q;if(error)return say(error.message,true);editGroup=null;await load();renderGroups();}
function renderServices(){
 const w=$('dsWork');w.replaceChildren();
 if(editService!==null){
  const s=typeof editService==='object'?editService:null;
  const f=wrap(s?'تعديل الخدمة':'إضافة خدمة جديدة');
  const defaultFields=s?.customer_fields||[];
  f.append(input('اسم الخدمة','sName',s?.name),input('المعرّف slug','sSlug',s?.slug),textarea('الوصف','sDesc',s?.description),
   select('مجموعة الخدمة','sGroup',groups.map(g=>({value:g.id,label:g.name})),s?.group_id??groups.find(g=>g.slug==='game-topups')?.id??groups[0]?.id),
   select('نوع الخدمة','sKind',[{value:'game',label:'لعبة – معرّف اللاعب والاسم'},{value:'subscription',label:'اشتراك – تجديد أو حساب جديد'},{value:'card',label:'كرت – إرسال رقم الكرت'}],s?.service_kind??'game'),
   select('طريقة طلب العميل','sInputMode',[{value:'fields',label:'حسب الحقول المحددة أدناه'},{value:'code_only',label:'لا تطلب أي بيانات من العميل'}],s?.customer_input_mode??'fields'));
  const fieldsBox=wrap('حقول بيانات العميل التي ستظهر عند الطلب');
  fieldsBox.id='sCustomerFields';
  fieldsBox.append(node('p','تحكم في البيانات المطلوبة لكل خدمة: معرّف اللاعب، الاسم داخل اللعبة، البريد الإلكتروني، كلمة المرور أو أي حقل آخر.'));
  const fieldRows=node('div');fieldRows.id='sFieldRows';fieldsBox.append(fieldRows);
  (Array.isArray(defaultFields)?defaultFields:[]).forEach(field=>addCustomerField(field));
  fieldsBox.append(btn('+ إضافة حقل للعميل',()=>addCustomerField({key:'',label:'',type:'text',required:true})));
  f.append(fieldsBox,input('رابط صورة الأيقونة','sImage',s?.image_url));
  const pickerLabel=node('label','اختر صورة الأيقونة من الاستوديو');
  pickerLabel.style.cssText='display:block;margin:10px 0;padding:10px;border:1px dashed #087ebd;border-radius:10px;background:#f3f8ff';
  const imagePicker=node('input');
  imagePicker.id='sImageFile';
  imagePicker.type='file';
  imagePicker.accept='image/*';
  imagePicker.setAttribute('accept','image/*');
  imagePicker.style.cssText='display:block;width:100%;padding:12px;margin-top:6px';
  pickerLabel.append(imagePicker);
  f.append(pickerLabel);
  const uploadHint=node('small','اضغط لاختيار صورة من الاستوديو. الصيغ: PNG وJPG وWEBP، بحد أقصى 5 ميغابايت.');uploadHint.style.cssText='display:block;color:#52627a;margin:6px 0';
  const preview=node('img');preview.id='sImagePreview';preview.alt='معاينة أيقونة الخدمة';preview.style.cssText='display:block;width:104px;height:104px;object-fit:contain;border:1px solid #dce5ef;border-radius:20px;margin:10px 0;background:#f5f8fc;padding:5px';preview.src=s?.image_url||'';
  imagePicker.addEventListener('change',()=>{const file=imagePicker.files?.[0];if(file){if(preview.dataset.objectUrl)URL.revokeObjectURL(preview.dataset.objectUrl);preview.dataset.objectUrl=URL.createObjectURL(file);preview.src=preview.dataset.objectUrl;}});
  f.append(uploadHint,preview,btn('رفع صورة الأيقونة',uploadServiceIcon),input('ترتيب العرض','sSort',s?.sort_order??0,'number'));
  const active=node('input');active.type='checkbox';active.id='sActive';active.checked=s?.is_active??true;
  const label=node('label',' الخدمة مفعّلة');label.prepend(active);f.append(label);
  f.append(btn('حفظ الخدمة',saveService),btn('رجوع إلى قائمة الخدمات',()=>{editService=null;renderServices();}));
  w.append(f);return;
 }
 const head=wrap('الخدمات الرقمية');
 head.append(node('p','كل الخدمات في قائمة واحدة. اضغط على أي خدمة لفتح صفحة تعديلها وإضافة صورتها.'));
 head.append(btn('+ إضافة خدمة جديدة',()=>{editService='new';renderServices();}));
 w.append(head);
 services.forEach(s=>{
  const row=node('div');row.style.cssText='display:flex;align-items:center;gap:12px;padding:13px;margin:10px 0;border:1px solid #dce5ef;border-radius:14px;background:#fff;cursor:pointer;box-shadow:0 2px 8px rgba(20,45,75,.04)';
  const image=node('img');image.alt='';image.src=s.image_url||'';image.style.cssText='width:64px;height:64px;object-fit:contain;border-radius:14px;background:#f3f7fc;border:1px solid #e3eaf2;padding:4px;flex-shrink:0';
  if(!s.image_url){image.style.display='none';}
  const details=node('div');details.style.cssText='flex:1;min-width:0';
  const title=node('strong',s.name);title.style.cssText='display:block;font-size:16px;color:#14284b';
  const status=node('small',s.is_active?'مفعّلة':'متوقفة');status.style.color=s.is_active?'#16834a':'#b42318';
  details.append(title,status);
  const edit=btn('تعديل',e=>{
   e.preventDefault();
   e.stopPropagation();
   editService=s;
   activeTab='services';
   say('فتح تعديل الخدمة: '+s.name);
   renderServices();
   const form=$('dsWork')?.firstElementChild;
   if(form)form.scrollIntoView({behavior:'smooth',block:'start'});
  });
  row.append(image,details,edit);
  row.addEventListener('click',e=>{
   if(e.target===edit||edit.contains(e.target))return;
   editService=s;
   activeTab='services';
   renderServices();
  });
  w.append(row);
 });
}
async function uploadServiceIcon(){
 try{
  await admin();
  const file=$('sImageFile')?.files?.[0];
  if(!file)return say('اختر صورة الأيقونة أولاً.',true);
  const allowed=['image/jpeg','image/png','image/webp'];
  if(!allowed.includes(file.type))return say('الصيغ المسموحة: JPG وPNG وWEBP فقط.',true);
  if(file.size>5*1024*1024)return say('حجم الصورة يجب ألا يتجاوز 5 ميغابايت.',true);
  const slug=($('sSlug').value.trim()||'digital-service').replace(/[^a-zA-Z0-9_-]/g,'-');
  const ext=file.type==='image/png'?'png':(file.type==='image/webp'?'webp':'jpg');
  const path='digital-services/'+slug+'/'+Date.now()+'.'+ext;
  say('جارٍ رفع الأيقونة...');
  const {error}=await sb().storage.from('products').upload(path,file,{contentType:file.type,upsert:false});
  if(error)throw error;
  const {data}=sb().storage.from('products').getPublicUrl(path);
  $('sImage').value=data.publicUrl;
  $('sImagePreview').src=data.publicUrl;
  say('تم رفع الأيقونة. اضغط حفظ الخدمة لاعتمادها.');
 }catch(e){say('تعذر رفع الأيقونة: '+e.message,true);}
}
function addCustomerField(field={}){
 const rows=$('sFieldRows');if(!rows)return;
 const row=node('div');row.className='ds-customer-field';row.style.cssText='display:grid;grid-template-columns:repeat(auto-fit,minmax(145px,1fr));gap:8px;padding:10px;margin:8px 0;border:1px solid #e1e8f0;border-radius:10px;background:#f8fbff';
 const key=input('اسم الحقل الداخلي','',field.key||'');key.querySelector('input').className='ds-field-key';
 const label=input('الاسم الظاهر للعميل','',field.label||'');label.querySelector('input').className='ds-field-label';
 const type=select('نوع البيانات','',[{value:'text',label:'نص'},{value:'number',label:'رقم'},{value:'email',label:'بريد إلكتروني'},{value:'password',label:'كلمة مرور'},{value:'tel',label:'رقم هاتف'}],field.type||'text');type.querySelector('select').className='ds-field-type';
 const required=node('label','');const check=node('input');check.type='checkbox';check.className='ds-field-required';check.checked=field.required!==false;required.append(check,node('span',' مطلوب من العميل'));required.style.cssText='display:flex;align-items:center;gap:6px';
 const remove=btn('حذف الحقل',()=>row.remove());row.append(key,label,type,required,remove);rows.append(row);
}
function readCustomerFields(){
 const rows=[...document.querySelectorAll('#sFieldRows .ds-customer-field')];
 const fields=rows.map(row=>({key:row.querySelector('.ds-field-key').value.trim(),label:row.querySelector('.ds-field-label').value.trim(),type:row.querySelector('.ds-field-type').value,required:row.querySelector('.ds-field-required').checked}));
 if(fields.some(x=>!x.key||!x.label))throw Error('أدخل اسم الحقل والاسم الظاهر لكل حقل.');
 if(new Set(fields.map(x=>x.key)).size!==fields.length)throw Error('لا يمكن تكرار اسم الحقل الداخلي.');
 return fields;
}
async function saveService(){let fields;try{fields=readCustomerFields();}catch(e){return say(e.message,true);}const groupId=Number($('sGroup').value);const p={group_id:groupId,name:$('sName').value.trim(),slug:$('sSlug').value.trim(),description:$('sDesc').value.trim()||null,customer_fields:fields,service_kind:$('sKind').value,customer_input_mode:$('sInputMode').value,image_url:$('sImage').value.trim()||null,sort_order:Number($('sSort').value)||0,is_active:$('sActive').checked,fulfillment_type:'manual',updated_at:new Date().toISOString()};if(!p.group_id||!p.name||!p.slug)return say('أكمل البيانات المطلوبة.',true);const q=editService?.id?sb().from('digital_services').update(p).eq('id',editService.id):sb().from('digital_services').insert(p);const {error}=await q;if(error)return say(error.message,true);editService=null;await load();renderServices();}
function renderPackages(){
 const w=$('dsWork');w.replaceChildren();const f=wrap(editPackage?'تعديل باقة':'إضافة باقة');
 f.append(select('الخدمة','pService',services.map(s=>({value:s.id,label:s.name})),editPackage?.service_id??services[0]?.id),
 select('نوع الباقة (خاص بشاهد نت)','pOption',[{value:'standard',label:'باقة عادية'},{value:'shahid_renewal',label:'تجديد حساب شاهد'},{value:'shahid_new',label:'اشتراك حساب شاهد جديد'}],editPackage?.option_key??'standard'),
 input('اسم الباقة','pName',editPackage?.name),input('المدة أو الكمية','pAmount',editPackage?.amount_label),textarea('الوصف','pDesc',editPackage?.description),input('السعر بالدينار الليبي','pPrice',editPackage?.price??'','number'),select('حالة التوفر للعميل','pAvailability',[{value:'available',label:'متوفر'},{value:'coming_soon',label:'قريباً'}],editPackage?.availability_status??'available'),input('ترتيب العرض','pSort',editPackage?.sort_order??0,'number'));
 const c=node('input');c.type='checkbox';c.id='pActive';c.checked=editPackage?.is_active??true;const l=node('label',' مفعّلة');l.prepend(c);f.append(l);
 f.append(btn('حفظ الباقة',savePackage),btn('إلغاء',()=>{editPackage=null;renderPackages();}));w.append(f);
 const list=wrap('الباقات والأسعار');packages.forEach(p=>{const row=node('div',(services.find(s=>s.id===p.service_id)?.name||'')+' · '+p.name+' · '+Number(p.price).toFixed(2)+' د.ل');row.style.cssText='padding:10px;border-top:1px solid #eee';row.append(node('small',p.availability_status==='coming_soon'?' · قريباً':' · متوفر'),btn('تعديل',()=>{editPackage=p;renderPackages();}),btn(p.is_active?'إيقاف':'تفعيل',()=>toggle('digital_service_packages',p.id,!p.is_active)));list.append(row);});w.append(list);
}
async function savePackage(){const price=Number($('pPrice').value),p={service_id:Number($('pService').value),option_key:services.find(s=>s.id===Number($('pService').value))?.slug==='shahid-vip'?$('pOption').value:'standard',name:$('pName').value.trim(),amount_label:$('pAmount').value.trim()||null,description:$('pDesc').value.trim()||null,price,availability_status:$('pAvailability').value,sort_order:Number($('pSort').value)||0,is_active:$('pActive').checked,updated_at:new Date().toISOString()};if(!p.service_id||!p.name||!Number.isFinite(price)||price<0)return say('أدخل اسم الباقة والسعر الصحيح.',true);const q=editPackage?sb().from('digital_service_packages').update(p).eq('id',editPackage.id):sb().from('digital_service_packages').insert(p);const {error}=await q;if(error)return say(error.message,true);editPackage=null;await load();renderPackages();}
async function toggle(table,id,value){const {error}=await sb().from(table).update({is_active:value,updated_at:new Date().toISOString()}).eq('id',id);if(error)return say(error.message,true);await load();}
function renderOrders(){
 const w=$('dsWork');w.replaceChildren();const list=wrap('طلبات العملاء');
 const labels={awaiting_payment:'بانتظار الدفع',payment_review:'مراجعة الإيصال',paid:'مدفوع',processing:'جارٍ التنفيذ',completed:'مكتمل',rejected:'مرفوض',cancelled:'ملغي'};
 orders.forEach(o=>{const row=node('div');row.style.cssText='padding:12px;border-top:1px solid #eee';row.append(node('strong','#'+o.id+' · '+o.service_name_snapshot+' · '+o.package_name_snapshot),node('p',Number(o.total_price).toFixed(2)+' د.ل · '+(labels[o.status]||o.status)+' · الدفع: '+o.payment_status),btn('فتح الطلب',()=>openOrder(o)));list.append(row);});
 if(!orders.length)list.append(node('p','لا توجد طلبات حتى الآن.'));w.append(list);
}
async function openOrder(o){
 activeOrder=o;activeOrder.receiptUrl=null;
 if(o.receipt_path){const r=await sb().storage.from('digital-service-receipts').createSignedUrl(o.receipt_path,3600);activeOrder.receiptUrl=r.data?.signedUrl||null;}
 renderOrders();
 const p=wrap('تفاصيل الطلب #'+o.id);
 p.append(node('p','بيانات العميل: '+JSON.stringify(o.customer_data||{})));
 p.append(node('p','القيمة: '+Number(o.total_price).toFixed(2)+' د.ل | حالة الدفع: '+o.payment_status));
 if(activeOrder.receiptUrl){const a=node('a','فتح إيصال التحويل');a.href=activeOrder.receiptUrl;a.target='_blank';a.rel='noopener';p.append(a);}else p.append(node('p','لا يوجد إيصال مرفق.'));
 p.append(select('حالة الطلب','oStatus',[['awaiting_payment','بانتظار الدفع'],['payment_review','مراجعة الإيصال'],['paid','مدفوع'],['processing','جارٍ التنفيذ'],['completed','مكتمل'],['rejected','مرفوض'],['cancelled','ملغي']].map(x=>({value:x[0],label:x[1]})),o.status));
 p.append(select('حالة الدفع','oPayment',[['unpaid','غير مدفوع'],['submitted','الإيصال مرسل'],['confirmed','مؤكد'],['rejected','مرفوض']].map(x=>({value:x[0],label:x[1]})),o.payment_status));
 const kind=o.service_kind_snapshot||'game';
 const isNewSubscription=kind==='subscription'&&o.customer_data?.account_type==='shahid_new';
 const noteLabel=isNewSubscription?'بيانات الحساب الجديد للعميل (تظهر داخل تفاصيل الطلب فقط)':'ملاحظة للعميل';
 const refLabel=kind==='card'?'رقم كرت التعبئة المرسل للعميل':'مرجع التنفيذ (اختياري)';
 p.append(textarea(noteLabel,'oNote',o.admin_note||''),input(refLabel,'oRef',o.fulfillment_reference||''));
 if(kind==='card')p.append(node('small','أدخل رقم الكرت بعد تأكيد الدفع. لن يكتمل الطلب دون إدخال الرقم.'));
 if(isNewSubscription)p.append(node('small','أدخل بيانات الحساب الجديد هنا. لن تُرسل هذه البيانات ضمن إشعار الهاتف.'));
 p.append(btn('حفظ تحديث الطلب',saveOrder),btn('إغلاق التفاصيل',()=>{activeOrder=null;renderOrders();}));
 $('dsWork').append(p);
}
async function saveOrder(){
 const status=$('oStatus').value,payment=$('oPayment').value;
 if(['paid','processing','completed'].includes(status)&&payment!=='confirmed')return say('لا يمكن تنفيذ الطلب قبل تأكيد الدفع.',true);
 const kind=activeOrder.service_kind_snapshot||'game';
 let adminNote=$('oNote').value.trim();
 const fulfillmentReference=$('oRef').value.trim();
 if(status==='completed'&&payment==='confirmed'){
  if(kind==='card'&&!fulfillmentReference)return say('أدخل رقم الكرت قبل إكمال الطلب.',true);
  if(kind==='subscription'&&activeOrder.customer_data?.account_type==='shahid_new'&&!adminNote)return say('أدخل بيانات الحساب الجديد في ملاحظات المتجر قبل إكمال الطلب.',true);
  if(kind==='game'&&!adminNote)adminNote='تم شحن حسابك بنجاح.';
  if(kind==='subscription'&&activeOrder.customer_data?.account_type!=='shahid_new'&&!adminNote)adminNote='تم تجديد اشتراكك بنجاح.';
 }
 const patch={status,payment_status:payment,admin_note:adminNote||null,fulfillment_reference:fulfillmentReference||null,updated_at:new Date().toISOString()};
 if(payment==='confirmed')patch.payment_confirmed_at=new Date().toISOString();
 if(status==='completed')patch.fulfilled_at=new Date().toISOString();
 const orderId=activeOrder.id;
 const {error}=await sb().from('digital_service_orders').update(patch).eq('id',orderId);
 if(error)return say('تعذر حفظ الطلب: '+error.message,true);
 let notificationMessage='تم حفظ تحديث الطلب.';
 try{
  const push=await sb().functions.invoke('astro-fcm-send',{body:{
   action:'send_digital_service_status',order_id:orderId,user_id:activeOrder.user_id,
   service_name:activeOrder.service_name_snapshot,package_name:activeOrder.package_name_snapshot,
   status,payment_status:payment,admin_note:patch.admin_note
  }});
  if(push.error)throw push.error;
  if(push.data?.inbox_saved) {
   if(Number(push.data.push_sent)>0) notificationMessage += ' وتم إرسال إشعار إلى '+push.data.push_sent+' جهاز.';
   else if(Number(push.data.push_failed)>0) notificationMessage += ' وتم حفظ التنبيه داخل التطبيق، لكن رفض Firebase إرسال الإشعار إلى '+push.data.push_failed+' جهاز.';
   else notificationMessage += ' وتم حفظ التنبيه داخل التطبيق؛ لا يوجد جهاز مسجل حالياً.';
  } else notificationMessage += ' لكن لم يؤكد نظام الإشعارات الحفظ.';
 }catch(e){notificationMessage += ' تعذر إرسال الإشعار: '+(e.message||e);}
 activeOrder=null;await load();renderOrders();say(notificationMessage,notificationMessage.includes('تعذر إرسال'));
}
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',init);else init();
})();