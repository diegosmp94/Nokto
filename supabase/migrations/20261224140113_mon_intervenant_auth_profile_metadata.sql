-- Copy the validated public profile fields from Supabase Auth when a member registers.
-- Approval and legal acceptance are always assigned by trusted application workflows.
CREATE OR REPLACE FUNCTION private.handle_new_auth_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_kind text;
  v_business_name text;
  v_business_address text;
  v_siret text;
BEGIN
  v_kind := CASE WHEN new.raw_user_meta_data ->> 'kind' = 'professionnel'
    THEN 'professionnel' ELSE 'particulier' END;
  v_business_name := CASE WHEN v_kind = 'professionnel'
    THEN left(coalesce(new.raw_user_meta_data ->> 'businessName',''),120) ELSE '' END;
  v_business_address := CASE WHEN v_kind = 'professionnel'
    THEN left(coalesce(new.raw_user_meta_data ->> 'businessAddress',''),200) ELSE '' END;
  v_siret := CASE WHEN v_kind = 'professionnel'
    THEN left(regexp_replace(coalesce(new.raw_user_meta_data ->> 'siret',''),'[[:space:]]','','g'),14) ELSE '' END;

  IF length(left(coalesce(new.raw_user_meta_data ->> 'name',''),60)) < 2
     OR length(left(coalesce(new.raw_user_meta_data ->> 'city',''),80)) < 2 THEN
    RAISE EXCEPTION 'A name and city are required';
  END IF;
  IF v_kind = 'professionnel' AND
     (length(v_business_name) < 1 OR length(v_business_address) < 1 OR v_siret !~ '^[0-9]{14}$') THEN
    RAISE EXCEPTION 'Professional business details are invalid';
  END IF;

  INSERT INTO public.members(
    id,email,name,city,trades,created_at,verified_at,kind,
    business_name,business_address,siret,professional_status,terms_hash,terms_at
  )
  VALUES(
    new.id,
    lower(coalesce(new.email,'')),
    left(coalesce(new.raw_user_meta_data ->> 'name',''),60),
    left(coalesce(new.raw_user_meta_data ->> 'city',''),80),
    CASE WHEN jsonb_typeof(new.raw_user_meta_data -> 'trades')='array'
      THEN (new.raw_user_meta_data -> 'trades')::text ELSE '[]' END,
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
