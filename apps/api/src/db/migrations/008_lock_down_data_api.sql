-- Backend-only data tables contain account, agreement, dispute, transaction,
-- notification, and evidence records. Wallet authorization is enforced by the
-- API, so direct Supabase Data API roles must not bypass those checks.
DO $$
DECLARE
  relation RECORD;
  has_anon BOOLEAN;
  has_authenticated BOOLEAN;
  has_service_role BOOLEAN;
BEGIN
  SELECT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') INTO has_anon;
  SELECT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') INTO has_authenticated;
  SELECT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') INTO has_service_role;

  FOR relation IN
    SELECT schemaname, tablename
    FROM pg_tables
    WHERE schemaname = 'public'
  LOOP
    EXECUTE format(
      'ALTER TABLE %I.%I ENABLE ROW LEVEL SECURITY',
      relation.schemaname,
      relation.tablename
    );
    EXECUTE format(
      'REVOKE ALL ON TABLE %I.%I FROM PUBLIC',
      relation.schemaname,
      relation.tablename
    );
    IF has_anon THEN
      EXECUTE format(
        'REVOKE ALL ON TABLE %I.%I FROM anon',
        relation.schemaname,
        relation.tablename
      );
    END IF;
    IF has_authenticated THEN
      EXECUTE format(
        'REVOKE ALL ON TABLE %I.%I FROM authenticated',
        relation.schemaname,
        relation.tablename
      );
    END IF;
    IF has_service_role THEN
      EXECUTE format(
        'GRANT ALL PRIVILEGES ON TABLE %I.%I TO service_role',
        relation.schemaname,
        relation.tablename
      );
    END IF;
  END LOOP;
END;
$$;
