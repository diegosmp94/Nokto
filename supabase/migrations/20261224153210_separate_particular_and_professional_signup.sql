-- Allow particular users to create a verified account with only email and password.
-- Professional applications keep the required identity and business fields under admin review.
CREATE OR REPLACE FUNCTION private.handle_new_auth_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_kind text;
  v_name text;
  v_city text;
  v_business_name text;
  v_business_address text;
  v_siret text;
  v_trades jsonb := '[]'::jsonb;
BEGIN
  v_kind := CASE WHEN new.raw_user_meta_data ->> 'kind' = 'professionnel'
    THEN 'professionnel' ELSE 'particulier' END;

  IF v_kind = 'professionnel' THEN
    v_name := left(coalesce(new.raw_user_meta_data ->> 'name',''),60);
    v_city := left(coalesce(new.raw_user_meta_data ->> 'city',''),80);
    v_business_name := left(coalesce(new.raw_user_meta_data ->> 'businessName',''),120);
    v_business_address := left(coalesce(new.raw_user_meta_data ->> 'businessAddress',''),200);
    v_siret := left(regexp_replace(coalesce(new.raw_user_meta_data ->> 'siret',''),'[[:space:]]','','g'),14);

    IF length(v_name) < 2 OR length(v_city) < 2 OR length(v_business_name) < 2
       OR length(v_business_address) < 5 OR v_siret !~ '^[0-9]{14}$' THEN
      RAISE EXCEPTION 'Professional business details are invalid';
    END IF;

    IF jsonb_typeof(new.raw_user_meta_data -> 'trades') = 'array' THEN
      SELECT coalesce(jsonb_agg(valid.name ORDER BY valid.name), '[]'::jsonb)
      INTO v_trades
      FROM (
        SELECT DISTINCT catalog.name
        FROM public.trade_catalog AS catalog
        JOIN jsonb_array_elements_text(new.raw_user_meta_data -> 'trades') AS selected(name)
          ON selected.name = catalog.name
        WHERE catalog.active = 1
        ORDER BY catalog.name
        LIMIT 8
      ) AS valid;
    END IF;

    IF jsonb_array_length(v_trades) = 0 THEN
      RAISE EXCEPTION 'At least one active professional trade is required';
    END IF;
  ELSE
    -- Personal accounts start with no profile fields. Members may complete these later if
    -- they decide to offer services, through the authenticated profile flow.
    v_name := '';
    v_city := '';
    v_business_name := '';
    v_business_address := '';
    v_siret := '';
  END IF;

  INSERT INTO public.members(
    id,email,name,city,trades,created_at,verified_at,kind,
    business_name,business_address,siret,professional_status,terms_hash,terms_at
  )
  VALUES(
    new.id,
    lower(coalesce(new.email,'')),
    v_name,
    v_city,
    v_trades::text,
    coalesce(new.created_at,now()),
    new.email_confirmed_at,
    v_kind,
    v_business_name,
    v_business_address,
    v_siret,
    'pending',
    '',
    NULL
  );
  RETURN new;
END;
$function$;

REVOKE EXECUTE ON FUNCTION private.handle_new_auth_user() FROM PUBLIC, anon, authenticated, service_role;
