-- Prevent customers from forging payment approval or completing reservations
-- through the existing broad own-row UPDATE policy.
create or replace function public.guard_product_reservation_customer_updates()
returns trigger
language plpgsql
set search_path = public
as $$
declare
  balance_rpc_enabled boolean := coalesce(current_setting('astro.reservation_balance_rpc', true), '') = 'on';
  customer_prefix text;
begin
  if auth.uid() is null
     or lower(coalesce(auth.jwt() ->> 'email', '')) = 'ahmedkabar.ak@gmail.com' then
    return new;
  end if;

  if new.user_id is distinct from old.user_id
     or new.product_id is distinct from old.product_id
     or new.product_name is distinct from old.product_name
     or new.customer_name is distinct from old.customer_name
     or new.customer_phone is distinct from old.customer_phone
     or new.quantity is distinct from old.quantity
     or new.unit_price is distinct from old.unit_price
     or new.deposit_amount is distinct from old.deposit_amount
     or new.deposit_paid_at is distinct from old.deposit_paid_at
     or new.admin_note is distinct from old.admin_note
     or new.status is distinct from old.status then
    raise exception 'لا يمكن للعميل تعديل بيانات الحجز أو اعتماد الدفع أو تغيير حالة الحجز.';
  end if;

  if new.deposit_status is distinct from old.deposit_status then
    if new.deposit_amount <= 0
       or new.deposit_status <> 'submitted'
       or old.deposit_status not in ('not_required', 'pending', 'rejected') then
      raise exception 'يمكن للعميل إرسال إيصال العربون للمراجعة فقط؛ اعتماد الدفع من اختصاص الإدارة.';
    end if;
  end if;

  if new.deposit_receipt_url is distinct from old.deposit_receipt_url then
    customer_prefix := 'reservation_deposits/' || auth.uid()::text || '/' || old.id::text || '/';
    if new.deposit_status <> 'submitted'
       or new.deposit_receipt_url is null
       or left(new.deposit_receipt_url, length(customer_prefix)) <> customer_prefix then
      raise exception 'مسار إيصال العربون غير صالح.';
    end if;
  end if;

  if new.deposit_review_note is distinct from old.deposit_review_note
     and new.deposit_review_note is not null then
    raise exception 'ملاحظات مراجعة العربون خاصة بالإدارة.';
  end if;

  if not balance_rpc_enabled and (
       new.remaining_payment_method is distinct from old.remaining_payment_method
    or new.remaining_payment_status is distinct from old.remaining_payment_status
    or new.remaining_receipt_url is distinct from old.remaining_receipt_url
    or new.remaining_payment_review_note is distinct from old.remaining_payment_review_note
    or new.remaining_paid_amount is distinct from old.remaining_paid_amount
    or new.remaining_paid_at is distinct from old.remaining_paid_at
  ) then
    raise exception 'يجب إرسال دفعة المبلغ المتبقي عبر إجراءات الدفع المعتمدة.';
  end if;

  return new;
end;
$$;

drop trigger if exists product_reservations_guard_customer_updates
  on public.product_reservations;

create trigger product_reservations_guard_customer_updates
before update on public.product_reservations
for each row
execute function public.guard_product_reservation_customer_updates();
