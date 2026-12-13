\set ON_ERROR_STOP on
-- Dummy signature is deliberate: SQL tests atomic storage, not Ed25519.
create function pg_temp.fixture_envelope(seq bigint) returns jsonb language sql as $$
 select jsonb_build_object('signature',repeat('A',86),'payload',jsonb_build_object('version',1,'audience','cpi-service-health','sequence',seq,'issuedAt',floor(extract(epoch from clock_timestamp())*1000)::bigint,'evidence',jsonb_build_object('schema',1,'service','database','evidence','authenticated_metrics_rpc','state','unknown','observedAt',null)))
$$;
select cpi_health_private.allocate_sequence();
select cpi_health_private.allocate_sequence();
do $$
declare e jsonb:=pg_temp.fixture_envelope(1);
begin
 if not cpi_health_private.persist_verified_envelope(1,e) then raise exception 'initial persist failed'; end if;
 if cpi_health_private.persist_verified_envelope(1,e) or cpi_health_private.persist_verified_envelope(2,e) or cpi_health_private.persist_verified_envelope(2,pg_temp.fixture_envelope(2)||'{"private":"fixture"}'::jsonb) then raise exception 'invalid envelope accepted'; end if;
 if (select latest_envelope from cpi_health_private.replay_state) is distinct from e then raise exception 'envelope changed'; end if;
end
$$;
begin;
select cpi_health_private.persist_verified_envelope(2,pg_temp.fixture_envelope(2));
rollback;
do $$
begin
 if (select accepted from cpi_health_private.replay_state)<>1 or (select latest_envelope#>>'{payload,sequence}' from cpi_health_private.replay_state)<>'1' then raise exception 'atomic rollback failed'; end if;
 if has_function_privilege('anon','cpi_health_private.persist_verified_envelope(bigint,jsonb)','EXECUTE') or has_function_privilege('authenticated','cpi_health_private.persist_verified_envelope(bigint,jsonb)','EXECUTE') or has_function_privilege('service_role','cpi_health_private.persist_verified_envelope(bigint,jsonb)','EXECUTE') then raise exception 'unexpected grant'; end if;
end
$$;
select cpi_health_private.persist_verified_envelope(2,pg_temp.fixture_envelope(2));
