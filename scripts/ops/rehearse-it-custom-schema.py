#!/usr/bin/env python3
"""Secret-free PostgreSQL 17 schema round trip of exact IT CUSTOM fixtures.

No remote mode, connection string, external archive, or protected environment.
Both databases run in newly created network-none pinned-image containers.
"""
import argparse
from contextlib import contextmanager
import json
import os
from pathlib import Path
import re
import secrets
import subprocess
import time

PIN = "edf717bf23ce3b71fc5eb6bf23bc10ab4f8367bc"
IMAGE = "supabase/postgres:17.6.1.121@sha256:69e57a409628a809e3778a4d176eb97e32d7c961131ac025b77ad094c0b2d49e"
DB = "cpi_it_custom_fixture"
LOGIN = "cpi_it_custom_capture_login"
PARENT = "cpi_it_custom_capture_parent"
PASSWORD = "synthetic-it-custom-not-a-secret"
ROOT = Path(__file__).resolve().parents[2]
CANDIDATE = ROOT / ".it-custom-candidate"
NO_CREDS = ("CPI_SCHEMA_", "CPI_POS118_", "CPI_IT_CUSTOM_", "SUPABASE_", "PG", "DATABASE_URL", "DIRECT_URL", "DOCKER_HOST", "DOCKER_CONTEXT", "VERCEL_")
ROLE_LINES = "create role anon;\ncreate role authenticated;\ncreate role service_role bypassrls;\n"
DELIMITER = "\\ir scoped-custom-payment-candidate.sql\n"
NAME = re.compile(r"cpi-it-custom-fixture-[a-f0-9]{16}")
UNSAFE_TOC = re.compile(
    r"^\d+;\s+\d+\s+\d+\s+(?:TABLE DATA|MATERIALIZED VIEW DATA|SEQUENCE SET|BLOB(?:S| DATA| COMMENTS)?|LARGE OBJECT(?: DATA| COMMENTS)?|FOREIGN (?:TABLE|SERVER|DATA WRAPPER)|USER MAPPING|PUBLICATION(?: TABLE)?|SUBSCRIPTION|EVENT TRIGGER)\s",
    re.MULTILINE,
)

class Failure(RuntimeError):
    pass

def guard(ok, code):
    if not ok:
        raise Failure(code)

def no_credential_env(env):
    return not any(k.startswith(NO_CREDS) for k in env)

def run(args, stage, data=None, timeout=120, allow_failure=False):
    # Do not forward credentials or connection overrides from runner env.
    env = {k: os.environ[k] for k in ("PATH", "HOME", "LANG", "LC_ALL", "TMPDIR") if k in os.environ}
    result = subprocess.run(args, input=data, stdout=subprocess.PIPE,
                            stderr=subprocess.PIPE, timeout=timeout, env=env)
    if allow_failure:
        return result
    if result.returncode:
        # All SQL is a fixed public synthetic fixture. Output only a fixed
        # category, SQLSTATE if present, and bounded diagnostic classification.
        m = re.search(rb"ERROR:\s+([0-9A-Z]{5}):", result.stderr)
        if stage=="SYNTHETIC_RESTORE_FAILED":
            # Fixed synthetic archive only; enumerate errors, not raw dump or SQL.
            detail=result.stderr.decode("utf-8","replace")
            for pattern, code in (
                (r'schema .* already exists', 'SCHEMA_ALREADY_EXISTS'),
                (r'role .* does not exist', 'ROLE_MISSING'),
                (r'grant options cannot be granted back', 'GRANTOR_CYCLE'),
                (r'permission denied', 'PERMISSION_DENIED'),
                (r'must be (?:member|owner)', 'OWNER_OR_MEMBERSHIP'),
                (r'could not connect|connection .* failed', 'LOCAL_CONNECTION_FAILED'),
                (r'unrecognized option|invalid option', 'CLIENT_OPTION_REJECTED'),
                (r'extension .* (?:not available|does not exist)', 'EXTENSION_MISSING'),
                (r'function .* does not exist', 'FUNCTION_MISSING'),
                (r'already exists', 'OBJECT_ALREADY_EXISTS'),
            ):
                if re.search(pattern,detail,re.IGNORECASE):
                    raise Failure(stage+":"+code)
            # Only a bounded first exception line from this generated synthetic
            # archive may be visible; never dump the SQL command or any archive.
            match=re.search(r"(?m)^pg_restore: error: (?:could not execute query: )?(?:ERROR:\s*)?([^\r\n]{1,180})",detail)
            if match:
                raise Failure(stage+":SYNTHETIC_ONLY:"+match.group(1))
        if stage=="PINNED_CANDIDATE_FIXTURE":
            # Pinned public synthetic fixture only; classify first error line.
            detail=result.stderr.decode("utf-8","replace")
            match=re.search(r"(?m)^ERROR:\s+(?:[0-9A-Z]{5}:\s*)?([^\r\n]{1,180})",detail)
            if match:
                raise Failure(stage+":SYNTHETIC_ONLY:"+match.group(1))
        raise Failure(stage + (":" + m.group(1).decode() if m else ""))
    return result.stdout

def split_smoke(raw):
    guard(raw.count(DELIMITER) == 1 and raw.count(ROLE_LINES) == 1, "PINNED_FIXTURE_LAYOUT_REJECTED")
    before, after = raw.split(DELIMITER)
    guard(ROLE_LINES in before and before.startswith("\\set ON_ERROR_STOP on\n")
          and "create table public.tenants(" in before and "insert into public.tenants" in after,
          "PINNED_FIXTURE_BOUNDARY_REJECTED")
    return before.replace(ROLE_LINES, "", 1).encode(), after.encode()

def validate_toc(toc):
    guard(isinstance(toc, str) and bool(re.search(r"^\d+;", toc, re.MULTILINE)), "EMPTY_TOC_REJECTED")
    guard(not UNSAFE_TOC.search(toc), "DATA_OR_EXTERNAL_TOC_REJECTED")
    # These must be the schema-only objects the round-trip is supposed to cover.
    for token in ("tenant_custom_package_terms", "tenant_subscription_payment_requests",
                  "cpi_it_canary", "fixture_touch_terms", "POLICY"):
        guard(token in toc, "TOC_REQUIRED_OBJECT_MISSING")

def selftest():
    fixture = "\\set ON_ERROR_STOP on\n" + ROLE_LINES + "create table public.tenants(id uuid);\n" + DELIMITER + "insert into public.tenants values (null);\n"
    a,b = split_smoke(fixture)
    guard(b"create role" not in a and b"insert into" not in a and b"insert into" in b, "SELFTEST_SPLIT")
    for bad in (fixture.replace(DELIMITER,""), fixture+DELIMITER, fixture.replace(ROLE_LINES,""), fixture.replace("insert into public.tenants","select 1")):
        try: split_smoke(bad)
        except Failure: pass
        else: raise Failure("SELFTEST_LAYOUT_ACCEPTED")
    ok = "1; 0 0 TABLE public tenant_custom_package_terms postgres\n2; 0 0 TABLE public tenant_subscription_payment_requests postgres\n3; 0 0 SCHEMA - cpi_it_canary postgres\n4; 0 0 FUNCTION public fixture_touch_terms() postgres\n5; 0 0 POLICY cpi_it_canary probe_read postgres\n"
    validate_toc(ok)
    for kind in ("TABLE DATA","MATERIALIZED VIEW DATA","SEQUENCE SET","BLOB","BLOBS","BLOB DATA","BLOB COMMENTS","LARGE OBJECT","LARGE OBJECT DATA","FOREIGN TABLE","FOREIGN SERVER","FOREIGN DATA WRAPPER","USER MAPPING","PUBLICATION","PUBLICATION TABLE","SUBSCRIPTION","EVENT TRIGGER"):
        try: validate_toc(ok+"9; 0 0 "+kind+" public q postgres\n")
        except Failure: pass
        else: raise Failure("SELFTEST_UNSAFE_TOC_ACCEPTED")
    guard(no_credential_env({"PATH":"ok"}) and not no_credential_env({"PGPASSWORD":""})
          and not no_credential_env({"CPI_SCHEMA_DATABASE_URL":"x"}) and not no_credential_env({"SUPABASE_ACCESS_TOKEN":"x"})
          and not no_credential_env({"DOCKER_HOST":"tcp://example"}), "SELFTEST_ENV_GUARD")
    guard(NAME.fullmatch("cpi-it-custom-fixture-0123456789abcdef") and not NAME.fullmatch("other-db"), "SELFTEST_NAME")
    print("IT_CUSTOM_SCHEMA_PREFLIGHT_SELFTEST_PASS", flush=True)

def dex(name, args, stage, data=None, timeout=120, allow_failure=False, user=None, synthetic_password=False):
    guard(NAME.fullmatch(name), "CONTAINER_NAME_REJECTED")
    options = ["-u", user] if user else []
    if synthetic_password:
        options += ["-e", "PGPASSWORD="+PASSWORD]
    return run(["docker","exec","-i",*options,name,*args],stage,data,timeout,allow_failure)

def inspect_isolated(name):
    val = json.loads(run(["docker","inspect",name],"INSPECT_FAILED"))[0]
    image = json.loads(run(["docker","image","inspect",IMAGE],"PINNED_IMAGE_NOT_FOUND"))[0]
    hc = val["HostConfig"]
    guard(val["Image"]==image["Id"] and hc["NetworkMode"]=="none" and not hc.get("Binds")
          and not hc.get("PortBindings") and not hc.get("Privileged")
          and not hc.get("Devices") and all(m["Type"]=="volume" for m in val.get("Mounts",[])),
          "CONTAINER_ISOLATION_REJECTED")

@contextmanager
def isolated_db():
    name = "cpi-it-custom-fixture-" + secrets.token_hex(8)
    created = False
    try:
        run(["docker","run","--rm","-d","--network","none","--name",name,
             "-e","POSTGRES_PASSWORD="+PASSWORD,IMAGE],"CONTAINER_START_FAILED",timeout=180)
        created = True
        for _ in range(90):
            r = dex(name,["pg_isready","-h","127.0.0.1","-U","postgres","-d","postgres"],
                    "DB_NOT_READY",timeout=8,allow_failure=True)
            if r.returncode==0:
                time.sleep(2)
                if dex(name,["pg_isready","-h","127.0.0.1","-U","postgres","-d","postgres"],
                       "DB_NOT_READY",timeout=8,allow_failure=True).returncode==0:
                    break
            time.sleep(2)
        else: raise Failure("DB_NOT_READY")
        inspect_isolated(name)
        yield name
    finally:
        if created:
            run(["docker","rm","-f","-v",name],"CONTAINER_CLEANUP_FAILED",timeout=60)

def sql(name, data, stage, db=DB, admin=False, allow_failure=False):
    return dex(name,["psql","-Xw","-qAt","-v","ON_ERROR_STOP=1","-v","VERBOSITY=verbose",
                     "-U","supabase_admin" if admin else "postgres","-d",db],
               stage,data,allow_failure=allow_failure,user="postgres" if admin else None)

def ensure_local_admin(name):
    inspect_isolated(name)
    proof = b"SELECT current_user='supabase_admin' AND rolsuper FROM pg_roles WHERE rolname=current_user;\n"
    r=sql(name,proof,"LOCAL_ADMIN_PROBE","postgres",admin=True,allow_failure=True)
    if r.returncode==0 and r.stdout.strip()==b"t": return
    paths=sql(name,b"SHOW hba_file; SHOW data_directory;\n","LOCAL_ADMIN_PATHS","postgres").decode().splitlines()
    guard(len(paths)==2 and all(re.fullmatch(r"/[A-Za-z0-9_./-]+",v) and ".." not in v for v in paths),
          "LOCAL_ADMIN_PATH_REJECTED")
    # From the reviewed CPI POS118 disposable-image pattern: local socket only.
    dex(name,["sh","-eu","-c",
         'test -f "$1"; tmp="$(mktemp "${1}.cpi-it.XXXXXX")"; '
         '{ printf "%s\\n" "local all supabase_admin trust"; cat "$1"; } >"$tmp"; '
         'chmod 0600 "$tmp"; mv "$tmp" "$1"; pg_ctl -D "$2" reload',"sh",*paths],
        "LOCAL_ADMIN_SOCKET_SETUP_FAILED",user="postgres")
    time.sleep(1)
    guard(sql(name,proof,"LOCAL_ADMIN_PROOF","postgres",admin=True).strip()==b"t","LOCAL_ADMIN_NOT_VERIFIED")

def prepare_db(name, source=False):
    ensure_local_admin(name)
    # Only local, newly-created container; never alter an existing database.
    sql(name,b"""
DO $$ BEGIN
 IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='anon') THEN CREATE ROLE anon NOLOGIN; END IF;
 IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='authenticated') THEN CREATE ROLE authenticated NOLOGIN; END IF;
 IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='service_role') THEN CREATE ROLE service_role NOLOGIN BYPASSRLS; END IF;
END $$;
CREATE DATABASE cpi_it_custom_fixture WITH OWNER postgres TEMPLATE template0;
""","LOCAL_FIXTURE_DB_SETUP","postgres",admin=True)
    guard(sql(name,b"""SELECT current_database()='cpi_it_custom_fixture' AND current_user='postgres'
      AND current_setting('server_version_num')::int BETWEEN 170000 AND 179999
      AND NOT EXISTS (SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
                      WHERE n.nspname='public' AND c.relkind IN ('r','p'))
      AND (SELECT count(*)=3 AND bool_and(NOT rolsuper AND NOT rolcreatedb AND NOT rolcreaterole
           AND NOT rolreplication AND NOT rolcanlogin AND (rolbypassrls=(rolname='service_role')))
           FROM pg_roles WHERE rolname IN ('anon','authenticated','service_role'));""",
        "LOCAL_FIXTURE_DB_PROOF").strip()==b"t","LOCAL_FIXTURE_DB_REJECTED")
    # The pinned Supabase image's ordinary local postgres is not a superuser.
    # The original pinned smoke used a disposable superuser to SET ROLE
    # service_role. Provide exactly SET (not INHERIT or ADMIN) in this newly
    # created isolated cluster only, if it is not already available.
    if sql(name,b"SELECT pg_has_role('postgres','service_role','SET');",
           "LOCAL_FIXTURE_ACTOR_CHECK").strip()!=b"t":
        sql(name,b"GRANT service_role TO postgres WITH ADMIN FALSE, INHERIT FALSE, SET TRUE;",
            "LOCAL_ONLY_FIXTURE_ACTOR_MEMBERSHIP","postgres",admin=True)
    guard(sql(name,b"BEGIN; SET LOCAL ROLE service_role; SELECT current_user='service_role'; ROLLBACK;",
          "LOCAL_FIXTURE_ACTOR_PROOF").strip()==b"t","LOCAL_FIXTURE_ACTOR_REJECTED")
    if source:
        # Explicit, least-privilege synthetic usage instead of relying on the
        # special implicit template0 public-schema ACL.
        sql(name,b"""REVOKE ALL ON SCHEMA public FROM PUBLIC;
GRANT USAGE ON SCHEMA public TO service_role,anon,authenticated;""","SOURCE_EXPLICIT_SCHEMA_USAGE")
        sql(name,b"""
CREATE ROLE cpi_it_custom_capture_parent NOLOGIN INHERIT BYPASSRLS;
GRANT pg_read_all_data, pg_monitor TO cpi_it_custom_capture_parent;
ALTER ROLE cpi_it_custom_capture_parent SET default_transaction_read_only=on;
CREATE ROLE cpi_it_custom_capture_login LOGIN NOINHERIT PASSWORD 'synthetic-it-custom-not-a-secret';
ALTER ROLE cpi_it_custom_capture_login SET default_transaction_read_only=on;
GRANT cpi_it_custom_capture_parent TO cpi_it_custom_capture_login WITH ADMIN FALSE, INHERIT FALSE, SET TRUE;
""","SYNTHETIC_ROLE_SETUP","postgres",admin=True)

def readonly_sql(name, data, stage, allow_failure=False):
    return dex(name,["psql","-Xw","-qAt","-v","ON_ERROR_STOP=1","-v","VERBOSITY=verbose",
             "-h","127.0.0.1","-U",LOGIN,"-d",DB],stage,data,
             allow_failure=allow_failure,synthetic_password=True)

CANARY = b"""
CREATE SCHEMA cpi_it_canary;
CREATE TABLE cpi_it_canary.probe(id int PRIMARY KEY);
ALTER TABLE cpi_it_canary.probe ENABLE ROW LEVEL SECURITY;
CREATE POLICY probe_read ON cpi_it_canary.probe FOR SELECT TO authenticated USING (id>0);
CREATE SEQUENCE cpi_it_canary.seq;
GRANT USAGE ON SCHEMA cpi_it_canary TO authenticated;
GRANT SELECT ON cpi_it_canary.probe TO authenticated;
REVOKE ALL ON cpi_it_canary.probe FROM anon;
INSERT INTO cpi_it_canary.probe VALUES (1);
SELECT setval('cpi_it_canary.seq',456);
INSERT INTO public.tenants VALUES ('99999999-9999-4999-8999-999999999999');
"""

# Deterministic catalog evidence (names, definitions and ACLs; never rows).
FINGERPRINT = b"""
WITH ns AS (SELECT oid,nspname FROM pg_namespace WHERE nspname IN ('public','cpi_it_canary')),
rels AS (SELECT c.*,n.nspname FROM pg_class c JOIN ns n ON n.oid=c.relnamespace WHERE c.relkind IN ('r','p','S','v','m')),
fns AS (SELECT p.*,n.nspname FROM pg_proc p JOIN ns n ON n.oid=p.pronamespace WHERE p.prokind='f')
SELECT jsonb_build_object(
 'schemas',(SELECT jsonb_agg(jsonb_build_array(nspname,pg_get_userbyid(nspowner),
  ARRAY(SELECT x::text FROM unnest(nspacl) x ORDER BY x::text)) ORDER BY nspname) FROM pg_namespace WHERE nspname IN ('public','cpi_it_canary')),
 'relations',(SELECT jsonb_agg(jsonb_build_array(nspname,relname,relkind,pg_get_userbyid(relowner),relrowsecurity,relforcerowsecurity,
  ARRAY(SELECT x::text FROM unnest(relacl) x ORDER BY x::text)) ORDER BY nspname,relname) FROM rels),
 'columns',(SELECT jsonb_agg(jsonb_build_array(r.nspname,r.relname,a.attnum,a.attname,format_type(a.atttypid,a.atttypmod),a.attnotnull,pg_get_expr(d.adbin,d.adrelid))
  ORDER BY r.nspname,r.relname,a.attnum) FROM rels r JOIN pg_attribute a ON a.attrelid=r.oid
  LEFT JOIN pg_attrdef d ON d.adrelid=r.oid AND d.adnum=a.attnum WHERE a.attnum>0 AND NOT a.attisdropped),
 'constraints',(SELECT jsonb_agg(jsonb_build_array(r.nspname,r.relname,c.conname,pg_get_constraintdef(c.oid)) ORDER BY r.nspname,r.relname,c.conname)
  FROM rels r JOIN pg_constraint c ON c.conrelid=r.oid),
 'indexes',(SELECT jsonb_agg(jsonb_build_array(r.nspname,r.relname,i.indexrelid::regclass::text,pg_get_indexdef(i.indexrelid))
  ORDER BY r.nspname,r.relname,i.indexrelid::regclass::text) FROM rels r JOIN pg_index i ON i.indrelid=r.oid),
 'functions',(SELECT jsonb_agg(jsonb_build_array(nspname,proname,pg_get_function_identity_arguments(oid),
  pg_get_functiondef(oid),pg_get_userbyid(proowner),ARRAY(SELECT x::text FROM unnest(proacl) x ORDER BY x::text))
  ORDER BY nspname,proname,pg_get_function_identity_arguments(oid)) FROM fns),
 'triggers',(SELECT jsonb_agg(jsonb_build_array(r.nspname,r.relname,t.tgname,t.tgenabled,pg_get_triggerdef(t.oid))
  ORDER BY r.nspname,r.relname,t.tgname) FROM rels r JOIN pg_trigger t ON t.tgrelid=r.oid WHERE NOT t.tgisinternal),
 'policies',(SELECT jsonb_agg(jsonb_build_array(schemaname,tablename,policyname,permissive,roles,cmd,qual,with_check)
  ORDER BY schemaname,tablename,policyname) FROM pg_policies WHERE schemaname IN ('public','cpi_it_canary'))
)::text;
"""

def capture(name, ddl):
    inspect_isolated(name)
    sql(name,ddl,"SOURCE_FIXTURE_DDL")
    sql(name,CANARY,"SOURCE_CANARY")
    proof=b"""BEGIN READ ONLY; SET LOCAL ROLE cpi_it_custom_capture_parent;
SELECT current_user='cpi_it_custom_capture_parent' AND session_user='cpi_it_custom_capture_login'
 AND current_setting('transaction_read_only')='on'
 AND (SELECT NOT rolsuper AND NOT rolcreatedb AND NOT rolcreaterole AND NOT rolcanlogin
      FROM pg_roles WHERE rolname=current_user)
 AND NOT has_table_privilege(current_user,'public.tenants','INSERT');
COMMIT;"""
    guard(readonly_sql(name,proof,"READ_ONLY_ROLE_PROOF").strip()==b"t","READ_ONLY_ROLE_REJECTED")
    sql(name,b"GRANT INSERT ON public.tenants TO cpi_it_custom_capture_parent;","NEGATIVE_TEST_GRANT")
    try:
        r=readonly_sql(name,b"""BEGIN READ ONLY; SET LOCAL ROLE cpi_it_custom_capture_parent;
INSERT INTO public.tenants VALUES ('88888888-8888-4888-8888-888888888888');""","NEGATIVE_WRITE",allow_failure=True)
        guard(r.returncode!=0 and b"25006" in r.stderr,"READ_ONLY_WRITE_NOT_DENIED")
    finally:
        sql(name,b"REVOKE INSERT ON public.tenants FROM cpi_it_custom_capture_parent;","NEGATIVE_TEST_REVOKE")
    guard(readonly_sql(name,proof,"READ_ONLY_ROLE_RECHECK").strip()==b"t","READ_ONLY_ROLE_RECHECK_REJECTED")
    guard(sql(name,b"SELECT count(*)=1 FROM public.tenants;","SOURCE_ROW_PROOF").strip()==b"t","SOURCE_ROWS_REJECTED")
    print("IT_CUSTOM_SYNTHETIC_READ_ONLY_ROLE_PASS",flush=True)
    before=sql(name,FINGERPRINT,"SOURCE_CATALOG")
    archive=dex(name,["pg_dump","-w","-h","127.0.0.1","-U",LOGIN,"--role="+PARENT,
                      "--schema-only","--format=custom","--no-publications","--no-subscriptions","--lock-wait-timeout=2s",
                      "--schema=public","--schema=cpi_it_canary",DB],
                "SYNTHETIC_DUMP_FAILED",timeout=180,synthetic_password=True)
    guard(archive.startswith(b"PGDMP") and 0<len(archive)<16*1024*1024,"ARCHIVE_FORMAT_SIZE_REJECTED")
    toc=dex(name,["pg_restore","--list"],"ARCHIVE_TOC_FAILED",archive).decode()
    validate_toc(toc)
    print("IT_CUSTOM_SYNTHETIC_SCHEMA_ONLY_CAPTURE_PASS",flush=True)
    return archive,before

def restore(name, archive, before, candidate, suffix):
    inspect_isolated(name)
    toc=dex(name,["pg_restore","--list"],"DESTINATION_TOC_FAILED",archive).decode()
    validate_toc(toc)
    # An explicitly selected public schema can include CREATE SCHEMA rather
    # than the full-dump special case. Examine generated synthetic DDL in
    # memory and remove the target's otherwise-empty template0 public schema
    # only if the archive actually creates it. Never drop an external schema.
    restore_sql=dex(name,["pg_restore","--schema-only","--no-publications","--no-subscriptions","--file=-"],
                    "SYNTHETIC_RESTORE_DDL_INSPECT",archive,timeout=120)
    guard(len(restore_sql)<16*1024*1024,"RESTORE_DDL_SIZE_REJECTED")
    if re.search(rb'(?m)^CREATE SCHEMA (?:"public"|public);\s*$',restore_sql):
        guard(sql(name,b"""SELECT current_database()='cpi_it_custom_fixture'
          AND EXISTS(SELECT 1 FROM pg_namespace WHERE nspname='public')
          AND NOT EXISTS(SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public')
          AND NOT EXISTS(SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public');""",
          "EMPTY_PUBLIC_SCHEMA_PROOF").strip()==b"t","EMPTY_PUBLIC_SCHEMA_REJECTED")
        sql(name,b"DROP SCHEMA public;","DISPOSABLE_EMPTY_PUBLIC_SCHEMA_REMOVE",admin=True)
        print("IT_CUSTOM_SYNTHETIC_TEMPLATE_PUBLIC_RECREATION",flush=True)
    # Restore only into verified blank disposable database. Preserve owners/ACLs.
    dex(name,["pg_restore","-w","-U","supabase_admin","--exit-on-error","--single-transaction","--schema-only",
              "--no-publications","--no-subscriptions","-d",DB],"SYNTHETIC_RESTORE_FAILED",archive,timeout=300,user="postgres")
    after=sql(name,FINGERPRINT,"DESTINATION_CATALOG")
    guard(before==after,"SYNTHETIC_CATALOG_PARITY_FAILED")
    guard(sql(name,b"""SELECT (SELECT count(*)=0 FROM public.tenants)
      AND (SELECT count(*)=0 FROM cpi_it_canary.probe)
      AND (SELECT NOT is_called FROM cpi_it_canary.seq)
      AND (SELECT relrowsecurity FROM pg_class WHERE oid='cpi_it_canary.probe'::regclass)
      AND has_schema_privilege('service_role','public','USAGE')
      AND has_table_privilege('service_role','public.tenant_custom_package_terms','SELECT')
      AND has_table_privilege('service_role','public.tenant_custom_package_terms','UPDATE')
      AND has_table_privilege('authenticated','cpi_it_canary.probe','SELECT')
      AND NOT has_table_privilege('anon','cpi_it_canary.probe','SELECT')
      AND NOT EXISTS(SELECT 1 FROM pg_extension WHERE extname<>'plpgsql');""","RESTORE_ROW_ACL_PROOF").strip()==b"t",
      "RESTORE_ROW_ACL_REJECTED")
    print("IT_CUSTOM_SYNTHETIC_SCHEMA_RESTORE_PARITY_PASS",flush=True)
    # Candidate only now, after proving the restored baseline is empty.
    sql(name,candidate,"PINNED_CANDIDATE_INSTALL")
    guard(sql(name,b"""SELECT pg_has_role('postgres','service_role','SET')
       AND has_schema_privilege('service_role','public','USAGE')
       AND has_function_privilege('service_role','public.it_scoped_custom_payment_transition(uuid,uuid,bigint,uuid,uuid,text,text,text,jsonb)','EXECUTE')
       AND NOT has_function_privilege('anon','public.it_scoped_custom_payment_transition(uuid,uuid,bigint,uuid,uuid,text,text,text,jsonb)','EXECUTE')
       AND NOT has_function_privilege('authenticated','public.it_scoped_custom_payment_transition(uuid,uuid,bigint,uuid,uuid,text,text,text,jsonb)','EXECUTE');""",
       "CANDIDATE_ACTOR_ACL_PROOF").strip()==b"t","CANDIDATE_ACTOR_ACL_REJECTED")
    print("IT_CUSTOM_SYNTHETIC_CANDIDATE_ACTOR_ACL_PASS",flush=True)
    sql(name,suffix,"PINNED_CANDIDATE_FIXTURE")
    print("IT_CUSTOM_PINNED_CANDIDATE_ON_RESTORED_FIXTURE_PASS",flush=True)

def main():
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument("--selftest",action="store_true")
    args=p.parse_args()
    selftest()
    if args.selftest: return
    guard(os.environ.get("GITHUB_ACTIONS")=="true" and os.environ.get("GITHUB_REPOSITORY")=="sstdevelopaminno/CpIPOS-IT"
          and os.environ.get("RUNNER_OS")=="Linux" and no_credential_env(os.environ),"SYNTHETIC_RUNNER_OR_ENV_REJECTED")
    guard(run(["git","-C",str(CANDIDATE),"rev-parse","HEAD"],"CANDIDATE_PIN_FAILED").decode().strip()==PIN,"CANDIDATE_PIN_REJECTED")
    files=CANDIDATE/"supabase/verification"
    cp=files/"scoped-custom-payment-candidate.sql"
    sp=files/"scoped-custom-payment-smoke.sql"
    guard(cp.is_file() and sp.is_file() and not cp.is_symlink() and not sp.is_symlink(),"FIXTURE_PATH_REJECTED")
    ddl,suffix=split_smoke(sp.read_text())
    candidate=cp.read_bytes()
    guard(b"Candidate only: NOT a registered migration" in candidate,"CANDIDATE_MARKER_REJECTED")
    print("IT_CUSTOM_EXACT_CANDIDATE_PIN_PASS",flush=True)
    host=run(["docker","context","inspect","--format","{{.Endpoints.docker.Host}}"],"DOCKER_CONTEXT_FAILED").decode().strip()
    guard(host.startswith("unix://"),"REMOTE_DOCKER_REJECTED")
    run(["docker","pull",IMAGE],"PINNED_IMAGE_PULL_FAILED",timeout=600)
    with isolated_db() as source:
        prepare_db(source,source=True)
        archive,before=capture(source,ddl)
    with isolated_db() as dest:
        prepare_db(dest)
        restore(dest,archive,before,candidate,suffix)
    print("IT_CUSTOM_SYNTHETIC_REHEARSAL_PASS",flush=True)

if __name__=="__main__":
    try:
        main()
    except (Failure, subprocess.TimeoutExpired) as error:
        # Never print SQL, archive, environment, full exceptions or credentials.
        print(str(error) if isinstance(error,Failure) else "SYNTHETIC_COMMAND_TIMEOUT",flush=True)
        raise SystemExit(1)
