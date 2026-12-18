-- Complete the remaining balance inside the original product reservation.
-- Existing reservations and deposit records are preserved unchanged.
alter table public.product_reservations
  add column if not exists remaining_payment_method text,
  add column if not exists remaining_payment_status text not null default 'not_started',
  add column if not exists remaining_receipt_url text,
  add column if not exists remaining_payment_review_note text,
  add column if not exists remaining_paid_amount numeric not null default 0,
  add column if not exists remaining_paid_at timestamptz;

alter table public.product_reservations
  drop constraint if exists product_reservations_remaining_payment_method_check,
  add constraint product_reservations_remaining_payment_method_check
    check (remaining_payment_method is null or remaining_payment_method in ('cash', 'bank_transfer')),
  drop constraint if exists product_reservations_remaining_payment_status_check,
  add constraint product_reservations_remaining_payment_status_check
    check (remaining_payment_status in ('not_started', 'cash_pending', 'submitted', 'approved', 'rejected')),
  drop constraint if exists product_reservations_remaining_paid_amount_check,
  add constraint product_reservations_remaining_paid_amount_check check (remaining_paid_amount >= 0);

create or replace function public.astro_submit_reservation_balance_cash(p_reservation_id bigint)
returns void language plpgsql security invoker set search_path = public as $$
declare r public.product_reservations%rowtype; paid_deposit numeric; due numeric;
begin
  if auth.uid() is null then raise exception 'يجب تسجيل الدخول لاختيار طريقة الدفع.'; end if;
  select * into r from public.product_reservations where id=p_reservation_id and user_id=auth.uid() for update;
  if not found then raise exception 'الحجز غير موجود في حسابك.'; end if;
  if r.status <> 'arrived' then raise exception 'يمكن استكمال الشراء بعد وصول المنتج إلى المحل فقط.'; end if;
  if r.deposit_amount > 0 and r.deposit_status <> 'approved' then raise exception 'يجب اعتماد العربون أولاً.'; end if;
  if r.remaining_payment_status='approved' then raise exception 'تم تسديد المبلغ المتبقي بالفعل.'; end if;
  paid_deposit := case when r.deposit_status='approved' then r.deposit_amount else 0 end;
  due := greatest(r.unit_price*r.quantity-paid_deposit,0);
  if due<=0 then raise exception 'لا يوجد مبلغ متبقٍ على هذا الحجز.'; end if;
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
  if r.remaining_payment_status='approved' then raise exception 'تم تسديد المبلغ المتبقي بالفعل.'; end if;
  paid_deposit := case when r.deposit_status='approved' then r.deposit_amount else 0 end;
  due := greatest(r.unit_price*r.quantity-paid_deposit,0);
  if due<=0 then raise exception 'لا يوجد مبلغ متبقٍ على هذا الحجز.'; end if;
  update public.product_reservations set remaining_payment_method='bank_transfer',
    remaining_payment_status='submitted', remaining_receipt_url=p_receipt_path,
    remaining_payment_review_note=null, remaining_paid_amount=0, remaining_paid_at=null,
    updated_at=now() where id=p_reservation_id;
end; $$;

create or replace function public.astro_admin_review_reservation_balance(p_reservation_id bigint,p_action text,p_note text default null)
returns void language plpgsql security invoker set search_path = public as $$
declare r public.product_reservations%rowtype; paid_deposit numeric; due numeric;
begin
  if lower(coalesce(auth.jwt()->>'email','')) <> 'ahmedkabar.ak@gmail.com' then raise exception 'غير مصرح لك بمراجعة دفعات الحجوزات.'; end if;
  select * into r from public.product_reservations where id=p_reservation_id for update;
  if not found then raise exception 'الحجز غير موجود.'; end if;
  if r.status <> 'arrived' then raise exception 'لا يمكن مراجعة الدفعة إلا بعد وصول المنتج.'; end if;
  if r.deposit_amount>0 and r.deposit_status<>'approved' then raise exception 'العربون غير معتمد.'; end if;
  if r.remaining_payment_status='approved' then raise exception 'تم اعتماد الدفعة مسبقاً.'; end if;
  paid_deposit := case when r.deposit_status='approved' then r.deposit_amount else 0 end;
  due := greatest(r.unit_price*r.quantity-paid_deposit,0);
  if due<=0 then raise exception 'لا يوجد مبلغ متبقٍ.'; end if;
  if p_action='approve_transfer' then
    if r.remaining_payment_method<>'bank_transfer' or r.remaining_payment_status<>'submitted' or coalesce(r.remaining_receipt_url,'')='' then raise exception 'لا يوجد إيصال تحويل بانتظار الاعتماد.'; end if;
  elsif p_action='confirm_cash' then
    if r.remaining_payment_method<>'cash' or r.remaining_payment_status<>'cash_pending' then raise exception 'العميل لم يختر الدفع النقدي لهذا الحجز.'; end if;
  elsif p_action='reject' then
    if r.remaining_payment_status not in ('submitted','cash_pending') then raise exception 'لا توجد دفعة بانتظار المراجعة.'; end if;
    update public.product_reservations set remaining_payment_status='rejected',
      remaining_payment_review_note=nullif(btrim(coalesce(p_note,'')),''),
      remaining_paid_amount=0, remaining_paid_at=null, updated_at=now() where id=p_reservation_id;
    return;
  else raise exception 'إجراء مراجعة غير معروف.'; end if;
  update public.product_reservations set remaining_payment_status='approved',
    remaining_payment_review_note=nullif(btrim(coalesce(p_note,'')),''),
    remaining_paid_amount=due, remaining_paid_at=now(), status='completed', updated_at=now()
   where id=p_reservation_id;
end; $$;

create or replace function public.guard_product_reservation_completion()
returns trigger language plpgsql set search_path=public as $$
declare paid_deposit numeric; due numeric;
begin
  if new.status='completed' and old.status is distinct from 'completed' then
    if new.deposit_amount>0 and new.deposit_status<>'approved' then raise exception 'لا يمكن إكمال الحجز قبل اعتماد العربون.'; end if;
    paid_deposit := case when new.deposit_status='approved' then new.deposit_amount else 0 end;
    due := greatest(new.unit_price*new.quantity-paid_deposit,0);
    if due>0 and new.remaining_payment_status<>'approved' then raise exception 'لا يمكن إكمال الحجز قبل تسوية المبلغ المتبقي.'; end if;
  end if;
  return new;
end; $$;

drop trigger if exists product_reservations_guard_completion on public.product_reservations;
create trigger product_reservations_guard_completion before update of status on public.product_reservations
for each row execute function public.guard_product_reservation_completion();

revoke all on function public.astro_submit_reservation_balance_cash(bigint) from public,anon;
revoke all on function public.astro_submit_reservation_balance_transfer(bigint,text) from public,anon;
revoke all on function public.astro_admin_review_reservation_balance(bigint,text,text) from public,anon;
grant execute on function public.astro_submit_reservation_balance_cash(bigint) to authenticated;
grant execute on function public.astro_submit_reservation_balance_transfer(bigint,text) to authenticated;
grant execute on function public.astro_admin_review_reservation_balance(bigint,text,text) to authenticated;

comment on column public.product_reservations.remaining_payment_status is
 'Remaining balance state: not_started, cash_pending, submitted, approved, or rejected.';
comment on column public.product_reservations.remaining_paid_amount is
 'Admin-confirmed remaining balance amount recorded on the original reservation.';
