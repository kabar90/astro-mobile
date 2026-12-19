import { createClient } from "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm";
import { SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, ADMIN_EMAIL } from "./supabase-config.js";

const sb = createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY);
const $ = id => document.getElementById(id);
const sectionNames = {17:"الكفرات",34:"لاصقة عدسة الكاميرا",40:"لاصقة الشاشة"};
let activeInquiry = null;
let products = [];
let inquiryImageItems = [];
let inquiryImageUrls = [];

function message(text, error=false) {
  const el=$("inquiryAdminMsg");
  if(el){el.textContent=text;el.style.color=error?"#b42318":"#16734a";}
}
function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
}
async function optimizeInquiryImage(file) {
  if (!file || !file.type.startsWith("image/")) {
    throw new Error("ملف الصورة غير صالح.");
  }

  // نحافظ على GIF المتحرك دون تحويله إلى صورة ثابتة.
  if (file.type === "image/gif") {
    return { file, converted: false, reason: "GIF" };
  }

  let bitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch {
    throw new Error("تعذر قراءة الصورة. جرّب صورة JPG أو PNG أو WebP.");
  }

  try {
    const maxDimension = 1200;
    const scale = Math.min(1, maxDimension / Math.max(bitmap.width, bitmap.height));
    const width = Math.max(1, Math.round(bitmap.width * scale));
    const height = Math.max(1, Math.round(bitmap.height * scale));

    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext("2d", { alpha: false });
    if (!context) throw new Error("المتصفح لا يدعم معالجة الصور.");

    context.fillStyle = "#ffffff";
    context.fillRect(0, 0, width, height);
    context.drawImage(bitmap, 0, 0, width, height);

    const blob = await new Promise((resolve, reject) => {
      canvas.toBlob(
        result => result ? resolve(result) : reject(new Error("فشل إنشاء صورة WebP.")),
        "image/webp",
        0.82
      );
    });

    if (blob.type !== "image/webp" || blob.size < 16) {
      throw new Error("هذا المتصفح لا يدعم تحويل WebP بصورة صحيحة. لم يتم رفع الصورة.");
    }

    const safeBaseName = (file.name.replace(/\.[^.]+$/, "") || "inquiry")
      .replace(/[^a-zA-Z0-9_-]/g, "_");
    const optimizedFile = new File(
      [blob],
      safeBaseName + ".webp",
      { type: "image/webp", lastModified: Date.now() }
    );

    return {
      file: optimizedFile,
      converted: true,
      originalBytes: file.size,
      optimizedBytes: optimizedFile.size,
      width,
      height,
      savedPercent: Math.max(0, Math.round((1 - optimizedFile.size / file.size) * 100))
    };
  } finally {
    bitmap.close?.();
  }
}

async function uploadInquiryImage(file) {
  const { data: sessionData, error: sessionError } = await sb.auth.getSession();
  if (sessionError) throw new Error("تعذر قراءة جلسة المدير: " + sessionError.message);
  const accessToken = sessionData.session?.access_token;
  if (!accessToken) throw new Error("انتهت جلسة المدير. سجّل الدخول مجدداً.");

  const extension = file.type === "image/gif" ? "gif" : "webp";
  const path = "inquiry-replies/" + Date.now() + "-" + crypto.randomUUID() + "." + extension;
  const endpoint = SUPABASE_URL + "/storage/v1/object/products/" + path;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 45000);
  let response;

  try {
    response = await fetch(endpoint, {
      method: "POST",
      headers: {
        "apikey": SUPABASE_PUBLISHABLE_KEY,
        "Authorization": "Bearer " + accessToken,
        "Content-Type": file.type,
        "x-upsert": "false",
        "cache-control": "31536000"
      },
      body: file,
      signal: controller.signal
    });
  } catch (error) {
    if (error.name === "AbortError") throw new Error("انتهت مهلة رفع الصورة بعد 45 ثانية.");
    throw new Error("تعذر الاتصال بخدمة رفع الصور: " + (error.message || error));
  } finally {
    clearTimeout(timeout);
  }

  if (!response.ok) {
    let detail = "";
    try {
      const body = await response.json();
      detail = body.message || body.error || JSON.stringify(body);
    } catch {
      detail = await response.text().catch(() => "");
    }
    throw new Error("فشل رفع الصورة (" + response.status + "): " + (detail || response.statusText));
  }

  const { data } = sb.storage.from("products").getPublicUrl(path);
  if (!data?.publicUrl) throw new Error("تم رفع الصورة لكن تعذر استخراج رابطها.");
  return data.publicUrl;
}
function renderInquiryImages(){
  const host=$("inquiryImagePreview");if(!host)return;host.replaceChildren();
  inquiryImageItems.forEach((item,index)=>{
    const wrap=document.createElement("div");
    wrap.style.cssText="display:flex;align-items:center;gap:10px;padding:8px;margin:8px 0;border:1px solid #dbe3ec;border-radius:12px;background:#fff;flex-wrap:wrap";
    const img=document.createElement("img");img.src=item.url;img.alt="صورة مرفقة";img.style.cssText="width:88px;height:88px;object-fit:cover;border-radius:9px;border:1px solid #ddd";
    const priceWrap=document.createElement("label");priceWrap.textContent="السعر (د.ل)";
    priceWrap.style.cssText="display:flex;flex-direction:column;gap:5px;min-width:130px;flex:1";
    const price=document.createElement("input");price.type="number";price.min="0";price.step="0.01";price.inputMode="decimal";price.placeholder="أدخل السعر";price.value=item.price??"";
    price.addEventListener("input",()=>{inquiryImageItems[index].price=price.value;});
    priceWrap.append(price);
    const remove=document.createElement("button");remove.type="button";remove.textContent="حذف الصورة";
    remove.addEventListener("click",()=>{inquiryImageItems.splice(index,1);renderInquiryImages();});
    wrap.append(img,priceWrap,remove);host.append(wrap);
  });
}
$("inquiryImageFiles")?.addEventListener("change",async()=>{
  const picker=$("inquiryImageFiles");
  const files=[...(picker.files||[])];
  // Clear immediately so a retry cannot re-process the same selection.
  picker.value="";
  if(!files.length)return;
  for(let i=0;i<files.length;i++){
    try{
      $("inquiryImageMsg").textContent="جارٍ تحسين ورفع الصورة "+(i+1)+" من "+files.length+"...";
      const optimized=await optimizeInquiryImage(files[i]);
      if(optimized.converted) $("inquiryImageMsg").textContent="تم تحسين الصورة وتوفير "+optimized.savedPercent+"%؛ جارٍ الرفع...";
      const uploadedUrl=await uploadInquiryImage(optimized.file);
      inquiryImageItems.push({url:uploadedUrl,price:""});
      inquiryImageUrls=inquiryImageItems.map(x=>x.url);
      renderInquiryImages();
      $("inquiryImageMsg").textContent="تم رفع الصورة. أدخل سعرها بجانبها.";
    }catch(e){
      $("inquiryImageMsg").textContent="تعذر رفع الصورة: "+e.message;
      message("تعذر رفع الصورة: "+e.message,true);
    }
  }
});

async function loadInquiries() {
  const list=$("inquiryAdminList");
  if(!list)return;
  list.textContent="جارٍ تحميل الاستفسارات...";
  const {data,error}=await sb.from("product_inquiries")
    .select("id,user_id,category_id,device_model,customer_note,status,admin_reply,recommended_product_ids,admin_image_urls,admin_image_items,created_at")
    .order("created_at",{ascending:false}).limit(100);
  if(error){list.textContent="تعذر تحميل الاستفسارات: "+error.message;return;}
  if(!data?.length){list.textContent="لا توجد استفسارات حتى الآن.";return;}
  list.replaceChildren();
  data.forEach(item=>{
    const card=document.createElement("article");
    card.className="item";
    card.style.cssText="display:block;background:#fff;color:#172033;border:1px solid #ddd;border-radius:12px;padding:14px;margin:12px 0";
    const title=document.createElement("h3");
    title.textContent="#"+item.id+" · "+(sectionNames[item.category_id]||"قسم غير معروف")+" · "+item.device_model;
    const info=document.createElement("p");
    info.textContent="الحالة: "+item.status+" | المستخدم: "+item.user_id+" | "+new Date(item.created_at).toLocaleString("ar-LY");
    const note=document.createElement("p");
    note.textContent=item.customer_note||"لا توجد ملاحظات إضافية.";
    const open=document.createElement("button");
    open.type="button";open.textContent="فتح والرد";
    open.addEventListener("click",()=>openInquiry(item));
    card.append(title,info,note,open);
    list.append(card);
  });
}
async function loadProductsForCategory(categoryId) {
  // The inquiry category IDs are the store subcategory IDs (subcategory_id).
  // Filter by the numeric ID so similarly named categories cannot mix products.
  const {data,error}=await sb.from("products")
    .select("id,name,price,image_url,colors,category,subcategory_id,is_active")
    .eq("is_active",true)
    .eq("subcategory_id",categoryId)
    .order("name");
  if(error)throw error;
  return data||[];
}
async function openInquiry(item) {
  activeInquiry=item;
  $("inquiryAdminList").classList.add("hide");
  $("refreshInquiries").classList.add("hide");
  $("inquiryReplyPanel").classList.remove("hide");
  $("inquiryReplyTitle").textContent="الرد على الاستفسار #"+item.id+" — "+sectionNames[item.category_id]+" — "+item.device_model;
  $("inquiryReplyText").value=item.admin_reply||"";
  const savedItems=Array.isArray(item.admin_image_items)?item.admin_image_items:[];
  inquiryImageItems=savedItems.map(x=>({...x,url:String(x.url||""),price:String(x.price??"")}))
    .filter(x=>x.url);
  if(!inquiryImageItems.length && Array.isArray(item.admin_image_urls)){
    inquiryImageItems=item.admin_image_urls.filter(Boolean).map(url=>({url:String(url),price:""}));
  }
  inquiryImageUrls=inquiryImageItems.map(x=>x.url);
  renderInquiryImages();
  $("inquiryImageFiles").value="";
  $("inquiryImageMsg").textContent="";
  $("inquiryStatus").value=item.status;
  $("inquiryProducts").textContent="جارٍ تحميل المنتجات المتاحة...";
  try{
    products=await loadProductsForCategory(item.category_id);
    const selected=new Set((item.recommended_product_ids||[]).map(String));
    const host=$("inquiryProducts");host.replaceChildren();
    if(!products.length){host.textContent="لا توجد منتجات نشطة مرتبطة باسم هذا القسم حالياً. يمكنك كتابة الرد دون إرفاق منتجات.";return;}
    products.forEach(p=>{
      const label=document.createElement("label");
      label.style.cssText="display:flex;align-items:center;gap:8px;padding:8px;border-bottom:1px solid #eee";
      const input=document.createElement("input");input.type="checkbox";input.value=String(p.id);input.checked=selected.has(String(p.id));
      const img=document.createElement("img");img.src=p.image_url||"";img.alt="";img.width=48;img.height=48;img.style.objectFit="cover";
      const text=document.createElement("span");text.textContent=p.name+" — "+Number(p.price||0).toFixed(2)+" د.ل"+(p.colors?" — "+p.colors:"");
      label.append(input,img,text);host.append(label);
    });
  }catch(e){$("inquiryProducts").textContent="تعذر تحميل المنتجات: "+e.message;}
  message("");
}
$("saveInquiryReply")?.addEventListener("click",async()=>{
  if(!activeInquiry)return;
  const button=$("saveInquiryReply");button.disabled=true;
  try{
    const ids=[...$("inquiryProducts").querySelectorAll('input[type="checkbox"]:checked')].map(x=>x.value);
    const selectedStatus=$("inquiryStatus").value;
    const invalidPrice=inquiryImageItems.some(x=>x.price!==""&&(!Number.isFinite(Number(x.price))||Number(x.price)<0));
    if(invalidPrice)throw new Error("تأكد من صحة أسعار الصور المرفقة.");
    if(inquiryImageItems.some(x=>x.price===""))throw new Error("أدخل سعراً لكل صورة أو احذف الصورة التي لا تريد تسعيرها.");
    const replyText=$("inquiryReplyText").value.trim();
    const hasCustomerReply=Boolean(replyText || inquiryImageItems.length || ids.length);
    // Saving an actual reply while the card is still "in progress" must complete
    // the inquiry; otherwise the notification endpoint correctly refuses to send.
    // Keep an explicit "closed" status untouched.
    const status=selectedStatus==="closed" ? "closed" : (hasCustomerReply ? "answered" : selectedStatus);
    $("inquiryStatus").value=status;
    const expiry=status==="answered"||status==="closed"?new Date(Date.now()+48*60*60*1000).toISOString():null;
    const pricedImages=inquiryImageItems.map(x=>({
      ...x,
      // Stable identity for each temporary offer; retained across admin edits.
      option_id:x.option_id||crypto.randomUUID(),
      url:x.url,
      price:Number(x.price),
      selected:x.selected===true,
      selected_at:x.selected_at||null,
      order_id:x.order_id||null,
      expires_at:x.selected===true?null:(x.expires_at||expiry)
    }));
    const shouldNotify=status==="answered";
    const payload={admin_reply:replyText,status,recommended_product_ids:ids,admin_image_urls:pricedImages.map(x=>x.url),admin_image_items:pricedImages};
    const {error}=await sb.from("product_inquiries").update(payload).eq("id",activeInquiry.id);
    if(error)throw error;
    $("inquiryImageFiles").value="";
    $("inquiryImageMsg").textContent="تم حفظ الصور والرد بنجاح.";
    message("تم حفظ الرد والصور وتحديث حالة الاستفسار.");
    if(shouldNotify){
      const {data:pushResult,error:pushError}=await sb.functions.invoke("astro-fcm-send",{
        body:{action:"send_product_inquiry_reply",inquiry_id:activeInquiry.id}
      });
      if(pushError) {
        message("تم حفظ الرد، لكن تعذر إرسال الإشعار: "+pushError.message,true);
      } else if(pushResult?.already_notified) {
        message("تم حفظ الرد. سبق إرسال إشعار لهذا الاستفسار، ولم نكرر إرساله.");
      } else if(pushResult?.push_sent>0) {
        message("تم حفظ الرد وإرسال إشعار إلى "+pushResult.push_sent+" جهاز للعميل.");
      } else if(pushResult?.inbox_saved) {
        message("تم حفظ الرد. لا يوجد جهاز مسجل لاستقبال الإشعار الفوري؛ حُفظ التنبيه داخل التطبيق.");
      } else {
        message("تم حفظ الرد، لكن لم ينجح إرسال الإشعار. "+(pushResult?.error||"تحقق من سجل الإرسال."),true);
      }
    }
    await loadInquiries();
  }catch(e){message("تعذر حفظ الرد: "+e.message,true);}
  finally{button.disabled=false;}
});
$("refreshInquiries")?.addEventListener("click",loadInquiries);
$("closeInquiryReply")?.addEventListener("click",()=>{
  $("inquiryReplyPanel").classList.add("hide");
  $("inquiryAdminList").classList.remove("hide");
  $("refreshInquiries").classList.remove("hide");
  activeInquiry=null;
});
document.querySelector('nav button[data-view="productInquiries"]')?.addEventListener("click",loadInquiries);
sb.auth.getSession().then(({data,error})=>{
  if(error){message(error.message,true);return;}
  const email=data.session?.user?.email?.toLowerCase();
  if(email===ADMIN_EMAIL.toLowerCase())loadInquiries();
});
sb.auth.onAuthStateChange((_event,session)=>{
  if(session?.user?.email?.toLowerCase()===ADMIN_EMAIL.toLowerCase())loadInquiries();
});
