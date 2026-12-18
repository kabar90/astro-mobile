-- Let customers clear the previous rejection note when submitting a fresh deposit receipt.
-- They still cannot write or alter admin review notes.
create or replace function public.guard_product_reservation_deposit()
returns trigger
language plpgsql
set search_path = public
as $$
declare
  is_admin boolean := coalesce((auth.jwt() ->> 'email') = 'ahmedkabar.ak@gmail.com', false);
  balance_rpc_enabled boolean := coalesce(current_setting('astro.reservation_balance_rpc', true), '') = 'on';
  expected_prefix text;
begin
  if is_admin then
    if new.deposit_status = 'approved' then
      new.deposit_paid_at := coalesce(new.deposit_paid_at, now());
    elsif new.deposit_status in ('pending','submitted','rejected','not_required') then
      new.deposit_paid_at := null;
    end if;
    if new.deposit_amount > 0
       and new.status in ('confirmed','arrived','completed')
       and new.deposit_status <> 'approved' then
      raise exception 'لا يمكن تأكيد الحجز قبل اعتماد إيصال العربون.';
    end if;
  elsif balance_rpc_enabled then
    if auth.uid() is null or old.user_id is distinct from auth.uid() then
      raise exception 'غير مصرح بتعديل هذا الحجز.';
    end if;
    if old.status <> 'arrived'
       or (old.deposit_amount > 0 and old.deposit_status <> 'approved') then
      raise exception 'لا يمكن استكمال الدفع قبل وصول المنتج واعتماد العربون.';
    end if;
    if new.id is distinct from old.id
       or new.product_id is distinct from old.product_id
       or new.product_name is distinct from old.product_name
       or new.user_id is distinct from old.user_id
       or new.customer_name is distinct from old.customer_name
       or new.customer_phone is distinct from old.customer_phone
       or new.quantity is distinct from old.quantity
       or new.unit_price is distinct from old.unit_price
       or new.status is distinct from old.status
       or new.deposit_amount is distinct from old.deposit_amount
       or new.deposit_status is distinct from old.deposit_status
       or new.deposit_receipt_url is distinct from old.deposit_receipt_url
       or new.deposit_review_note is distinct from old.deposit_review_note
       or new.deposit_paid_at is distinct from old.deposit_paid_at
       or new.customer_note is distinct from old.customer_note
       or new.admin_note is distinct from old.admin_note
       or new.created_at is distinct from old.created_at then
      raise exception 'يسمح فقط بتحديث طريقة دفع المبلغ المتبقي.';
    end if;
  else
    if auth.uid() is null or old.user_id is distinct from auth.uid() then
      raise exception 'غير مصرح بتعديل هذا الحجز.';
    end if;
    expected_prefix := 'reservation_deposits/' || auth.uid()::text || '/' || old.id::text || '/';
    if old.deposit_status not in ('pending','rejected')
       or new.deposit_status <> 'submitted'
       or coalesce(new.deposit_receipt_url,'') not like expected_prefix || '%'
       or new.deposit_receipt_url !~* '\\.(jpg|jpeg|png|webp)$' then
      raise exception 'يجب إرفاق إيصال تحويل صحيح لهذا الحجز لإرسال العربون للمراجعة.';
    end if;
    if new.id is distinct from old.id
       or new.product_id is distinct from old.product_id
       or new.product_name is distinct from old.product_name
       or new.user_id is distinct from old.user_id
       or new.customer_name is distinct from old.customer_name
       or new.customer_phone is distinct from old.customer_phone
       or new.quantity is distinct from old.quantity
       or new.unit_price is distinct from old.unit_price
       or new.deposit_amount is distinct from old.deposit_amount
       or new.status is distinct from old.status
       or new.customer_note is distinct from old.customer_note
       or new.admin_note is distinct from old.admin_note
       or (new.deposit_review_note is distinct from old.deposit_review_note
           and new.deposit_review_note is not null)
       or new.deposit_paid_at is distinct from old.deposit_paid_at then
      raise exception 'يسمح فقط بإرسال إيصال دفع العربون.';
    end if;
    new.updated_at := now();
  end if;
  return new;
end;
$$;
