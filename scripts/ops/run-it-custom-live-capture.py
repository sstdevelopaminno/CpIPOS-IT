#!/usr/bin/env python3
"""Protected IT CUSTOM real one-shot capture and disconnected archive rehearsal.

The live entry point is executable, but the workflow's live job is hard disabled.
No credentials are accepted by the synthetic test. No public archive or logs.
"""
import argparse
import hashlib
import importlib.util
import json
import os
from pathlib import Path
import re
import resource
import socket
import ssl
import struct
import subprocess
import tempfile
import time
import urllib.error
import urllib.request
from unittest.mock import patch

ROOT=Path(__file__).resolve().parents[2]
REPO="sstdevelopaminno/CpIPOS-IT"
BRANCH="refs/heads/ops/it-custom-live-capture-20261228"
WORKFLOW=REPO+"/.github/workflows/it-custom-live-capture.yml@"+BRANCH
ISSUER_SECRET="CPI_IT_CUSTOM_ONE_SHOT_PAT"
PG=Path("/usr/lib/postgresql/17/bin")
HOST="aws-1-ap-south-1.pooler.supabase.com"
CA_URL="https://supabase-downloads.s3-ap-southeast-1.amazonaws.com/prod/ssl/prod-ca-2021.crt"
CA_SHA="700723581420dd1ac98fd7e9ac529f0ef210eadcaf87fc868a3ad7d114c2f3b7"
MAX_ARCHIVE=16*1024*1024
MAX_META=128*1024
ROLE_NAME=re.compile(r"[A-Za-z_][A-Za-z_0-9]{0,62}")
LOCKED="""  protected-live-capture:
    if: ${{ false }}
    permissions: {}
    runs-on: ubuntu-24.04
    steps:
      - name: Await separate reviewed activation and protected credential delivery
        run: exit 1
"""
class Rejected(RuntimeError): pass
def require(ok,code):
    if not ok: raise Rejected(code)
def load(filename,name):
    path=ROOT/"scripts/ops"/filename
    spec=importlib.util.spec_from_file_location(name,path)
    require(spec is not None and spec.loader is not None,"MODULE_REJECTED")
    module=importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module

def env_clean():
    return {k:os.environ[k] for k in ("PATH","HOME","LANG","LC_ALL","TMPDIR") if k in os.environ}
def run(args,code,*,env=None,timeout=30,data=None,archive_limit=False):
    def limit():
        resource.setrlimit(resource.RLIMIT_FSIZE,(MAX_ARCHIVE,MAX_ARCHIVE))
    try:
        r=subprocess.run([str(x) for x in args],input=data,stdin=None if data is not None else subprocess.DEVNULL,
          stdout=subprocess.PIPE,stderr=subprocess.PIPE,env=env_clean() if env is None else env,
          timeout=timeout,check=False,preexec_fn=limit if archive_limit else None)
        require(r.returncode==0,code)
        return r.stdout
    except (OSError,subprocess.TimeoutExpired):
        raise Rejected(code) from None

class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self,*args,**kwargs): return None
def opener():
    return urllib.request.build_opener(urllib.request.ProxyHandler({}),
        urllib.request.HTTPSHandler(context=ssl.create_default_context()),NoRedirect())
class Issuer:
    def __init__(self,plan): self.plan=plan;self.used=False
    def once(self,token):
        require(not self.used,"ISSUER_REPLAY_REJECTED")
        require(type(token) is str and re.fullmatch(r"sbp_fc[a-zA-Z0-9_-]{20,256}",token),
                "SCOPED_PAT_FORMAT_REJECTED")
        self.used=True
        start=time.monotonic()
        req=urllib.request.Request(self.plan.ENDPOINT,method="POST",data=b'{"read_only":true}',
             headers={"Authorization":"Bearer "+token,"Content-Type":"application/json","Accept":"application/json"})
        try:
            with opener().open(req,timeout=20) as response:
                require(response.status==201 and response.geturl()==self.plan.ENDPOINT,"ISSUER_RESPONSE_REJECTED")
                raw=response.read(8193)
                require(0<len(raw)<=8192,"ISSUER_RESPONSE_SIZE_REJECTED")
            obj=json.loads(raw)
            require(type(obj) is dict and set(obj)=={"role","password","ttl_seconds"}
              and obj["role"]==self.plan.NATIVE_LOGIN and type(obj["ttl_seconds"]) is int
              and 225<=obj["ttl_seconds"]<=300 and type(obj["password"]) is str
              and 16<=len(obj["password"])<=256 and all(33<=ord(c)<=126 for c in obj["password"]),
              "ISSUED_ROLE_OR_TTL_REJECTED")
            return obj["password"],start+obj["ttl_seconds"]
        except Rejected: raise
        except Exception: raise Rejected("ISSUER_REQUEST_FAILED_NO_RETRY") from None

def ca_preflight(work):
    try:
        with opener().open(urllib.request.Request(CA_URL,method="GET"),timeout=12) as response:
            require(response.status==200 and response.geturl()==CA_URL,"CA_FETCH_REJECTED")
            data=response.read(4097)
        require(0<len(data)<=4096 and hashlib.sha256(data).hexdigest()==CA_SHA,"CA_PIN_REJECTED")
        ca=work/"supabase-ca.pem";ca.write_bytes(data);ca.chmod(0o600)
        with socket.create_connection((HOST,5432),timeout=10) as sock:
            sock.settimeout(10);sock.sendall(struct.pack("!II",8,80877103))
            require(sock.recv(1)==b"S","TLS_NEGOTIATION_REJECTED")
            with ssl.create_default_context(cafile=str(ca)).wrap_socket(sock,server_hostname=HOST): pass
        return ca
    except Rejected: raise
    except Exception: raise Rejected("CA_TLS_PREFLIGHT_REJECTED") from None

# Extended effective grant matrix includes REFERENCES and MAINTAIN; no extra
# relation or sequence grants, no additional schema/database CREATE privilege.
def grant_matrix_sql(plan,fixture=False):
    expected=plan.FIXTURE_EXCEPTIONS if fixture else plan.NATIVE_EXCEPTIONS
    values=[]
    for idx,(schema,rel,kind,ext) in enumerate(expected):
        table="ARRAY['DELETE']::text[]" if idx==0 else ("ARRAY['DELETE','INSERT','MAINTAIN','REFERENCES','TRIGGER','TRUNCATE','UPDATE']::text[]" if kind=="r" else "ARRAY[]::text[]")
        seq="ARRAY['UPDATE','USAGE']::text[]" if kind=="S" else "ARRAY[]::text[]"
        col="true" if kind=="r" and idx!=0 else "false"
        values.append(f"('{schema}','{rel}','{kind}','{ext}',{table},{seq},{col},{col},{col})")
    return f"""WITH expected(nsp,rel,kind,ext,tg,sg,ci,cu,cr) AS (VALUES {','.join(values)}),
    actual AS (SELECT n.nspname::text,c.relname::text,c.relkind::text,e.extname::text,
      CASE WHEN c.relkind='S' THEN ARRAY[]::text[] ELSE
        ARRAY(SELECT p FROM unnest(ARRAY['DELETE','INSERT','MAINTAIN','REFERENCES','TRIGGER','TRUNCATE','UPDATE']) p
          WHERE has_table_privilege(current_user,c.oid,p) ORDER BY p) END AS tg,
      CASE WHEN c.relkind='S' THEN ARRAY(SELECT p FROM unnest(ARRAY['UPDATE','USAGE']) p
          WHERE has_sequence_privilege(current_user,c.oid,p) ORDER BY p) ELSE ARRAY[]::text[] END AS sg,
      CASE WHEN c.relkind='S' THEN false ELSE has_any_column_privilege(current_user,c.oid,'INSERT') END AS ci,
      CASE WHEN c.relkind='S' THEN false ELSE has_any_column_privilege(current_user,c.oid,'UPDATE') END AS cu,
      CASE WHEN c.relkind='S' THEN false ELSE has_any_column_privilege(current_user,c.oid,'REFERENCES') END AS cr
      FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
      LEFT JOIN pg_depend d ON d.classid='pg_class'::regclass AND d.objid=c.oid AND d.objsubid=0
          AND d.refclassid='pg_extension'::regclass AND d.deptype='e'
      LEFT JOIN pg_extension e ON e.oid=d.refobjid
      WHERE n.nspname NOT IN ('pg_catalog','information_schema')
      AND n.nspname NOT LIKE 'pg_toast%' AND n.nspname NOT LIKE 'pg_temp_%'
      AND ((c.relkind IN ('r','p','v','m','f') AND
        (has_table_privilege(current_user,c.oid,'INSERT,UPDATE,DELETE,TRUNCATE,TRIGGER,REFERENCES,MAINTAIN')
        OR has_any_column_privilege(current_user,c.oid,'INSERT,UPDATE,REFERENCES')))
        OR (c.relkind='S' AND has_sequence_privilege(current_user,c.oid,'UPDATE,USAGE'))))
      SELECT (SELECT count(*) FROM actual)=4
        AND NOT EXISTS(SELECT * FROM actual EXCEPT SELECT * FROM expected)
        AND NOT EXISTS(SELECT * FROM expected EXCEPT SELECT * FROM actual)"""

# Narrow application fingerprint, NOT full schema parity: definitions, ACLs,
# ownership, RLS flags, constraints, indexes and non-internal triggers in public.
FINGERPRINT="""WITH entries AS (
 SELECT jsonb_build_array('rel',c.relname,c.relkind,pg_get_userbyid(c.relowner),c.relacl::text,c.relrowsecurity,c.relforcerowsecurity)::text item
 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public'
 UNION ALL SELECT jsonb_build_array('column',c.relname,row_number() OVER (PARTITION BY c.oid ORDER BY a.attnum),a.attname,format_type(a.atttypid,a.atttypmod),
 a.attnotnull,a.attidentity,a.attgenerated,a.attacl::text,pg_get_expr(d.adbin,d.adrelid))::text
 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace JOIN pg_attribute a ON a.attrelid=c.oid
 LEFT JOIN pg_attrdef d ON d.adrelid=c.oid AND d.adnum=a.attnum
 WHERE n.nspname='public' AND a.attnum>0 AND NOT a.attisdropped
 UNION ALL SELECT jsonb_build_array('constraint',c.relname,k.conname,pg_get_constraintdef(k.oid))::text
 FROM pg_constraint k JOIN pg_class c ON c.oid=k.conrelid JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public'
 UNION ALL SELECT jsonb_build_array('index',c.relname,pg_get_indexdef(c.oid))::text
 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND c.relkind='i'
 UNION ALL SELECT jsonb_build_array('routine',p.proname,pg_get_function_identity_arguments(p.oid),
   pg_get_userbyid(p.proowner),p.proacl::text,pg_get_functiondef(p.oid))::text
 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public' AND p.prokind IN ('f','p','w')
 UNION ALL SELECT jsonb_build_array('policy',c.relname,p.polname,p.polpermissive,p.polcmd,
  ARRAY(SELECT CASE WHEN roleid=0 THEN 'PUBLIC' ELSE pg_get_userbyid(roleid) END FROM unnest(p.polroles) roleid ORDER BY 1),
  pg_get_expr(p.polqual,p.polrelid),pg_get_expr(p.polwithcheck,p.polrelid))::text
 FROM pg_policy p JOIN pg_class c ON c.oid=p.polrelid JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public'
 UNION ALL SELECT jsonb_build_array('trigger',c.relname,t.tgname,pg_get_triggerdef(t.oid),t.tgenabled)::text
 FROM pg_trigger t JOIN pg_class c ON c.oid=t.tgrelid JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND NOT t.tgisinternal)
 SELECT md5(coalesce(string_agg(item,E'\\n' ORDER BY item),'')) FROM entries"""

def proof_args(plan,strict,mode="native-plan"):
    require(mode in ("native-plan","fixture"),"PROOF_MODE_REJECTED")
    parent=(strict.NATIVE_ROLES if mode=="native-plan" else strict.SYNTHETIC_ROLES)[1]
    proof=plan.exception_proof_sql(strict,mode).decode()
    prefix="BEGIN READ ONLY;\nSET LOCAL ROLE "+parent+";\n"
    require(proof.endswith("ROLLBACK;\n") and proof.startswith(prefix),"PROOF_LAYOUT_REJECTED")
    select=proof[len(prefix):-len("ROLLBACK;\n")]
    require(select.startswith("SELECT CASE") and select.endswith("END;\n"),"PROOF_QUERY_REJECTED")
    meta=f"""SELECT json_build_object('matrix',({grant_matrix_sql(plan,mode=="fixture")}),
 'roles',(SELECT coalesce(json_agg(rolname ORDER BY rolname),'[]'::json) FROM pg_roles
    WHERE left(rolname,3)<>'pg_' AND rolname<>'postgres'),
 'version',current_setting('server_version_num'),
 'ttl',(SELECT floor(extract(epoch from (rolvaliduntil-clock_timestamp())))::int FROM pg_roles WHERE rolname=session_user),
 'event_count',(SELECT count(*) FROM pg_event_trigger),
 'external_safe',NOT EXISTS(SELECT 1 FROM pg_foreign_server) AND NOT EXISTS(SELECT 1 FROM pg_subscription)
   AND NOT EXISTS(SELECT 1 FROM pg_foreign_table),
 'fingerprint',({FINGERPRINT}));"""
    return [PG/"psql","-XqAtw","-v","ON_ERROR_STOP=1","-v","VERBOSITY=verbose",
      "-c","SET SESSION CHARACTERISTICS AS TRANSACTION READ ONLY",
      "-c","SET search_path=pg_catalog","-c","SET statement_timeout='15s'","-c","SET lock_timeout='2s'",
      "-c","BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY",
      "-c","SET LOCAL ROLE "+parent,"-c",select,"-c",meta,"-c","ROLLBACK"]

def metadata(raw):
    try:
        require(type(raw) is bytes and 0<len(raw)<=MAX_META,"METADATA_SIZE_REJECTED")
        lines=raw.decode().strip().splitlines()
        require(len(lines)==2 and lines[0]=="PASS","ROLE_OR_EXCEPTION_PROOF_FAILED")
        v=json.loads(lines[1])
        require(type(v) is dict and set(v)=={"matrix","roles","version","ttl","event_count","external_safe","fingerprint"},
          "METADATA_SHAPE_REJECTED")
        require(v["matrix"] is True and v["external_safe"] is True and type(v["version"]) is str
          and re.fullmatch(r"17[0-9]{4}",v["version"]) and type(v["ttl"]) is int and 0<v["ttl"]<=300
          and type(v["event_count"]) is int and 0<=v["event_count"]<=100
          and type(v["fingerprint"]) is str and re.fullmatch(r"[a-f0-9]{32}",v["fingerprint"]),
          "METADATA_MATRIX_OR_SCOPE_REJECTED")
        validate_roles(v["roles"])
        return v
    except Rejected: raise
    except Exception: raise Rejected("METADATA_PARSE_REJECTED") from None
def validate_roles(roles):
    require(type(roles) is list and len(roles)<=500 and all(type(x) is str and ROLE_NAME.fullmatch(x)
        and not x.startswith("pg_") and x!="postgres" for x in roles)
        and len(set(roles))==len(roles),"ROLE_MANIFEST_REJECTED")

def dump_flags(parent):
    # Whole schema (not rows) except migration history schema and global
    # publication/subscription entries. Never use inherited connection args.
    return ["-w","--role="+parent,"--schema-only","--format=custom",
      "--no-publications","--no-subscriptions","--exclude-schema=supabase_migrations","--lock-wait-timeout=2s"]
def toc_filter(raw,events):
    require(type(raw) is bytes and 0<len(raw)<MAX_ARCHIVE,"TOC_SIZE_REJECTED")
    entries=0;omitted=0;out=[]
    for line in raw.decode("utf-8").splitlines():
        if not line.strip() or line.startswith(";"):
            out.append(line);continue
        m=re.fullmatch(r"\d+;\s+\d+\s+\d+\s+(.+)",line)
        require(m is not None,"TOC_FORMAT_REJECTED")
        item=m.group(1);entries+=1
        require(not re.match(r"(TABLE DATA|SEQUENCE SET|MATERIALIZED VIEW DATA|BLOB(S| DATA| COMMENTS)?|LARGE OBJECT|STATISTICS DATA|SUBSCRIPTION|PUBLICATION|SERVER|FOREIGN SERVER|FOREIGN TABLE|FOREIGN DATA WRAPPER|USER MAPPING)(\s|$)",item),
                "TOC_DATA_OR_EXTERNAL_REJECTED")
        # Do not restore event triggers or any of their dependent TOC entries.
        if re.search(r"(^|\s)EVENT TRIGGER(\s|$)",item):
            omitted+=int(item.startswith("EVENT TRIGGER "))
            out.append("; "+line)
        else: out.append(line)
    require(entries>0 and omitted==events,"TOC_EVENT_INVENTORY_REJECTED")
    return ("\n".join(out)+"\n").encode()

def branch_context(e):
    sha=e.get("GITHUB_SHA","")
    require(e.get("GITHUB_ACTIONS")=="true" and e.get("GITHUB_REPOSITORY")==REPO
       and e.get("GITHUB_EVENT_NAME")=="push" and e.get("GITHUB_REF")==BRANCH
       and e.get("GITHUB_WORKFLOW_REF")==WORKFLOW and e.get("GITHUB_WORKFLOW_SHA")==sha
       and e.get("RUNNER_ENVIRONMENT")=="github-hosted" and e.get("RUNNER_OS")=="Linux"
       and e.get("GITHUB_RUN_ATTEMPT")=="1" and re.fullmatch(r"[a-f0-9]{40}",sha),
       "PROTECTED_BRANCH_CONTEXT_REQUIRED")
    return sha

def verify_local_dependencies(fixture):
    for tool in ("psql","pg_dump","pg_restore"):
        version=run([PG/tool,"--version"],"PG17_CLIENT_REQUIRED").decode().strip()
        require(re.search(r"\b17\.[0-9]+\b",version),"PG17_CLIENT_REQUIRED")
    require(run(["docker","context","inspect","--format","{{.Endpoints.docker.Host}}"],"LOCAL_DOCKER_REQUIRED").decode().strip().startswith("unix://"),"REMOTE_DOCKER_REJECTED")
    run(["docker","image","inspect",fixture.IMAGE],"PINNED_IMAGE_REQUIRED")
    require(run(["git","-C",fixture.CANDIDATE,"rev-parse","HEAD"],"CANDIDATE_PIN_FAILED").decode().strip()==fixture.PIN,"CANDIDATE_PIN_REJECTED")

def branch_preflight(fixture):
    e=os.environ
    sha=branch_context(e)
    require(fixture.no_credential_env(e),"NO_TOKEN_PREFLIGHT_CREDENTIAL_REJECTED")
    require(run(["git","-C",ROOT,"rev-parse","HEAD"],"HEAD_CHECK").decode().strip()==sha,"BRANCH_HEAD_REJECTED")
    verify_local_dependencies(fixture)
    print("IT_CUSTOM_EXACT_BRANCH_NO_TOKEN_PREFLIGHT_PASS",flush=True)

def live_guard(fixture):
    e=os.environ
    sha=branch_context(e)
    require(e.get("CPI_IT_CUSTOM_LIVE_APPROVED")=="true"
       and e.get("CPI_IT_CUSTOM_SCOPE_VERIFIED")=="true"
       and e.get("CPI_IT_CUSTOM_EXCEPTION_APPROVED")=="true",
       "PROTECTED_BRANCH_OWNER_APPROVAL_REQUIRED")
    require(e.get("CPI_IT_CUSTOM_APPROVED_SHA")==sha
       and run(["git","-C",ROOT,"rev-parse","HEAD"],"HEAD_CHECK").decode().strip()==sha,
       "APPROVED_SHA_REJECTED")
    for k in e:
        if k in (ISSUER_SECRET,"CPI_IT_CUSTOM_LIVE_APPROVED","CPI_IT_CUSTOM_APPROVED_SHA",
                 "CPI_IT_CUSTOM_SCOPE_VERIFIED","CPI_IT_CUSTOM_EXCEPTION_APPROVED"): continue
        require(not k.startswith(fixture.NO_CREDS),"UNEXPECTED_CREDENTIAL_OR_OVERRIDE")
    verify_local_dependencies(fixture)

def capture(work,plan,strict,fixture):
    ca=ca_preflight(work)
    token=os.environ.pop(ISSUER_SECRET,"")
    try: password,deadline=Issuer(plan).once(token)
    finally: del token
    print("IT_CUSTOM_NATIVE_ROLE_ISSUED_REVOKE_PAT_NOW",flush=True)
    env=env_clean()
    env.update(PGHOST=HOST,PGPORT="5432",PGUSER=plan.NATIVE_LOGIN+"."+plan.PROJECT,PGDATABASE="postgres",
      PGPASSWORD=password,PGSSLMODE="verify-full",PGSSLROOTCERT=str(ca),PGGSSENCMODE="disable",
      PGAPPNAME="cpi-it-custom-schema-only",PGCONNECT_TIMEOUT="10",
      PGOPTIONS="-c default_transaction_read_only=on -c statement_timeout=15000 -c lock_timeout=2000")
    del password
    archive=work/"schema.dump"
    try:
        start=time.monotonic()
        m=metadata(run(proof_args(plan,strict),"SOURCE_ROLE_PROOF_REJECTED",env=env,timeout=35))
        remaining=min(m["ttl"]-(time.monotonic()-start),deadline-time.monotonic())
        budget=strict.capture_budget(remaining,0)
        print("IT_CUSTOM_EXACT_NATIVE_GRANT_MATRIX_PASS",flush=True)
        run([PG/"pg_dump",*dump_flags(strict.NATIVE_ROLES[1]),"--file="+str(archive)],
          "SCHEMA_ONLY_CAPTURE_REJECTED",env=env,timeout=budget,archive_limit=True)
    finally: env.pop("PGPASSWORD",None)
    require(archive.is_file() and 0<archive.stat().st_size<=MAX_ARCHIVE,"ARCHIVE_SIZE_REJECTED")
    raw=archive.read_bytes();archive.unlink()
    require(raw.startswith(b"PGDMP"),"ARCHIVE_MAGIC_REJECTED")
    print("IT_CUSTOM_EPHEMERAL_SCHEMA_CAPTURE_PASS",flush=True)
    return raw,m

def local_restore(fixture,archive,m,*,synthetic=False):
    # All database actions below target a newly created network-none container.
    # No raw archive/DDL/SQL is logged, no external mounts, no source credential.
    with fixture.isolated_db() as name:
        fixture.inspect_isolated(name)
        fixture.ensure_local_admin(name)
        roles=m["roles"];validate_roles(roles)
        existing=set(fixture.sql(name,b"SELECT rolname FROM pg_roles;","LOCAL_ROLES","postgres",admin=True).decode().splitlines())
        missing=sorted(set(roles)-existing)
        if missing:
            sql=("BEGIN;\n"+"".join(f'CREATE ROLE "{r}" NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;\n' for r in missing)+"COMMIT;").encode()
            fixture.sql(name,sql,"LOCAL_ROLE_BOOTSTRAP","postgres",admin=True)
        # Recreate only disposable postgres database because cron uses it.
        proof=fixture.sql(name,b"""SELECT current_database()='template1' AND current_user='supabase_admin'
          AND (SELECT rolsuper FROM pg_roles WHERE rolname=current_user)
          AND current_setting('cron.database_name',true)='postgres';""","LOCAL_RESET_PROOF","template1",admin=True).strip()
        require(proof==b"t","LOCAL_RESET_REJECTED")
        fixture.sql(name,b"ALTER SYSTEM SET cron.launch_active_jobs='off';","LOCAL_CRON_DISABLE","template1",admin=True)
        fixture.sql(name,b"SELECT pg_reload_conf();","LOCAL_CONFIG_RELOAD","template1",admin=True)
        time.sleep(1)
        require(fixture.sql(name,b"SELECT current_setting('cron.launch_active_jobs',true)='off';","LOCAL_CRON_PROOF","template1",admin=True).strip()==b"t","LOCAL_CRON_REJECTED")
        fixture.inspect_isolated(name)
        fixture.sql(name,b"ALTER DATABASE postgres WITH ALLOW_CONNECTIONS false; DROP DATABASE postgres WITH (FORCE); CREATE DATABASE postgres WITH OWNER postgres TEMPLATE template0;",
          "LOCAL_RESET","template1",admin=True)
        fixture.ensure_local_admin(name)
        toc=fixture.dex(name,["pg_restore","--list"],"LOCAL_TOC_READ",archive)
        selected=toc_filter(toc,m["event_count"])
        fixture.dex(name,["sh","-eu","-c","umask 077; cat > /tmp/cpi-it-archive.dump"],"LOCAL_ARCHIVE_STAGE",archive,user="postgres")
        fixture.dex(name,["sh","-eu","-c","umask 077; cat > /tmp/cpi-it-restore.list"],"LOCAL_TOC_STAGE",selected,user="postgres")
        fixture.inspect_isolated(name)
        fixture.dex(name,["pg_restore","-w","-U","supabase_admin","--exit-on-error","--single-transaction",
          "--schema-only","--no-publications","--no-subscriptions","--use-list=/tmp/cpi-it-restore.list","-d","postgres",
          "/tmp/cpi-it-archive.dump"],"LOCAL_SCHEMA_RESTORE_REJECTED",timeout=300,user="postgres")
        fixture.dex(name,["rm","-f","/tmp/cpi-it-archive.dump","/tmp/cpi-it-restore.list"],"LOCAL_ARCHIVE_CLEANUP",user="postgres")
        require(fixture.sql(name,b"SELECT count(*)=0 FROM pg_event_trigger;","LOCAL_NO_EVENT_TRIGGERS","postgres",admin=True).strip()==b"t","LOCAL_EVENT_TRIGGER_REJECTED")
        if fixture.sql(name,b"SELECT to_regclass('cron.job') IS NOT NULL;","LOCAL_CRON_TABLE_CHECK","postgres",admin=True).strip()==b"t":
            require(fixture.sql(name,b"SELECT count(*)=0 FROM cron.job;","LOCAL_CRON_ROWS","postgres",admin=True).strip()==b"t","LOCAL_CRON_JOB_REJECTED")
        got=fixture.sql(name,("SET search_path=pg_catalog; "+FINGERPRINT+";").encode(),"LOCAL_PUBLIC_FINGERPRINT","postgres",admin=True).strip().decode()
        require(got==m["fingerprint"],"LOCAL_PUBLIC_FINGERPRINT_MISMATCH")
        print("IT_CUSTOM_DISCONNECTED_PUBLIC_FINGERPRINT_PASS",flush=True)
        if m["event_count"]:
            print("IT_CUSTOM_EVENT_TRIGGERS_EXCLUDED_RELEASE_HOLD",flush=True)
        # Candidate DDL only, then pinned fixture suffix on disconnected database.
        files=fixture.CANDIDATE/"supabase/verification"
        cp=files/"scoped-custom-payment-candidate.sql";sp=files/"scoped-custom-payment-smoke.sql"
        require(cp.is_file() and sp.is_file() and not cp.is_symlink() and not sp.is_symlink(),"LOCAL_CANDIDATE_FILES_REJECTED")
        candidate=cp.read_bytes();_,suffix=fixture.split_smoke(sp.read_text())
        require(b"Candidate only: NOT a registered migration" in candidate,"LOCAL_CANDIDATE_MARKER_REJECTED")
        if fixture.sql(name,b"SELECT pg_has_role('postgres','service_role','SET');","LOCAL_CANDIDATE_ACTOR","postgres",admin=True).strip()!=b"t":
            fixture.sql(name,b"GRANT service_role TO postgres WITH ADMIN FALSE, INHERIT FALSE, SET TRUE;",
               "LOCAL_ONLY_ACTOR_SETUP","postgres",admin=True)
        fixture.inspect_isolated(name)
        fixture.sql(name,candidate,"LOCAL_CANDIDATE_DDL_REJECTED","postgres")
        fixture.sql(name,suffix,"LOCAL_CANDIDATE_SMOKE_REJECTED","postgres")
        print("IT_CUSTOM_CANDIDATE_REHEARSAL_ON_DISCONNECTED_RESTORE_PASS",flush=True)
    # A scoped fingerprint plus omitted event triggers and migration history is
    # never represented as full production parity or protected Preview.

def selftest(plan,strict):
    wf=(ROOT/".github/workflows/it-custom-live-capture.yml").read_text()
    require(wf.endswith(LOCKED) and "workflow_dispatch:" not in wf and "secrets." not in wf
      and "push:\n    branches: [ops/it-custom-live-capture-20261228]" in wf
      and "--branch-preflight" in wf
      and "upload-artifact" not in wf and "pull_request_target:" not in wf,"LIVE_WORKFLOW_LOCK_REJECTED")
    context={"GITHUB_ACTIONS":"true","GITHUB_REPOSITORY":REPO,"GITHUB_EVENT_NAME":"push",
      "GITHUB_REF":BRANCH,"GITHUB_WORKFLOW_REF":WORKFLOW,"GITHUB_WORKFLOW_SHA":"a"*40,"GITHUB_SHA":"a"*40,
      "RUNNER_ENVIRONMENT":"github-hosted","RUNNER_OS":"Linux","GITHUB_RUN_ATTEMPT":"1"}
    require(branch_context(context)=="a"*40,"BRANCH_CONTEXT_FIXTURE_REJECTED")
    for key,bad in (("GITHUB_REF","refs/heads/main"),("GITHUB_EVENT_NAME","pull_request"),
                    ("GITHUB_RUN_ATTEMPT","2"),("GITHUB_WORKFLOW_SHA","b"*40),
                    ("GITHUB_WORKFLOW_REF",REPO+"/.github/workflows/other.yml@"+BRANCH),
                    ("RUNNER_ENVIRONMENT","self-hosted")):
        try: branch_context(dict(context,**{key:bad}))
        except Rejected: pass
        else: raise Rejected("BAD_BRANCH_CONTEXT_ACCEPTED")
    class Response:
        status=201
        def geturl(self): return plan.ENDPOINT
        def read(self,_): return json.dumps({"role":plan.NATIVE_LOGIN,"password":"synthetic-only-password-1234","ttl_seconds":300}).encode()
        def __enter__(self): return self
        def __exit__(self,*args): pass
    class Transport:
        calls=0
        def open(self,req,timeout):
            self.calls+=1
            require(req.full_url==plan.ENDPOINT and req.get_method()=="POST" and req.data==b'{"read_only":true}',"MOCK_FIXED_REQUEST_REJECTED")
            return Response()
    transport=Transport();issuer=Issuer(plan)
    with patch(__name__+".opener",return_value=transport):
        password,deadline=issuer.once("sbp_fc"+20*"x")
        require(password=="synthetic-only-password-1234" and deadline>time.monotonic() and transport.calls==1,"ISSUER_SELFTEST")
        try: issuer.once("sbp_fc"+20*"x")
        except Rejected: pass
        else: raise Rejected("MOCK_REPLAY_ACCEPTED")
    require(transport.calls==1,"MOCK_DUPLICATE_CALL")
    class FailedTransport:
        calls=0
        def open(self,req,timeout):
            self.calls+=1
            raise TimeoutError("synthetic")
    failed=FailedTransport();failed_issuer=Issuer(plan)
    with patch(__name__+".opener",return_value=failed):
        for _ in range(2):
            try: failed_issuer.once("sbp_fc"+20*"x")
            except Rejected: pass
            else: raise Rejected("MOCK_FAILED_ISSUER_ACCEPTED")
    require(failed.calls==1 and failed_issuer.used,"MOCK_FAILURE_RETRIED")
    args=proof_args(plan,strict)
    require(args[-2:]==["-c","ROLLBACK"] and "BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY" in args
      and "SET LOCAL ROLE "+strict.NATIVE_ROLES[1] in args,"PROOF_COMMAND_SEQUENCE_REJECTED")
    require(NoRedirect().redirect_request(None,None,302,None,None,None) is None,"REDIRECT_NOT_BLOCKED")
    good=b"; header\n1; 0 0 TABLE public t postgres\n2; 0 0 EVENT TRIGGER - inert postgres\n3; 0 0 COMMENT - EVENT TRIGGER inert postgres\n"
    selected=toc_filter(good,1)
    require(b"; 2;" in selected and b"; 3;" in selected and b"1; 0 0 TABLE" in selected,"TOC_EVENT_EXCLUSION_REJECTED")
    for bad in (b"1; 0 0 TABLE DATA public t postgres",b"1; 0 0 SERVER - t postgres",b"1; 0 0 SUBSCRIPTION - t postgres"):
        try: toc_filter(bad,0)
        except Rejected: pass
        else: raise Rejected("UNSAFE_TOC_ACCEPTED")
    require("--schema-only" in dump_flags(strict.NATIVE_ROLES[1]) and "--exclude-schema=supabase_migrations" in dump_flags(strict.NATIVE_ROLES[1]),"DUMP_FLAGS_REJECTED")
    require("MAINTAIN" in grant_matrix_sql(plan) and "REFERENCES" in grant_matrix_sql(plan),"MATRIX_REJECTED")
    print("IT_CUSTOM_REAL_EXECUTOR_OFFLINE_CONTRACT_PASS",flush=True)

def synthetic(fixture,plan,strict):
    require(os.environ.get("GITHUB_ACTIONS")=="true" and os.environ.get("GITHUB_REPOSITORY")==REPO
      and os.environ.get("RUNNER_OS")=="Linux" and fixture.no_credential_env(os.environ),"SYNTHETIC_ENV_REJECTED")
    require(fixture.run(["git","-C",str(fixture.CANDIDATE),"rev-parse","HEAD"],"CANDIDATE_PIN_FAILED").decode().strip()==fixture.PIN,"CANDIDATE_PIN_REJECTED")
    require(fixture.run(["docker","context","inspect","--format","{{.Endpoints.docker.Host}}"],"DOCKER_CONTEXT_FAILED").decode().strip().startswith("unix://"),"REMOTE_DOCKER_REJECTED")
    fixture.run(["docker","pull",fixture.IMAGE],"PINNED_IMAGE_PULL_FAILED",timeout=600)
    # Check the exact extended effective grant matrix against inert fixture objects.
    with fixture.isolated_db() as name:
        fixture.prepare_db(name,source=True)
        fixture.sql(name,b"""CREATE SCHEMA cpi_it_mock_cron; CREATE SCHEMA cpi_it_mock_net;
CREATE TABLE cpi_it_mock_cron.details(id int); CREATE TABLE cpi_it_mock_net.response(id int);
CREATE TABLE cpi_it_mock_net.queue(id int); CREATE SEQUENCE cpi_it_mock_net.queue_id_seq;
GRANT DELETE ON cpi_it_mock_cron.details TO cpi_it_custom_capture_parent;
GRANT ALL PRIVILEGES ON cpi_it_mock_net.response,cpi_it_mock_net.queue TO cpi_it_custom_capture_parent;
GRANT USAGE,UPDATE ON SEQUENCE cpi_it_mock_net.queue_id_seq TO cpi_it_custom_capture_parent;""","LOCAL_MATRIX_FIXTURE")
        fixture.sql(name,b"""ALTER EXTENSION plpgsql ADD TABLE cpi_it_mock_cron.details;
ALTER EXTENSION plpgsql ADD TABLE cpi_it_mock_net.response; ALTER EXTENSION plpgsql ADD TABLE cpi_it_mock_net.queue;
ALTER EXTENSION plpgsql ADD SEQUENCE cpi_it_mock_net.queue_id_seq;""","LOCAL_MATRIX_MEMBERSHIP",admin=True)
        q=("BEGIN READ ONLY; SET LOCAL ROLE "+fixture.PARENT+"; "+grant_matrix_sql(plan,True)+"; ROLLBACK;").encode()
        require(fixture.readonly_sql(name,q,"LOCAL_MATRIX").strip()==b"t","LOCAL_MATRIX_REJECTED")
        # Run the *same psql command sequence* as the native path, under the
        # fixture login/parent and exact inert exception set, not only a SQL snippet.
        fixture.sql(name,b"""ALTER ROLE cpi_it_custom_capture_parent LOGIN PASSWORD NULL;
DO $$ BEGIN EXECUTE format('ALTER ROLE cpi_it_custom_capture_login VALID UNTIL %L',
 clock_timestamp()+interval '300 seconds'); END $$;""","LOCAL_PROTOCOL_ROLE","postgres",admin=True)
        actual_args=proof_args(plan,strict,"fixture")
        reply=fixture.dex(name,["psql","-h","127.0.0.1","-U",fixture.LOGIN,"-d",fixture.DB,*actual_args[1:]],
            "LOCAL_PSQL_PROTOCOL",synthetic_password=True,allow_failure=True)
        if reply.returncode:
            # Fixed inert synthetic fixture only; bounded error category. Never used in live.
            err=re.search(rb"ERROR:\s+([0-9A-Z]{5}):\s*([^\r\n]{1,150})",reply.stderr)
            if err: print("SYNTHETIC_PROTOCOL_SQLSTATE="+err.group(1).decode()+" "+err.group(2).decode("utf-8","replace"),flush=True)
            raise Rejected("LOCAL_PSQL_PROTOCOL_REJECTED")
        parsed=metadata(reply.stdout)
        require(parsed["matrix"] is True and parsed["event_count"]==0,"LOCAL_PROTOCOL_METADATA_REJECTED")
        print("IT_CUSTOM_NATIVE_PSQL_PROTOCOL_SIMULATION_PASS",flush=True)
        fixture.sql(name,b"GRANT UPDATE ON cpi_it_mock_cron.details TO cpi_it_custom_capture_parent;","LOCAL_MATRIX_EXTRA")
        require(fixture.readonly_sql(name,q,"LOCAL_MATRIX_NEGATIVE").strip()==b"f","LOCAL_MATRIX_EXTRA_ACCEPTED")
    print("IT_CUSTOM_REAL_EXECUTOR_MATRIX_SIMULATION_PASS",flush=True)
    files=fixture.CANDIDATE/"supabase/verification"
    ddl,_=fixture.split_smoke((files/"scoped-custom-payment-smoke.sql").read_text())
    with fixture.isolated_db() as source:
        fixture.prepare_db(source,source=True)
        fixture.sql(source,ddl,"SOURCE_FIXTURE_DDL")
        fixture.sql(source,fixture.CANARY,"SOURCE_CANARY")
        # Physical attnum gaps are not preserved by logical pg_dump restore.
        fixture.sql(source,b"""CREATE TABLE public.cpi_logical_ordinal_probe(a int, dropped int, c text);
ALTER TABLE public.cpi_logical_ordinal_probe DROP COLUMN dropped;""","LOCAL_DROPPED_COLUMN_FIXTURE")
        require(fixture.sql(source,b"""SELECT count(*)=1 FROM pg_attribute
          WHERE attrelid='public.cpi_logical_ordinal_probe'::regclass AND attnum=2 AND attisdropped;""",
          "LOCAL_DROPPED_COLUMN_PROOF").strip()==b"t","LOCAL_DROPPED_COLUMN_REJECTED")
        fixture.sql(source,b"""CREATE FUNCTION public.cpi_inert_event() RETURNS event_trigger LANGUAGE plpgsql AS $$ BEGIN NULL; END $$;
CREATE EVENT TRIGGER cpi_inert_ddl_event ON ddl_command_end EXECUTE FUNCTION public.cpi_inert_event();""","LOCAL_INERT_EVENT_TRIGGER",admin=True)
        fingerprint=fixture.sql(source,("SET search_path=pg_catalog; "+FINGERPRINT+";").encode(),"SOURCE_FINGERPRINT",admin=True).strip().decode()
        roles=fixture.sql(source,b"SELECT coalesce(json_agg(rolname ORDER BY rolname),'[]'::json) FROM pg_roles WHERE left(rolname,3)<>'pg_' AND rolname<>'postgres';","SOURCE_ROLE_MANIFEST",admin=True)
        raw=fixture.dex(source,["pg_dump","-h","127.0.0.1","-U",fixture.LOGIN,*dump_flags(fixture.PARENT),fixture.DB],"SOURCE_SCHEMA_DUMP",timeout=180,synthetic_password=True)
    require(raw.startswith(b"PGDMP") and len(raw)<=MAX_ARCHIVE,"SYNTHETIC_ARCHIVE_REJECTED")
    local_restore(fixture,raw,{"roles":json.loads(roles),"event_count":1,"fingerprint":fingerprint},synthetic=True)
    print("IT_CUSTOM_REAL_EXECUTOR_SYNTHETIC_END_TO_END_PASS",flush=True)

def main():
    p=argparse.ArgumentParser(description=__doc__)
    g=p.add_mutually_exclusive_group(required=True)
    g.add_argument("--selftest",action="store_true");g.add_argument("--synthetic",action="store_true");g.add_argument("--live",action="store_true");g.add_argument("--branch-preflight",action="store_true")
    a=p.parse_args()
    strict=load("plan-it-custom-protected-schema.py","strict")
    plan=load("plan-it-custom-one-shot-token.py","plan")
    fixture=load("rehearse-it-custom-schema.py","fixture")
    if a.selftest or a.synthetic: selftest(plan,strict)
    if a.synthetic:
        try: synthetic(fixture,plan,strict)
        except fixture.Failure as exc:
            code=str(exc)
            require(re.fullmatch(r"[A-Z0-9_]+(?::[0-9A-Z]{5})?",code) is not None,"SYNTHETIC_STAGE_FAILED")
            raise Rejected("SYNTHETIC_STAGE_"+code) from None
    if a.branch_preflight: branch_preflight(fixture)
    if a.live:
        live_guard(fixture)
        # Do all runtime dependency checks before the token is consumed.
        with tempfile.TemporaryDirectory(prefix="cpi-it-schema-",dir=os.environ.get("RUNNER_TEMP")) as scratch:
            work=Path(scratch);work.chmod(0o700)
            archive,m=capture(work,plan,strict,fixture)
            local_restore(fixture,archive,m)
        print("IT_CUSTOM_LIVE_REHEARSAL_FINISHED_RELEASE_HOLD",flush=True)
if __name__=="__main__":
    try: main()
    except Rejected as exc:
        print(str(exc),flush=True)
        raise SystemExit(1) from None
    except (Exception,KeyboardInterrupt):
        print("IT_CUSTOM_EXECUTOR_FAILED_CLOSED",flush=True)
        raise SystemExit(1) from None
