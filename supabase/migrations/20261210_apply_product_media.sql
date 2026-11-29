-- Approving a photo request (or editing photos directly) as Marketing admin failed: the app saves with "upsert",
-- and the database only lets Inventory admins INSERT products/variants. This function applies ONLY photo, description,
-- fabric details and colors, never name, price, status or stock. Allowed: full admin, Inventory admin, Marketing admin.
-- New colors are added with quantity 0. Colors removed in the request are deleted only when their stock is 0.
-- Rollback: drop function public.apply_product_media(text, text, text, text, jsonb);
create or replace function public.apply_product_media(p_product text, p_image_url text, p_description text, p_fabric text, p_variants jsonb)
returns void language plpgsql security definer set search_path = public as $$
declare v jsonb; v_ids text[] := '{}'; v_size text; v_color text; v_hex text; v_sku text; v_found text;
begin
  if not public.app_admin_of_any(array['inventory','marketing']) then
    raise exception 'Only full admin, Inventory admin or Marketing admin can change product photos.' using errcode = '42501';
  end if;
  if not exists (select 1 from public.products where id = p_product) then raise exception 'Unknown product'; end if;
  update public.products set image_url = coalesce(p_image_url, ''), description = coalesce(p_description, ''),
         fabric_details = nullif(p_fabric, ''), updated_at = now() where id = p_product;
  for v in select * from jsonb_array_elements(coalesce(p_variants, '[]'::jsonb)) loop
    v_size := v->>'size'; v_color := v->>'colorName'; v_hex := coalesce(v->>'colorHex', '#000000'); v_sku := v->>'sku';
    select id into v_found from public.product_variants
      where product_id = p_product and (id = v->>'id' or (size = v_size and color_name = v_color)) limit 1;
    if v_found is not null then
      update public.product_variants set color_name = v_color, color_hex = v_hex, updated_at = now() where id = v_found;
    else
      insert into public.product_variants (id, product_id, size, color_name, color_hex, quantity, sku)
      values (coalesce(v->>'id', 'v_' || replace(gen_random_uuid()::text, '-', '')), p_product, v_size, v_color, v_hex, 0, coalesce(v_sku, p_product || '-' || v_size))
      returning id into v_found;
    end if;
    v_ids := v_ids || v_found;
  end loop;
  delete from public.product_variants where product_id = p_product and quantity = 0 and not (id = any (v_ids)) and cardinality(v_ids) > 0;
end $$;
revoke all on function public.apply_product_media(text, text, text, text, jsonb) from public, anon;
grant execute on function public.apply_product_media(text, text, text, text, jsonb) to authenticated;
