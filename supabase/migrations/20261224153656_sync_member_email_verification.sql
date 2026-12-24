-- Keep the public member verification state in sync when Supabase confirms an email.
CREATE OR REPLACE FUNCTION private.handle_auth_email_verified()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
BEGIN
  IF new.email_confirmed_at IS NOT NULL
     AND old.email_confirmed_at IS DISTINCT FROM new.email_confirmed_at THEN
    UPDATE public.members
    SET verified_at = new.email_confirmed_at
    WHERE id = new.id
      AND verified_at IS DISTINCT FROM new.email_confirmed_at;
  END IF;
  RETURN new;
END;
$function$;

REVOKE EXECUTE ON FUNCTION private.handle_auth_email_verified() FROM PUBLIC, anon, authenticated, service_role;

DROP TRIGGER IF EXISTS on_auth_user_email_verified ON auth.users;
CREATE TRIGGER on_auth_user_email_verified
AFTER UPDATE OF email_confirmed_at ON auth.users
FOR EACH ROW
WHEN (old.email_confirmed_at IS DISTINCT FROM new.email_confirmed_at)
EXECUTE FUNCTION private.handle_auth_email_verified();
