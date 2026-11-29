from pathlib import Path
import re

root = Path("astro_mobile")
if not (root / "pubspec.yaml").is_file():
    raise SystemExit("Flutter source not found; refusing to continue.")

changed = []
for path in root.rglob("*.dart"):
    source = path.read_text(encoding="utf-8")
    updated = re.sub(
        r"(?m)^\s*import\s+['\"][^'\"]*notification_service\.dart['\"];\s*\n",
        "",
        source,
    )
    updated = re.sub(
        r"(?m)^\s*await\s+NotificationService\.instance\.bindCurrentCustomerPhone\([^\n]*\);\s*\n?",
        "",
        updated,
    )
    if updated != source:
        path.write_text(updated, encoding="utf-8")
        changed.append(str(path.relative_to(root)))

remaining = []
for path in root.rglob("*.dart"):
    source = path.read_text(encoding="utf-8")
    if "notification_service.dart" in source or "NotificationService" in source:
        remaining.append(str(path.relative_to(root)))

if remaining:
    raise SystemExit("Legacy notification bindings remain: " + ", ".join(remaining))

print("Late-generated Flutter screens checked; stale notification service imports/calls removed.")
print("Changed files: " + (", ".join(changed) if changed else "none"))
