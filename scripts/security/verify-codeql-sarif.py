"""Fail closed on CodeQL SARIF results. No raw snippets or secret values printed."""
import json
import pathlib
import sys

def verify(directory):
    files = sorted(pathlib.Path(directory).rglob("*.sarif"))
    if not files:
        raise ValueError("No SARIF output")
    findings = 0
    runs = 0
    for file in files:
        data = json.loads(file.read_text(encoding="utf-8"))
        if data.get("version") != "2.1.0" or not isinstance(data.get("runs"), list) or not data["runs"]:
            raise ValueError("Invalid SARIF structure")
        for run in data["runs"]:
            runs += 1
            if not isinstance(run.get("results"), list):
                raise ValueError("Missing results")
            if any(inv.get("executionSuccessful") is False for inv in run.get("invocations", [])):
                raise ValueError("CodeQL reported failed execution")
            for finding in run["results"]:
                findings += 1
                print("CodeQL finding:", str(finding.get("ruleId", "unknown"))[:160])
    print(f"CodeQL runs={runs}; findings={findings}")
    return 1 if findings else 0

if __name__ == "__main__":
    try:
        sys.exit(verify(sys.argv[1]))
    except Exception as exc:
        print("CodeQL verification failed:", type(exc).__name__)
        sys.exit(1)
