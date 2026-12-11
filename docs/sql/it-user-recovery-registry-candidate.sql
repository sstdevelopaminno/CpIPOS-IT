-- Isolated candidate only. Not a registered production migration.
BEGIN;
CREATE SCHEMA cpi_it_recovery;
REVOKE ALL ON SCHEMA cpi_it_recovery FROM PUBLIC, anon, authenticated, service_role;
GRANT USAGE ON SCHEMA cpi_it_recovery TO service_role;
CREATE TABLE cpi_it_recovery.user_intents (
  intent_id uuid PRIMARY KEY,
  target_user_id uuid NOT NULL,
  actor_user_id uuid NOT NULL,
  operation text NOT NULL CHECK (operation IN ('patch','archive')),
  state text NOT NULL DEFAULT 'pending' CHECK (state IN ('pending','verified','manual_review')),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  closed_at timestamptz,
  credential_change_requested boolean NOT NULL DEFAULT true,
  CHECK ((state = 'verified') = (closed_at IS NOT NULL))
);
CREATE TABLE cpi_it_recovery.metadata_evidence (
  evidence_id uuid PRIMARY KEY,
  intent_id uuid NOT NULL UNIQUE REFERENCES cpi_it_recovery.user_intents(intent_id),
  recorded_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
ALTER TABLE cpi_it_recovery.metadata_evidence ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON cpi_it_recovery.metadata_evidence FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT ON cpi_it_recovery.metadata_evidence TO service_role;
CREATE POLICY evidence_read ON cpi_it_recovery.metadata_evidence FOR SELECT TO service_role USING (true);
-- Fixture attestation only: trusted owner simulates a future independent verifier.
-- No service-role evidence insertion, and no real Auth attestation claimed.
CREATE UNIQUE INDEX user_intents_one_unresolved
  ON cpi_it_recovery.user_intents(target_user_id)
  WHERE state IN ('pending','manual_review');
ALTER TABLE cpi_it_recovery.user_intents ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE cpi_it_recovery.user_intents FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT, INSERT ON TABLE cpi_it_recovery.user_intents TO service_role;
GRANT UPDATE (state,closed_at) ON TABLE cpi_it_recovery.user_intents TO service_role;
-- Only the trusted server role can read or insert records. No public RPC.
CREATE POLICY recovery_select ON cpi_it_recovery.user_intents FOR SELECT TO service_role USING (true);
CREATE POLICY recovery_insert ON cpi_it_recovery.user_intents FOR INSERT TO service_role WITH CHECK (state='pending' AND closed_at IS NULL);
CREATE POLICY recovery_update ON cpi_it_recovery.user_intents FOR UPDATE TO service_role USING (state IN ('pending','manual_review')) WITH CHECK (state IN ('manual_review','verified'));
-- BYPASSRLS service roles also need a hard transition invariant.
CREATE FUNCTION cpi_it_recovery.guard_intent() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.state <> 'pending' OR NEW.closed_at IS NOT NULL THEN RAISE EXCEPTION 'invalid initial recovery state'; END IF;
  ELSE
    IF OLD.state = 'verified' OR NEW.state NOT IN ('manual_review','verified') OR
       NEW.intent_id IS DISTINCT FROM OLD.intent_id OR NEW.target_user_id IS DISTINCT FROM OLD.target_user_id OR
       NEW.actor_user_id IS DISTINCT FROM OLD.actor_user_id OR NEW.operation IS DISTINCT FROM OLD.operation OR
       NEW.created_at IS DISTINCT FROM OLD.created_at OR
       NEW.credential_change_requested IS DISTINCT FROM OLD.credential_change_requested OR
       (NEW.state = 'verified' AND (OLD.credential_change_requested OR NOT EXISTS (
         SELECT 1 FROM cpi_it_recovery.metadata_evidence e WHERE e.intent_id=OLD.intent_id
           AND e.recorded_at >= OLD.created_at AND e.recorded_at <= clock_timestamp()
           AND e.recorded_at > clock_timestamp() - interval '60 seconds'
       ))) THEN
      RAISE EXCEPTION 'invalid recovery transition';
    END IF;
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION cpi_it_recovery.guard_intent() FROM PUBLIC, anon, authenticated, service_role;
CREATE TRIGGER guard_intent BEFORE INSERT OR UPDATE ON cpi_it_recovery.user_intents
FOR EACH ROW EXECUTE FUNCTION cpi_it_recovery.guard_intent();
CREATE FUNCTION public.it_reserve_user_recovery_intent(p_intent_id uuid,p_target_user_id uuid,p_actor_user_id uuid,p_operation text)
RETURNS uuid LANGUAGE sql SECURITY INVOKER SET search_path = pg_catalog AS $rpc$
 INSERT INTO cpi_it_recovery.user_intents(intent_id,target_user_id,actor_user_id,operation)
 VALUES (p_intent_id,p_target_user_id,p_actor_user_id,p_operation) RETURNING intent_id;
$rpc$;
REVOKE ALL ON FUNCTION public.it_reserve_user_recovery_intent(uuid,uuid,uuid,text) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.it_reserve_user_recovery_intent(uuid,uuid,uuid,text) TO service_role;
CREATE FUNCTION public.it_mark_user_recovery_manual(p_intent_id uuid,p_actor_user_id uuid)
RETURNS uuid LANGUAGE sql SECURITY INVOKER SET search_path = pg_catalog AS $rpc$
 UPDATE cpi_it_recovery.user_intents SET state='manual_review'
 WHERE intent_id=p_intent_id AND actor_user_id=p_actor_user_id AND state='pending' RETURNING intent_id;
$rpc$;
REVOKE ALL ON FUNCTION public.it_mark_user_recovery_manual(uuid,uuid) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.it_mark_user_recovery_manual(uuid,uuid) TO service_role;
CREATE FUNCTION public.it_close_metadata_recovery_candidate(p_intent_id uuid,p_actor_user_id uuid)
RETURNS uuid LANGUAGE sql SECURITY INVOKER SET search_path = pg_catalog AS $close$
 UPDATE cpi_it_recovery.user_intents
 SET state='verified',closed_at=clock_timestamp()
 WHERE intent_id=p_intent_id AND actor_user_id=p_actor_user_id
 AND state='pending' AND credential_change_requested=false
 AND EXISTS (SELECT 1 FROM cpi_it_recovery.metadata_evidence e
   WHERE e.intent_id=p_intent_id AND e.recorded_at >= user_intents.created_at
     AND e.recorded_at <= clock_timestamp() AND e.recorded_at > clock_timestamp() - interval '60 seconds')
 RETURNING intent_id;
$close$;
REVOKE ALL ON FUNCTION public.it_close_metadata_recovery_candidate(uuid,uuid) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.it_close_metadata_recovery_candidate(uuid,uuid) TO service_role;
COMMIT;
