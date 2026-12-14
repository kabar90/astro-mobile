-- ASTRO MOBILE: validate preorder reservations and snapshot the live product price.
-- Safe to run repeatedly. Existing reservation records are not modified.

create or replace function public.validate_product_reservation()
returns trigger
language plpgsql
set search_path = public
as $$
declare
  selected_product public.products%rowtype;
begin
  if new.product_id is null then
    raise exception 'يجب اختيار منتج صالح للحجز.';
  end if;

  select *
    into selected_product
    from public.products
   where id = new.product_id
     and is_active = true;

  if not found then
    raise exception 'هذا المنتج غير متاح للحجز حالياً.';
  end if;

  if selected_product.availability_type is distinct from 'preorder' then
    raise exception 'هذا المنتج غير مخصص للحجز المسبق.';
  end if;

  if new.quantity is null or new.quantity < 1 or new.quantity > 99 then
    raise exception 'الكمية يجب أن تكون بين 1 و99.';
  end if;

  new.product_name := selected_product.name;
  new.unit_price := coalesce(selected_product.price, 0);

  if new.customer_name is null
     or char_length(btrim(new.customer_name)) not between 2 and 120 then
    raise exception 'يرجى إدخال اسم صحيح.';
  end if;

  if new.customer_phone is null
     or char_length(btrim(new.customer_phone)) not between 5 and 40 then
    raise exception 'يرجى إدخال رقم هاتف صحيح.';
  end if;

  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists product_reservations_validate_before_insert
  on public.product_reservations;

create trigger product_reservations_validate_before_insert
before insert on public.product_reservations
for each row
execute function public.validate_product_reservation();

drop policy if exists "Public can create product reservations"
  on public.product_reservations;

create policy "Public can create product reservations"
  on public.product_reservations
  for insert
  to anon, authenticated
  with check (
    char_length(btrim(customer_name)) between 2 and 120
    and char_length(btrim(customer_phone)) between 5 and 40
    and quantity between 1 and 99
    and unit_price >= 0
    and (
      ((select auth.uid()) is null and user_id is null)
      or
      ((select auth.uid()) is not null and (user_id is null or user_id = (select auth.uid())))
    )
  );

grant select, insert, update on public.product_reservations to authenticated;
grant insert on public.product_reservations to anon;
