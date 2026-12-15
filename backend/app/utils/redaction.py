import re


def redact_secret(value: str, visible_chars: int = 4) -> str:
    """Mask sensitive values in snippets."""
    if not value:
        return ""
    value = value.strip()
    if len(value) <= visible_chars * 2:
        return "*" * len(value)
    return f"{value[:visible_chars]}{'*' * (len(value) - visible_chars * 2)}{value[-visible_chars:]}"


def redact_snippet(snippet: str) -> str:
    """Redact common secret patterns in code snippets."""
    patterns = [
        (r"(?i)(api[_-]?key\s*[=:]\s*['\"]?)([^'\"\s]{8,})", r"\1****"),
        (r"(?i)(password\s*[=:]\s*['\"]?)([^'\"\s]{4,})", r"\1****"),
        (r"(?i)(secret\s*[=:]\s*['\"]?)([^'\"\s]{4,})", r"\1****"),
        # Quoted values assigned to names that contain a credential word (AWS_SECRET_ACCESS_KEY,
        # DB_TOKEN). Quotes are required so `token = jwt.sign(...)` is left alone.
        (
            r"(?i)(\b[\w.-]*(?:secret|passw(?:or)?d|token|credential|private[_-]?key|access[_-]?key)"
            r"[\w.-]*['\"]?\s*[=:]\s*['\"])([^'\"\s*]{8,})",
            lambda m: m.group(1) + redact_secret(m.group(2)),
        ),
        (r"\b((?:sk|rk|pk)_(?:live|test)_[0-9a-zA-Z]{16,})", lambda m: redact_secret(m.group(1))),
        (r"(https://hooks\.slack\.com/services/[\w/]{20,})", lambda m: redact_secret(m.group(1))),
        (r"(://[^/\s:@]+:)([^@\s]{4,})(@)", r"\1****\3"),
        (r"(AKIA[0-9A-Z]{16})", lambda m: redact_secret(m.group(1))),
        (r"(ghp_[a-zA-Z0-9]{20,})", lambda m: redact_secret(m.group(1))),
        (r"(glpat-[a-zA-Z0-9\-_]{20,})", lambda m: redact_secret(m.group(1))),
    ]
    result = snippet
    for pattern, repl in patterns:
        result = re.sub(pattern, repl, result)
    return result
