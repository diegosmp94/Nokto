-- Restrict Supabase's automatic RLS helper to database administration.
-- The helper may not exist when this migration is replayed on a differently
-- configured Supabase project, so the revoke is conditional.
DO $$
BEGIN
  IF to_regprocedure('public.rls_auto_enable()') IS NOT NULL THEN
    EXECUTE 'REVOKE EXECUTE ON FUNCTION public.rls_auto_enable() FROM PUBLIC, anon, authenticated';
  END IF;
END
$$;
