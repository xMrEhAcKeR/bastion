import json
from typing import Any

from backend.app.models.finding import Finding, ScanDetail


def export_json(scan: ScanDetail) -> dict[str, Any]:
    active_findings = [f for f in scan.findings if not f.is_false_positive]
    return {
        "scan": {
            "id": scan.id,
            "repo_url": scan.repo_url,
            "branch": scan.branch,
            "status": scan.status.value,
            "created_at": scan.created_at,
            "completed_at": scan.completed_at,
            "finding_counts": scan.finding_counts,
        },
        "findings": [f.model_dump() for f in active_findings],
    }


def export_sarif(scan: ScanDetail) -> dict[str, Any]:
    active_findings = [f for f in scan.findings if not f.is_false_positive]

    rules: dict[str, dict] = {}
    results = []

    for finding in active_findings:
        rule_id = finding.rule_id or finding.id
        if rule_id not in rules:
            rules[rule_id] = {
                "id": rule_id,
                "name": finding.title,
                "shortDescription": {"text": finding.title},
                "fullDescription": {"text": finding.description},
                "help": {"text": finding.remediation},
                "properties": {
                    "tags": [finding.category.value, finding.scanner],
                },
            }

        location: dict[str, Any] = {"physicalLocation": {"artifactLocation": {"uri": finding.file}}}
        if finding.line_start:
            location["physicalLocation"]["region"] = {
                "startLine": finding.line_start,
                "endLine": finding.line_end or finding.line_start,
                "snippet": {"text": finding.snippet},
            }

        results.append(
            {
                "ruleId": rule_id,
                "level": _severity_to_sarif_level(finding.severity.value),
                "message": {"text": finding.description or finding.title},
                "locations": [location],
                "properties": {
                    "confidence": finding.confidence.value,
                    "scanner": finding.scanner,
                    "cwe": finding.cwe,
                },
            }
        )

    return {
        "$schema": "https://raw.githubusercontent.com/oasis-tcs/sarif-spec/master/Schemata/sarif-schema-2.1.0.json",
        "version": "2.1.0",
        "runs": [
            {
                "tool": {
                    "driver": {
                        "name": "SourceCodeAnalyzer",
                        "informationUri": "https://github.com/source-code-analyzer",
                        "rules": list(rules.values()),
                    }
                },
                "results": results,
            }
        ],
    }


def _severity_to_sarif_level(severity: str) -> str:
    mapping = {
        "critical": "error",
        "high": "error",
        "medium": "warning",
        "low": "note",
        "info": "note",
    }
    return mapping.get(severity, "warning")
