-- A reservation can have only one outstanding remaining-balance payment attempt.
-- Customers may retry only after the admin rejects the previous attempt.
create or replace function public.astro_submit_reservation_balance_cash(p_reservation_id bigint)
returns void language plpgsql security invoker set search_path = public as $$
declare r public.product_reservations%rowtype; paid_deposit numeric; due numeric;
begin
  if auth.uid() is null then raise exception 'يجب تسجيل الدخول لاختيار طريقة الدفع.'; end if;
  select * into r from public.product_reservations where id=p_reservation_id and user_id=auth.uid() for update;
  if not found then raise exception 'الحجز غير موجود في حسابك.'; end if;
  if r.status <> 'arrived' then raise exception 'يمكن استكمال الشراء بعد وصول المنتج إلى المحل فقط.'; end if;
  if r.deposit_amount > 0 and r.deposit_status <> 'approved' then raise exception 'يجب اعتماد العربون أولاً.'; end if;
  if r.remaining_payment_status not in ('not_started','rejected') then
    raise exception 'هناك دفعة قيد المراجعة أو تم اعتمادها بالفعل.';
  end if;
  paid_deposit := case when r.deposit_status='approved' then r.deposit_amount else 0 end;
  due := greatest(r.unit_price*r.quantity-paid_deposit,0);
  if due<=0 then raise exception 'لا يوجد مبلغ متبقٍ على هذا الحجز.'; end if;
  perform set_config('astro.reservation_balance_rpc','on',true);
  update public.product_reservations set remaining_payment_method='cash',
    remaining_payment_status='cash_pending', remaining_receipt_url=null,
    remaining_payment_review_note=null, remaining_paid_amount=0, remaining_paid_at=null,
    updated_at=now() where id=p_reservation_id;
end; $$;

create or replace function public.astro_submit_reservation_balance_transfer(p_reservation_id bigint,p_receipt_path text)
returns void language plpgsql security invoker set search_path = public as $$
declare r public.product_reservations%rowtype; paid_deposit numeric; due numeric; prefix text;
begin
  if auth.uid() is null then raise exception 'يجب تسجيل الدخول لإرسال إيصال التحويل.'; end if;
  prefix := 'reservation_balances/'||auth.uid()::text||'/'||p_reservation_id::text||'/';
  if p_receipt_path is null or left(p_receipt_path,length(prefix))<>prefix then raise exception 'مسار إيصال التحويل غير صالح.'; end if;
  select * into r from public.product_reservations where id=p_reservation_id and user_id=auth.uid() for update;
  if not found then raise exception 'الحجز غير موجود في حسابك.'; end if;
  if r.status <> 'arrived' then raise exception 'يمكن استكمال الشراء بعد وصول المنتج إلى المحل فقط.'; end if;
  if r.deposit_amount > 0 and r.deposit_status <> 'approved' then raise exception 'يجب اعتماد العربون أولاً.'; end if;
  if r.remaining_payment_status not in ('not_started','rejected') then
    raise exception 'هناك دفعة قيد المراجعة أو تم اعتمادها بالفعل.';
  end if;
  paid_deposit := case when r.deposit_status='approved' then r.deposit_amount else 0 end;
  due := greatest(r.unit_price*r.quantity-paid_deposit,0);
  if due<=0 then raise exception 'لا يوجد مبلغ متبقٍ على هذا الحجز.'; end if;
  perform set_config('astro.reservation_balance_rpc','on',true);
  update public.product_reservations set remaining_payment_method='bank_transfer',
    remaining_payment_status='submitted', remaining_receipt_url=p_receipt_path,
    remaining_payment_review_note=null, remaining_paid_amount=0, remaining_paid_at=null,
    updated_at=now() where id=p_reservation_id;
end; $$;

revoke all on function public.astro_submit_reservation_balance_cash(bigint) from public,anon;
revoke all on function public.astro_submit_reservation_balance_transfer(bigint,text) from public,anon;
grant execute on function public.astro_submit_reservation_balance_cash(bigint) to authenticated;
grant execute on function public.astro_submit_reservation_balance_transfer(bigint,text) to authenticated;
