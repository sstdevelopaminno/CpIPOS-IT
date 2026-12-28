#!/usr/bin/env python3
"""One-shot IT CUSTOM issuer contract, simulated transport and extension proof.

No live transport, token input, secret, host connection, dispatch, or issuer.
Default strict proof in #266 is unchanged. This is a separate proposed exception
contract, not activation. All credential-like input here is a fixed dummy.
"""
import argparse
import importlib.util
import os
from pathlib import Path
import subprocess

ROOT = Path(__file__).resolve().parents[2]
WORKFLOW = ROOT / ".github/workflows/it-custom-one-shot-token-plan.yml"
STRICT = ROOT / "scripts/ops/plan-it-custom-protected-schema.py"
FIXTURE = ROOT / "scripts/ops/rehearse-it-custom-schema.py"
# Public project reference already present in the reviewed CPI POS118 code.
PROJECT = "deejlitaivfnsbwqdugy"
ENDPOINT = f"https://api.supabase.com/v1/projects/{PROJECT}/cli/login-role"
NATIVE_LOGIN = "cli_login_supabase_read_only_user"
PERMISSIONS = ("database_write",)
DUMMY = "synthetic-not-a-real-credential"
NATIVE_EXCEPTIONS = (
    ("cron","job_run_details","r","pg_cron"),
    ("net","_http_response","r","pg_net"),
    ("net","http_request_queue","r","pg_net"),
    ("net","http_request_queue_id_seq","S","pg_net"),
)
# Inert tables/sequence in a disposable DB; no cron or HTTP extension enabled.
FIXTURE_EXCEPTIONS = (
    ("cpi_it_mock_cron","details","r","plpgsql"),
    ("cpi_it_mock_net","response","r","plpgsql"),
    ("cpi_it_mock_net","queue","r","plpgsql"),
    ("cpi_it_mock_net","queue_id_seq","S","plpgsql"),
)
LOCKED = """  protected-issuer:
    if: ${{ false }}
    permissions: {}
    runs-on: ubuntu-24.04
    steps:
      - name: No issuer activation or credentials authorized
        run: exit 1
"""

class Rejected(RuntimeError):
    pass

def require(ok, code):
    if not ok:
        raise Rejected(code)

def load(path, name):
    spec = importlib.util.spec_from_file_location(name, path)
    require(spec is not None and spec.loader is not None, "MODULE_REJECTED")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module

def validate_scope(evidence):
    # Synthetic review evidence only. A token prefix is NOT proof of scope.
    # Actual Dashboard scope/expiry evidence and revocation must be independently
    # verified; the plan does not accept a token or produce one.
    require(type(evidence) is dict and set(evidence)=={
        "project_refs","permissions","expiry_verified","reviewed","manual_revoke_required"},
        "SCOPE_EVIDENCE_REJECTED")
    require(evidence["project_refs"] == (PROJECT,) and evidence["permissions"] == PERMISSIONS
            and evidence["expiry_verified"] is True and evidence["reviewed"] is True
            and evidence["manual_revoke_required"] is True, "TOKEN_SCOPE_REJECTED")

class SimulatedTransport:
    """In-memory only: no HTTP, socket, file, environment, token or subprocess."""
    def __init__(self, response=None):
        self.calls = 0
        self.response = response if response is not None else {
            "role": NATIVE_LOGIN, "password": DUMMY, "ttl_seconds": 300}
    def post(self, url, body):
        require(url == ENDPOINT and body == {"read_only":True}, "MOCK_REQUEST_REJECTED")
        self.calls += 1
        return self.response

class OneAttempt:
    def __init__(self):
        self.used = False
    def simulate(self, evidence, transport, strict):
        # Lock before the only issuance call, regardless of its response.
        require(not self.used and type(transport) is SimulatedTransport, "ATTEMPT_REJECTED")
        validate_scope(evidence)
        self.used=True
        result=transport.post(ENDPOINT, {"read_only":True})
        require(type(result) is dict and set(result)=={"role","password","ttl_seconds"}
                and result["role"] == NATIVE_LOGIN and result["password"] == DUMMY
                and type(result["ttl_seconds"]) is int, "MOCK_RESPONSE_REJECTED")
        budget=strict.capture_budget(result["ttl_seconds"],0)
        # Never return password, URI, or token. A PAT is not intrinsically single-use.
        return {"role_proof_required":True,"budget_seconds":budget,"manual_revoke_required":True}

def exception_proof_sql(strict, mode):
    # Fixed source only, no arbitrary SQL or exception input.
    require(mode in ("fixture","native-plan"),"EXCEPTION_MODE_REJECTED")
    if mode == "fixture":
        baseline = strict.proof_sql(strict.SYNTHETIC_ROLES, ("public","cpi_it_canary"), True)
        expected = FIXTURE_EXCEPTIONS
    else:
        baseline = strict.proof_sql(strict.NATIVE_ROLES, ("public",), True)
        expected = NATIVE_EXCEPTIONS
    # Retain the exact prior identity, expiry, membership, database and schema
    # CREATE guard. Replace only table/sequence write-grant checks as a separate
    # proposed policy. This has no live executor or activation.
    anchor=b"    OR EXISTS (SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace"
    tail=b"    THEN 'GLOBAL_WRITE_GRANT_REJECTED'\n  ELSE 'PASS' END;\nROLLBACK;\n"
    require(baseline.count(anchor)==2 and baseline.endswith(tail),"STRICT_LAYOUT_REJECTED")
    prefix=baseline.split(anchor,1)[0]
    require(b"session_user=" in prefix
            and b"ROLE_OR_EXPIRY_REJECTED" in prefix
            and b"has_database_privilege" in prefix and b"has_schema_privilege" in prefix,
            "STRICT_PREFIX_REJECTED")
    values=",\n".join("("+",".join("'"+item+"'" for item in row)+")" for row in expected)
    # Exact set equality, including actual extension membership (not a name
    # coincidence). Missing, extra or wrong extension object fails closed.
    replacement=f"""    OR NOT (
      WITH expected(nsp,rel,kind,ext) AS (VALUES {values}),
      granted AS (
        SELECT n.nspname::text AS nsp,c.relname::text AS rel,c.relkind::text AS kind,
               e.extname::text AS ext
        FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
        LEFT JOIN pg_depend d ON d.classid='pg_class'::regclass AND d.objid=c.oid
          AND d.objsubid=0 AND d.refclassid='pg_extension'::regclass AND d.deptype='e'
        LEFT JOIN pg_extension e ON e.oid=d.refobjid
        WHERE n.nspname NOT IN ('pg_catalog','information_schema')
          AND n.nspname NOT LIKE 'pg_toast%' AND n.nspname NOT LIKE 'pg_temp_%'
          AND ((c.relkind IN ('r','p','v','m','f') AND
                (has_table_privilege(current_user,c.oid,'INSERT,UPDATE,DELETE,TRUNCATE,TRIGGER')
                 OR has_any_column_privilege(current_user,c.oid,'INSERT,UPDATE')))
               OR (c.relkind='S' AND has_sequence_privilege(current_user,c.oid,'UPDATE,USAGE')))
      )
      SELECT (SELECT count(*) FROM granted)=4
        AND NOT EXISTS (SELECT * FROM granted EXCEPT SELECT * FROM expected)
        AND NOT EXISTS (SELECT * FROM expected EXCEPT SELECT * FROM granted))
    THEN 'EXCEPTION_SET_REJECTED'
  ELSE 'PASS' END;
ROLLBACK;
""".encode()
    return prefix+replacement

def selftest(strict):
    raw=WORKFLOW.read_text()
    require(raw.endswith(LOCKED) and raw.count("protected-issuer:")==1
            and "workflow_dispatch:" not in raw and "pull_request_target:" not in raw
            and "secrets." not in raw and "upload-artifact" not in raw
            and "persist-credentials: false" in raw, "ISSUER_LOCK_REJECTED")
    ev={"project_refs":(PROJECT,), "permissions":PERMISSIONS, "expiry_verified":True,
        "reviewed":True, "manual_revoke_required":True}
    t=SimulatedTransport()
    gate=OneAttempt()
    require(gate.simulate(ev,t,strict)=={"role_proof_required":True,
              "budget_seconds":255,"manual_revoke_required":True} and t.calls==1,
            "MOCK_ONE_SHOT_REJECTED")
    try: gate.simulate(ev,t,strict)
    except Rejected: pass
    else: raise Rejected("MOCK_RETRY_ACCEPTED")
    require(t.calls==1,"MOCK_EXTRA_CALL")
    for key,value in (("project_refs",(PROJECT,"other")),("permissions",("database_write","auth_write")),
                      ("expiry_verified",False),("reviewed",False),("manual_revoke_required",False)):
        bad=dict(ev);bad[key]=value
        t=SimulatedTransport()
        try: OneAttempt().simulate(bad,t,strict)
        except Rejected: pass
        else: raise Rejected("BAD_SCOPE_ACCEPTED")
        require(t.calls==0,"BAD_SCOPE_SENT")
    for response in ({"role":"postgres","password":DUMMY,"ttl_seconds":300},
                     {"role":NATIVE_LOGIN,"password":DUMMY,"ttl_seconds":301},
                     {"role":NATIVE_LOGIN,"password":DUMMY,"ttl_seconds":True},
                     {"role":NATIVE_LOGIN,"password":DUMMY,"ttl_seconds":30}):
        t=SimulatedTransport(response); gate=OneAttempt()
        try: gate.simulate(ev,t,strict)
        except (Rejected,strict.Rejected): pass
        else: raise Rejected("BAD_RESPONSE_ACCEPTED")
        require(gate.used and t.calls==1,"BAD_RESPONSE_RETRY_RISK")
        try: gate.simulate(ev,t,strict)
        except Rejected: pass
        else: raise Rejected("BAD_RESPONSE_RETRY_ACCEPTED")
    native=exception_proof_sql(strict,"native-plan")
    require(b"pg_cron" in native and b"pg_net" in native and b"pg_depend" in native
            and b"deptype='e'" in native and b"EXCEPT" in native
            and b"BEGIN READ ONLY;" in native and b"ROLLBACK;" in native,
            "NATIVE_EXCEPTION_CONTRACT_REJECTED")
    print("IT_CUSTOM_ONE_SHOT_SCOPE_AND_LOCK_PASS",flush=True)

def rehearsal(strict):
    fixture=load(FIXTURE,"fixture")
    require(os.environ.get("GITHUB_ACTIONS")=="true"
            and os.environ.get("GITHUB_REPOSITORY")=="sstdevelopaminno/CpIPOS-IT"
            and os.environ.get("RUNNER_OS")=="Linux"
            and fixture.no_credential_env(os.environ),"SYNTHETIC_ENV_REJECTED")
    require(fixture.PIN==strict.CANDIDATE and (fixture.LOGIN,fixture.PARENT)==strict.SYNTHETIC_ROLES,
            "FIXTURE_SOURCE_REJECTED")
    require(fixture.run(["git","-C",str(fixture.CANDIDATE),"rev-parse","HEAD"],
                        "CANDIDATE_PIN_FAILED").decode().strip()==strict.CANDIDATE,
            "CANDIDATE_PIN_REJECTED")
    host=fixture.run(["docker","context","inspect","--format","{{.Endpoints.docker.Host}}"],
                    "DOCKER_CONTEXT_FAILED").decode().strip()
    require(host.startswith("unix://"),"REMOTE_DOCKER_REJECTED")
    fixture.run(["docker","pull",fixture.IMAGE],"PINNED_IMAGE_PULL_FAILED",timeout=600)
    with fixture.isolated_db() as name:
        fixture.prepare_db(name,source=True)
        fixture.inspect_isolated(name)
        # Only inert local fixture objects. plpgsql is already installed;
        # never install cron/net, schedule jobs or issue HTTP.
        fixture.sql(name,b"""CREATE SCHEMA cpi_it_mock_cron;
CREATE SCHEMA cpi_it_mock_net;
CREATE TABLE cpi_it_mock_cron.details(id int);
CREATE TABLE cpi_it_mock_net.response(id int);
CREATE TABLE cpi_it_mock_net.queue(id int);
CREATE SEQUENCE cpi_it_mock_net.queue_id_seq;
GRANT INSERT ON cpi_it_mock_cron.details,cpi_it_mock_net.response,cpi_it_mock_net.queue TO cpi_it_custom_capture_parent;
GRANT USAGE ON SEQUENCE cpi_it_mock_net.queue_id_seq TO cpi_it_custom_capture_parent;""","LOCAL_INERT_FIXTURE")
        fixture.sql(name,b"""ALTER ROLE cpi_it_custom_capture_parent LOGIN PASSWORD NULL;
DO $$ BEGIN EXECUTE format('ALTER ROLE cpi_it_custom_capture_login VALID UNTIL %L',
  clock_timestamp()+interval '300 seconds'); END $$;""","LOCAL_ONLY_NATIVE_FLAGS","postgres",admin=True)
        strict_proof=strict.proof_sql(strict.SYNTHETIC_ROLES,("public","cpi_it_canary"),True)
        proof=exception_proof_sql(strict,"fixture")
        def expect(query,code,stage):
            require(fixture.readonly_sql(name,query,stage).strip()==code.encode(),stage+"_REJECTED")
        expect(strict_proof,"GLOBAL_WRITE_GRANT_REJECTED","STRICT_POLICY_STAYS_LOCKED")
        expect(proof,"EXCEPTION_SET_REJECTED","NAME_ONLY_EXCEPTION_NEGATIVE")
        fixture.sql(name,b"""ALTER EXTENSION plpgsql ADD TABLE cpi_it_mock_cron.details;
ALTER EXTENSION plpgsql ADD TABLE cpi_it_mock_net.response;
ALTER EXTENSION plpgsql ADD TABLE cpi_it_mock_net.queue;
ALTER EXTENSION plpgsql ADD SEQUENCE cpi_it_mock_net.queue_id_seq;""",
          "LOCAL_INERT_EXTENSION_MEMBERSHIP",admin=True)
        expect(proof,"PASS","EXACT_EXTENSION_OBJECT_SET")
        fixture.sql(name,b"""CREATE TABLE cpi_it_mock_net.extra(id int);
GRANT INSERT ON cpi_it_mock_net.extra TO cpi_it_custom_capture_parent;""","LOCAL_EXTRA_GRANT")
        try: expect(proof,"EXCEPTION_SET_REJECTED","EXTRA_OBJECT_NEGATIVE")
        finally: fixture.sql(name,b"REVOKE INSERT ON cpi_it_mock_net.extra FROM cpi_it_custom_capture_parent;",
                             "LOCAL_EXTRA_REVOKE")
        fixture.sql(name,b"REVOKE USAGE ON SEQUENCE cpi_it_mock_net.queue_id_seq FROM cpi_it_custom_capture_parent;",
                    "LOCAL_MISSING_GRANT")
        try: expect(proof,"EXCEPTION_SET_REJECTED","MISSING_OBJECT_NEGATIVE")
        finally: fixture.sql(name,b"GRANT USAGE ON SEQUENCE cpi_it_mock_net.queue_id_seq TO cpi_it_custom_capture_parent;",
                             "LOCAL_RESTORE_GRANT")
        expect(proof,"PASS","EXACT_EXTENSION_SET_RECHECK")
        result=fixture.readonly_sql(name,b"""BEGIN READ ONLY;
SET LOCAL ROLE cpi_it_custom_capture_parent;
INSERT INTO cpi_it_mock_net.queue VALUES (1);
ROLLBACK;""","SYNTHETIC_EXCEPTION_WRITE_DENIED",allow_failure=True)
        require(result.returncode!=0 and b"25006" in result.stderr,"READONLY_EXCEPTION_WRITE_NOT_DENIED")
        expect(strict_proof,"GLOBAL_WRITE_GRANT_REJECTED","STRICT_POLICY_STILL_LOCKED")
    print("IT_CUSTOM_EXACT_EXTENSION_EXCEPTION_SIMULATION_PASS",flush=True)

def main():
    parser=argparse.ArgumentParser(description=__doc__)
    mode=parser.add_mutually_exclusive_group(required=True)
    mode.add_argument("--selftest",action="store_true")
    mode.add_argument("--synthetic",action="store_true")
    args=parser.parse_args()
    strict=load(STRICT,"strict")
    selftest(strict)
    if args.synthetic: rehearsal(strict)

if __name__=="__main__":
    try: main()
    except (Rejected,subprocess.TimeoutExpired) as exc:
        print(str(exc) if isinstance(exc,Rejected) else "SYNTHETIC_TIMEOUT",flush=True)
        raise SystemExit(1)
    except Exception:
        print("SYNTHETIC_EXCEPTION_PROOF_FAILED",flush=True)
        raise SystemExit(1)
