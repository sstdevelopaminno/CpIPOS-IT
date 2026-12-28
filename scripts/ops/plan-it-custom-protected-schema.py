#!/usr/bin/env python3
"""IT CUSTOM protected capture preparation: offline contract + synthetic-only proof.

No live executor, URI, credential issuer, secret reference, upload, or dispatch.
The production capture job deliberately remains disabled.
"""
import argparse
import importlib.util
import os
from pathlib import Path
import re
import subprocess
import time

ROOT = Path(__file__).resolve().parents[2]
WORKFLOW = ROOT / ".github/workflows/it-custom-protected-schema-plan.yml"
HELPER = ROOT / "scripts/ops/rehearse-it-custom-schema.py"
CANDIDATE = "edf717bf23ce3b71fc5eb6bf23bc10ab4f8367bc"
SYNTHETIC_ROLES = ("cpi_it_custom_capture_login", "cpi_it_custom_capture_parent")
NATIVE_ROLES = ("cli_login_supabase_read_only_user", "supabase_read_only_user")
MAX_TTL_SECONDS = 300
MIN_CAPTURE_SECONDS = 210
EXPIRY_RESERVE_SECONDS = 15
MAX_CAPTURE_SECONDS = 255
# No host, URI, user-supplied argument or file destination accepted.
SCHEMA_ONLY_FLAGS = ("--no-password", "--schema-only", "--format=custom",
                     "--no-publications", "--no-subscriptions",
                     "--lock-wait-timeout=2s")
LOCKED_JOB = """  protected-capture:
    if: ${{ false }}
    permissions: {}
    runs-on: ubuntu-24.04
    steps:
      - name: Activation prohibited pending separate owner approval
        run: exit 1
"""

class Rejected(RuntimeError):
    pass

def require(condition, code):
    if not condition:
        raise Rejected(code)

def capture_budget(ttl, elapsed):
    require(type(ttl) in (float, int) and type(elapsed) in (float, int)
            and 0 <= elapsed < MAX_TTL_SECONDS and 0 < ttl <= MAX_TTL_SECONDS,
            "TTL_INPUT_REJECTED")
    budget = min(MAX_CAPTURE_SECONDS, int(ttl - elapsed - EXPIRY_RESERVE_SECONDS))
    require(budget >= MIN_CAPTURE_SECONDS, "TTL_CAPTURE_BUDGET_REJECTED")
    return budget

def proof_sql(roles, schema_names, parent_login=False):
    # The only callers are the fixed synthetic fixture and offline native plan
    # selftest. It is never sent to any remote database.
    require(type(parent_login) is bool and (roles, schema_names, parent_login) in (
        (SYNTHETIC_ROLES, ("public", "cpi_it_canary"), False),
        (SYNTHETIC_ROLES, ("public", "cpi_it_canary"), True),
        (NATIVE_ROLES, ("public",), True),
    ), "PROOF_SCOPE_REJECTED")
    login, parent = roles
    # Native Supabase parent is LOGIN-capable; never use its direct login.
    # The session identity above must be the expiring SET-only child.
    parent_login_guard = "r.rolcanlogin" if parent_login else "NOT r.rolcanlogin"
    # Fail on application OR operational-extension write grants. No exception
    # is authorized. A selected dump scope does not constrain role privileges.
    non_system = ("n.nspname NOT IN ('pg_catalog','information_schema') "
                  "AND n.nspname NOT LIKE 'pg_toast%' AND n.nspname NOT LIKE 'pg_temp_%'")
    return f"""BEGIN READ ONLY;
SET LOCAL ROLE {parent};
SELECT CASE
  WHEN NOT (session_user='{login}' AND current_user='{parent}'
    AND current_setting('transaction_read_only')='on'
    AND current_setting('default_transaction_read_only')='on')
    THEN 'IDENTITY_OR_READONLY_REJECTED'
  WHEN NOT (
    EXISTS (SELECT 1 FROM pg_roles r WHERE r.rolname=session_user
      AND r.rolcanlogin AND NOT r.rolinherit
      AND NOT (r.rolsuper OR r.rolcreaterole OR r.rolcreatedb OR r.rolreplication OR r.rolbypassrls)
      AND r.rolvaliduntil >= clock_timestamp() + interval '225 seconds'
      AND r.rolvaliduntil <= clock_timestamp() + interval '300 seconds')
    AND EXISTS (SELECT 1 FROM pg_roles r WHERE r.rolname=current_user
      AND {parent_login_guard} AND r.rolinherit AND r.rolbypassrls
      AND NOT (r.rolsuper OR r.rolcreaterole OR r.rolcreatedb OR r.rolreplication))
    AND EXISTS (SELECT 1 FROM pg_auth_members m JOIN pg_roles u ON u.oid=m.member
      JOIN pg_roles r ON r.oid=m.roleid WHERE u.rolname=session_user AND r.rolname=current_user
      AND m.set_option AND NOT m.inherit_option AND NOT m.admin_option)
    AND (SELECT count(*) FROM pg_auth_members m JOIN pg_roles u ON u.oid=m.member
      WHERE u.rolname=session_user)=1
    AND pg_has_role(current_user,'pg_read_all_data','USAGE')
    AND NOT EXISTS (SELECT 1 FROM pg_roles r WHERE
      (pg_has_role(session_user,r.oid,'MEMBER') OR pg_has_role(current_user,r.oid,'MEMBER'))
      AND r.rolname NOT IN ('{login}','{parent}','pg_read_all_data','pg_monitor',
        'pg_read_all_settings','pg_read_all_stats','pg_stat_scan_tables')))
    THEN 'ROLE_OR_EXPIRY_REJECTED'
  WHEN has_database_privilege(current_user,current_database(),'CREATE')
    OR EXISTS (SELECT 1 FROM pg_namespace n WHERE {non_system}
      AND has_schema_privilege(current_user,n.oid,'CREATE'))
    OR EXISTS (SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
      WHERE {non_system} AND c.relkind IN ('r','p','v','m','f')
      AND (has_table_privilege(current_user,c.oid,'INSERT,UPDATE,DELETE,TRUNCATE,TRIGGER')
        OR has_any_column_privilege(current_user,c.oid,'INSERT,UPDATE')))
    OR EXISTS (SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
      WHERE {non_system} AND c.relkind='S'
      AND has_sequence_privilege(current_user,c.oid,'UPDATE,USAGE'))
    THEN 'GLOBAL_WRITE_GRANT_REJECTED'
  ELSE 'PASS' END;
ROLLBACK;
""".encode()

def validate_workflow():
    raw = WORKFLOW.read_text()
    require(raw.endswith(LOCKED_JOB) and raw.count("protected-capture:") == 1
            and "workflow_dispatch:" not in raw and "pull_request_target:" not in raw
            and "secrets." not in raw and "upload-artifact" not in raw
            and "persist-credentials: false" in raw,
            "WORKFLOW_LOCK_REJECTED")

def selftest():
    validate_workflow()
    for ttl, elapsed, expected in ((300, 0, 255), (250, 10, 225), (225, 0, 210)):
        require(capture_budget(ttl, elapsed) == expected, "TTL_SELFTEST")
    for ttl, elapsed in ((224,0),(300,76),(301,0),(300,-1),(float("nan"),0),(300,float("inf"))):
        try: capture_budget(ttl,elapsed)
        except Rejected: pass
        else: raise Rejected("TTL_NEGATIVE_SELFTEST")
    require(set(SCHEMA_ONLY_FLAGS) == {"--no-password","--schema-only","--format=custom",
            "--no-publications","--no-subscriptions","--lock-wait-timeout=2s"},
            "DUMP_FLAGS_REJECTED")
    native = proof_sql(NATIVE_ROLES, ("public",), True)
    require(b"BEGIN READ ONLY;" in native and b"ROLLBACK;" in native
            and b"cli_login_supabase_read_only_user" in native
            and b"cpi_it_canary" not in native and b"GLOBAL_WRITE_GRANT_REJECTED" in native
            and b"AND r.rolcanlogin AND r.rolinherit" in native,
            "NATIVE_PLAN_REJECTED")
    try: proof_sql(NATIVE_ROLES, ("other",), True)
    except Rejected: pass
    else: raise Rejected("PROOF_SCOPE_NEGATIVE_SELFTEST")
    try: proof_sql(NATIVE_ROLES, ("public",), False)
    except Rejected: pass
    else: raise Rejected("NATIVE_PARENT_LOGIN_MISMATCH_ACCEPTED")
    print("IT_CUSTOM_PROTECTED_LOCK_AND_CONTRACT_PASS", flush=True)

def rehearsal():
    loader = importlib.util.spec_from_file_location("synthetic_fixture", HELPER)
    require(loader is not None and loader.loader is not None, "HELPER_LOAD_REJECTED")
    fixture = importlib.util.module_from_spec(loader)
    loader.loader.exec_module(fixture)
    require(os.environ.get("GITHUB_ACTIONS") == "true"
            and os.environ.get("GITHUB_REPOSITORY") == "sstdevelopaminno/CpIPOS-IT"
            and os.environ.get("RUNNER_OS") == "Linux"
            and fixture.no_credential_env(os.environ), "SYNTHETIC_ENV_REJECTED")
    require(fixture.PIN == CANDIDATE and (fixture.LOGIN, fixture.PARENT) == SYNTHETIC_ROLES,
            "FIXTURE_PIN_REJECTED")
    require(fixture.run(["git","-C",str(fixture.CANDIDATE),"rev-parse","HEAD"],
                        "CANDIDATE_PIN_FAILED").decode().strip() == CANDIDATE,
            "CANDIDATE_SHA_REJECTED")
    host = fixture.run(["docker","context","inspect","--format","{{.Endpoints.docker.Host}}"],
                       "DOCKER_CONTEXT_FAILED").decode().strip()
    require(host.startswith("unix://"), "REMOTE_DOCKER_REJECTED")
    fixture.run(["docker","pull",fixture.IMAGE],"PINNED_IMAGE_PULL_FAILED",timeout=600)
    smoke = fixture.CANDIDATE / "supabase/verification/scoped-custom-payment-smoke.sql"
    require(smoke.is_file() and not smoke.is_symlink(), "FIXTURE_PATH_REJECTED")
    ddl, _ = fixture.split_smoke(smoke.read_text())
    with fixture.isolated_db() as name:
        fixture.prepare_db(name, source=True)
        fixture.sql(name, ddl, "SOURCE_FIXTURE_DDL")
        fixture.sql(name, fixture.CANARY, "SOURCE_CANARY")
        proof = proof_sql(SYNTHETIC_ROLES, ("public","cpi_it_canary"))
        def ttl(seconds):
            require(seconds in (15, 300), "TEST_TTL_REJECTED")
            fixture.inspect_isolated(name)
            fixture.sql(name, f"""DO $$ BEGIN
              EXECUTE format('ALTER ROLE cpi_it_custom_capture_login VALID UNTIL %L',
                clock_timestamp()+interval '{seconds} seconds'); END $$;""".encode(),
                "LOCAL_ONLY_EXPIRY_SETUP", "postgres", admin=True)
        def expect(code, stage, query=None):
            actual = fixture.readonly_sql(name, proof if query is None else query, stage).strip()
            require(actual == code.encode(), stage + "_REJECTED")
        ttl(300)
        expect("PASS","SYNTHETIC_ROLE_PROOF")
        expect("IDENTITY_OR_READONLY_REJECTED","SYNTHETIC_READONLY_NEGATIVE",
            proof.replace(b"SET LOCAL ROLE cpi_it_custom_capture_parent;",
                         b"SET LOCAL ROLE cpi_it_custom_capture_parent; SET LOCAL default_transaction_read_only=off;"))
        ttl(15)
        expect("ROLE_OR_EXPIRY_REJECTED","SYNTHETIC_EXPIRY_NEGATIVE")
        ttl(300)
        fixture.sql(name,b"GRANT INSERT ON public.tenants TO cpi_it_custom_capture_parent;",
                    "LOCAL_ONLY_NEGATIVE_GRANT")
        try:
            expect("GLOBAL_WRITE_GRANT_REJECTED","SYNTHETIC_WRITE_GRANT_NEGATIVE")
        finally:
            fixture.sql(name,b"REVOKE INSERT ON public.tenants FROM cpi_it_custom_capture_parent;",
                        "LOCAL_ONLY_NEGATIVE_REVOKE")
        fixture.sql(name,b"GRANT INSERT (id) ON public.tenants TO cpi_it_custom_capture_parent;",
                    "LOCAL_ONLY_NEGATIVE_COLUMN_GRANT")
        try:
            expect("GLOBAL_WRITE_GRANT_REJECTED","SYNTHETIC_COLUMN_GRANT_NEGATIVE")
        finally:
            fixture.sql(name,b"REVOKE INSERT (id) ON public.tenants FROM cpi_it_custom_capture_parent;",
                        "LOCAL_ONLY_NEGATIVE_COLUMN_REVOKE")
        expect("PASS","SYNTHETIC_FINAL_ROLE_PROOF")
        # Reproduce native parent LOGIN metadata without giving it a password
        # and without passing any credentials to the parent.
        fixture.inspect_isolated(name)
        fixture.sql(name,b"ALTER ROLE cpi_it_custom_capture_parent LOGIN PASSWORD NULL;",
                    "LOCAL_ONLY_PARENT_LOGIN_SETUP", "postgres", admin=True)
        require(fixture.sql(name,b"""SELECT rolcanlogin AND rolpassword IS NULL FROM pg_authid
          WHERE rolname='cpi_it_custom_capture_parent';""",
          "LOCAL_ONLY_PARENT_PASSWORD_ABSENCE", "postgres", admin=True).strip()==b"t",
          "LOCAL_ONLY_PARENT_PASSWORD_REJECTED")
        ttl(300)
        expect("ROLE_OR_EXPIRY_REJECTED","SYNTHETIC_WRONG_PARENT_MODE")
        proof = proof_sql(SYNTHETIC_ROLES, ("public","cpi_it_canary"), True)
        expect("PASS","SYNTHETIC_NATIVE_PARENT_LOGIN_PROOF")
        # Deliberately place a write grant OUTSIDE the selected dump schemas.
        # Never install/enable an actual extension, scheduler, or HTTP function.
        fixture.sql(name,b"""CREATE SCHEMA cpi_it_extra_scope;
          CREATE TABLE cpi_it_extra_scope.probe(id int);
          GRANT INSERT ON cpi_it_extra_scope.probe TO cpi_it_custom_capture_parent;""",
          "LOCAL_ONLY_OUTSIDE_SCOPE_GRANT")
        try:
            expect("GLOBAL_WRITE_GRANT_REJECTED","SYNTHETIC_OUTSIDE_SCOPE_GRANT_NEGATIVE")
        finally:
            fixture.sql(name,b"""REVOKE INSERT ON cpi_it_extra_scope.probe
              FROM cpi_it_custom_capture_parent; DROP SCHEMA cpi_it_extra_scope CASCADE;""",
              "LOCAL_ONLY_OUTSIDE_SCOPE_CLEANUP")
        expect("PASS","SYNTHETIC_NATIVE_GLOBAL_ROLE_RECHECK")
        print("IT_CUSTOM_NATIVE_ROLE_AND_GLOBAL_GRANT_GUARD_PASS",flush=True)
        print("IT_CUSTOM_PROTECTED_SYNTHETIC_ROLE_PROOF_PASS",flush=True)

def main():
    parser = argparse.ArgumentParser(description=__doc__)
    mode = parser.add_mutually_exclusive_group(required=True)
    mode.add_argument("--selftest",action="store_true")
    mode.add_argument("--synthetic",action="store_true")
    args = parser.parse_args()
    selftest()
    if args.synthetic:
        rehearsal()

if __name__ == "__main__":
    try:
        main()
    except (Rejected, subprocess.TimeoutExpired) as exc:
        print(str(exc) if isinstance(exc,Rejected) else "SYNTHETIC_TIMEOUT",flush=True)
        raise SystemExit(1)
    except Exception:
        # No raw exception, SQL, credentials or archive output.
        print("SYNTHETIC_PROOF_EXECUTION_FAILED",flush=True)
        raise SystemExit(1)
