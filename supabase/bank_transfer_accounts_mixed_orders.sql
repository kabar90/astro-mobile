-- Extend mixed product/inquiry-option checkout to retain the selected bank account.
-- The original 9-argument function remains available for already-installed app versions.

create or replace function public.astro_create_mixed_order(
  p_customer_name text,
  p_customer_phone text,
  p_customer_address text,
  p_delivery_method text,
  p_payment_method text,
  p_total_price numeric,
  p_items jsonb,
  p_receipt_path text,
  p_delivery_city text,
  p_bank_account_id bigint
)
returns bigint
language plpgsql
security definer
set search_path to 'public', 'auth'
as $function$
declare
  v_user_id uuid := auth.uid();
  v_order_id bigint;
  v_inquiry record;
  v_inquiry_row public.product_inquiries%rowtype;
  v_item record;
  v_images jsonb;
  v_found boolean;
  v_items_total numeric;
begin
  if v_user_id is null then raise exception 'يجب تسجيل الدخول لإتمام الطلب'; end if;
  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'السلة فارغة';
  end if;
  if exists (
    select 1 from jsonb_array_elements(p_items) x(item)
    where coalesce(x.item->>'item_type', 'product') not in ('product', 'inquiry_option')
      or coalesce(nullif(x.item->>'quantity', '')::integer, 0) < 1
      or coalesce(nullif(x.item->>'unit_price', '')::numeric, -1) < 0
  ) then raise exception 'بيانات أحد عناصر السلة غير صحيحة'; end if;
  if exists (
    select 1 from jsonb_array_elements(p_items) x(item)
    where x.item->>'item_type' = 'inquiry_option'
      and (
        coalesce(x.item->>'inquiry_id', '') = ''
        or coalesce(x.item->>'option_id', '') = ''
        or coalesce(nullif(x.item->>'quantity', '')::integer, 0) <> 1
        or coalesce(x.item->>'product_id', '') <> ''
        or coalesce(x.item->>'image_url', '') = ''
      )
  ) then raise exception 'كل خيار استفسار يجب أن يكون قطعة واحدة وبياناته مكتملة'; end if;
  if exists (
    select 1 from jsonb_array_elements(p_items) x(item)
    where x.item->>'item_type' = 'inquiry_option'
    group by x.item->>'inquiry_id', x.item->>'option_id' having count(*) > 1
  ) then raise exception 'الخيار نفسه مكرر في السلة'; end if;

  select coalesce(sum((x.item->>'unit_price')::numeric * (x.item->>'quantity')::integer), 0)
    into v_items_total from jsonb_array_elements(p_items) x(item);
  if p_total_price is null or abs(p_total_price - v_items_total) > 0.01 then
    raise exception 'إجمالي السلة لا يطابق مجموع عناصرها';
  end if;

  for v_inquiry in
    select distinct (x.item->>'inquiry_id')::bigint as id
    from jsonb_array_elements(p_items) x(item)
    where x.item->>'item_type' = 'inquiry_option' order by 1
  loop
    select * into v_inquiry_row from public.product_inquiries
    where id = v_inquiry.id and user_id = v_user_id for update;
    if not found then raise exception 'الاستفسار غير موجود أو لا يخص حسابك'; end if;
    if v_inquiry_row.status <> 'answered' then raise exception 'لم يعد هذا الاستفسار متاحاً للشراء'; end if;

    for v_item in
      select x.item from jsonb_array_elements(p_items) x(item)
      where x.item->>'item_type' = 'inquiry_option'
        and (x.item->>'inquiry_id')::bigint = v_inquiry.id
    loop
      select exists (
        select 1 from jsonb_array_elements(coalesce(v_inquiry_row.admin_image_items, '[]'::jsonb)) im
        where im->>'option_id' = v_item.item->>'option_id'
          and coalesce(im->>'url', '') <> ''
          and im->>'url' = v_item.item->>'image_url'
          and coalesce(im->>'selected', 'false') <> 'true'
          and (coalesce(im->>'expires_at', '') = '' or (im->>'expires_at')::timestamptz > now())
          and (im->>'price')::numeric = (v_item.item->>'unit_price')::numeric
      ) into v_found;
      if not v_found then raise exception 'أحد خيارات الاستفسار انتهت صلاحيته أو تم حجزه أو تغير سعره'; end if;
    end loop;
  end loop;

  v_order_id := public.astro_create_order(
    p_customer_name, p_customer_phone, p_customer_address,
    p_delivery_method, p_payment_method, p_total_price, p_items,
    p_receipt_path, p_delivery_city, p_bank_account_id
  );

  for v_inquiry in
    select distinct (x.item->>'inquiry_id')::bigint as id
    from jsonb_array_elements(p_items) x(item)
    where x.item->>'item_type' = 'inquiry_option' order by 1
  loop
    select admin_image_items into v_images from public.product_inquiries
    where id = v_inquiry.id and user_id = v_user_id for update;

    select coalesce(jsonb_agg(
      case when exists (
        select 1 from jsonb_array_elements(p_items) x(item)
        where x.item->>'item_type' = 'inquiry_option'
          and (x.item->>'inquiry_id')::bigint = v_inquiry.id
          and x.item->>'option_id' = im.value->>'option_id'
      ) then im.value || jsonb_build_object(
        'selected', true, 'selected_at', now(), 'order_id', v_order_id, 'expires_at', null
      ) else im.value end order by im.ordinality
    ), '[]'::jsonb)
    into v_images
    from jsonb_array_elements(coalesce(v_images, '[]'::jsonb)) with ordinality im(value, ordinality);

    update public.product_inquiries
    set admin_image_items = v_images,
        admin_image_urls = coalesce(
          (select jsonb_agg(value->>'url') from jsonb_array_elements(v_images)
           where coalesce(value->>'url', '') <> ''),
          '[]'::jsonb
        ),
        updated_at = now()
    where id = v_inquiry.id and user_id = v_user_id;
  end loop;

  return v_order_id;
end;
$function$;

revoke all on function public.astro_create_mixed_order(text,text,text,text,text,numeric,jsonb,text,text,bigint) from public, anon;
grant execute on function public.astro_create_mixed_order(text,text,text,text,text,numeric,jsonb,text,text,bigint) to authenticated;
