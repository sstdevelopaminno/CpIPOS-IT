-- Isolated V2 persistence; independent verifier checks cryptographic authenticity.
begin;
create function cpi_health_private.persist_verified_envelope_v2(candidate bigint, envelope jsonb) returns boolean
language plpgsql security invoker set search_path=pg_catalog as $$
declare payload jsonb; evidence jsonb; issued bigint; observed timestamptz; current_ms bigint;
begin
 if candidate is null or candidate<=0 or candidate>9007199254740991 or envelope is null or pg_column_size(envelope)>2048 or jsonb_typeof(envelope) is distinct from 'object' then return false; end if;
 if (select count(*) from jsonb_object_keys(envelope))<>2 or not (envelope ?& array['payload','signature']) or jsonb_typeof(envelope->'signature') is distinct from 'string' or (envelope->>'signature') !~ '^[A-Za-z0-9_-]{86}$' then return false; end if;
 payload:=envelope->'payload';
 if jsonb_typeof(payload) is distinct from 'object' then return false; end if;
 if (select count(*) from jsonb_object_keys(payload))<>6 or not (payload ?& array['version','audience','sequence','issuedAt','evidence','generation']) or payload->'version' is distinct from '2'::jsonb or payload->'generation' is distinct from '2'::jsonb or payload->'audience' is distinct from '"cpi-service-health"'::jsonb or payload->'sequence' is distinct from to_jsonb(candidate) or jsonb_typeof(payload->'issuedAt') is distinct from 'number' or (payload->>'issuedAt') !~ '^[0-9]{1,16}$' then return false; end if;
 issued:=(payload->>'issuedAt')::bigint;
 current_ms:=floor(extract(epoch from clock_timestamp())*1000)::bigint;
 if issued<=0 or issued>current_ms or current_ms-issued>180000 then return false; end if;
 evidence:=payload->'evidence';
 if jsonb_typeof(evidence) is distinct from 'object' then return false; end if;
 if (select count(*) from jsonb_object_keys(evidence))<>5 or not (evidence ?& array['schema','service','evidence','state','observedAt']) or evidence->'schema' is distinct from '1'::jsonb or evidence->'service' is distinct from '"database"'::jsonb or evidence->'evidence' is distinct from '"authenticated_metrics_rpc"'::jsonb then return false; end if;
 if evidence->'state'='"unknown"'::jsonb then
  if evidence->'observedAt' is distinct from 'null'::jsonb then return false; end if;
 elsif evidence->'state'='"reachable"'::jsonb then
  if jsonb_typeof(evidence->'observedAt') is distinct from 'string' or (evidence->>'observedAt') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}\.[0-9]{3}Z$' then return false; end if;
  begin observed:=(evidence->>'observedAt')::timestamptz;
  exception when invalid_datetime_format or datetime_field_overflow then return false; end;
  if to_char(observed at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')<>evidence->>'observedAt' or extract(epoch from observed)*1000>issued or current_ms-extract(epoch from observed)*1000>180000 then return false; end if;
 else return false;
 end if;
 -- One row lock and one update: no accepted sequence without the associated envelope.
 update cpi_health_private.replay_state set accepted=candidate,latest_envelope=envelope
 where singleton and generation=2 and writes_enabled and candidate=accepted+1 and candidate=allocated;
 return found;
end
$$;
alter function cpi_health_private.persist_verified_envelope_v2(bigint,jsonb) owner to cpi_health_store_owner;
revoke all on function cpi_health_private.persist_verified_envelope_v2(bigint,jsonb) from public,anon,authenticated,service_role,cpi_health_worker,cpi_health_generation_one,cpi_health_generation_two;
create or replace function cpi_health_private.persist_generation(g bigint,seq bigint,envelope jsonb) returns boolean
language plpgsql security definer set search_path=pg_catalog as $$
begin
 if session_user<>'cpi_health_generation_two' or g is distinct from 2 then return false; end if;
 perform 1 from cpi_health_private.replay_state where singleton and writes_enabled and generation=g and allocated=seq and accepted=seq-1 for update;
 if not found then return false; end if;
 return cpi_health_private.persist_verified_envelope_v2(seq,envelope);
end
$$;
commit;
