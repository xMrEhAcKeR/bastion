from backend.app.models.finding import Confidence, FindingCreate


def normalize_findings(findings: list[FindingCreate]) -> list[FindingCreate]:
    """Dedupe findings and upgrade confidence when multiple scanners agree."""
    grouped: dict[tuple, list[FindingCreate]] = {}

    for finding in findings:
        key = (
            finding.file,
            finding.line_start or 0,
            finding.rule_id or finding.title,
        )
        grouped.setdefault(key, []).append(finding)

    result: list[FindingCreate] = []
    for group in grouped.values():
        primary = group[0]
        scanners = {f.scanner for f in group}

        if len(scanners) >= 2 and primary.category.value == "secret":
            primary.confidence = Confidence.CONFIRMED
        elif primary.confidence == Confidence.LIKELY and len(group) > 1:
            primary.confidence = Confidence.CONFIRMED

        if len(group) > 1:
            primary.raw_refs = list({ref for f in group for ref in f.raw_refs if ref})
            primary.description = primary.description or group[1].description

        result.append(primary)

    severity_order = {"critical": 0, "high": 1, "medium": 2, "low": 3, "info": 4}
    result.sort(key=lambda f: (severity_order.get(f.severity.value, 5), f.file, f.line_start or 0))
    return result
