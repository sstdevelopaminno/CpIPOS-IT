"""Print only finding classification and safe location metadata; never print Match or Secret."""
import json
import pathlib
import re
import sys

def run(path, scope):
    source = pathlib.Path(path)
    if not source.is_file():
        print("Missing Gitleaks report:", scope)
        return 1
    findings = json.loads(source.read_text(encoding="utf-8"))
    if findings is None:
        findings = []
    if not isinstance(findings, list):
        return 1
    print(f"Gitleaks {scope}: {len(findings)} findings")
    for finding in findings:
        rule = finding.get("RuleID", "")
        file = finding.get("File", "")
        line = finding.get("StartLine", 0)
        # Never print arbitrary report text, credential values, commit messages or snippets.
        if isinstance(rule, str) and re.fullmatch(r"[a-zA-Z0-9_.-]{1,100}", rule):
            safe_rule = rule
        else:
            safe_rule = "unknown"
        if isinstance(file, str) and re.fullmatch(r"[a-zA-Z0-9_./()\[\]@ -]{1,300}", file) and not file.startswith("/") and ".." not in file.split("/"):
            safe_file = file
        else:
            safe_file = "[path withheld]"
        safe_line = line if isinstance(line, int) and 0 <= line <= 10000000 else 0
        print(f"{safe_rule} | {safe_file}:{safe_line}")
    return 1 if findings else 0

if __name__ == "__main__":
    try:
        sys.exit(run(sys.argv[1], sys.argv[2]))
    except Exception as exc:
        print("Gitleaks metadata processing failed:", type(exc).__name__)
        sys.exit(1)
