#!/usr/bin/env python3
"""Configure Meta/Facebook App Events SDK for ASTRO MOBILE Android builds."""
from pathlib import Path
import os
import re

APP_ID = "1675709157687676"
CLIENT_TOKEN = os.environ.get("FACEBOOK_CLIENT_TOKEN", "").strip()
if not CLIENT_TOKEN:
    raise SystemExit("Missing GitHub Actions secret FACEBOOK_CLIENT_TOKEN; add it in repository Settings > Secrets and variables > Actions.")

root = Path("astro_mobile/android/app")
manifest = root / "src/main/AndroidManifest.xml"
if not manifest.is_file():
    raise SystemExit("AndroidManifest.xml not found")
gradle = next((p for p in (root / "build.gradle.kts", root / "build.gradle") if p.is_file()), None)
if gradle is None:
    raise SystemExit("Android app Gradle file not found")

# Keep credentials out of logs. The client token is written only to generated build input.
res = root / "src/main/res/values"
res.mkdir(parents=True, exist_ok=True)
strings = res / "facebook_strings.xml"
strings.write_text(
    '<?xml version="1.0" encoding="utf-8"?>\n'
    '<resources>\n'
    f'    <string name="facebook_app_id">{APP_ID}</string>\n'
    f'    <string name="facebook_client_token">{CLIENT_TOKEN}</string>\n'
    f'    <string name="fb_login_protocol_scheme">fb{APP_ID}</string>\n'
    '</resources>\n',
    encoding="utf-8",
)

source = gradle.read_text(encoding="utf-8")
dependency = "com.facebook.android:facebook-core:latest.release"
if dependency not in source:
    if gradle.suffix == ".kts":
        line = f'    implementation("{dependency}")'
    else:
        line = f"    implementation '{dependency}'"
    match = re.search(r"(?m)^\\s*dependencies\\s*\\{", source)
    if match:
        brace = source.find("{", match.start())
        depth = 0
        end = None
        for i in range(brace, len(source)):
            if source[i] == "{":
                depth += 1
            elif source[i] == "}":
                depth -= 1
                if depth == 0:
                    end = i
                    break
        if end is None:
            raise SystemExit("Unclosed Gradle dependencies block")
        source = source[:end] + "\\n" + line + "\\n" + source[end:]
    else:
        # Some recent Flutter templates omit an app-level dependencies block.
        source = source.rstrip() + "\\n\\ndependencies {\\n" + line + "\\n}\\n"
    gradle.write_text(source, encoding="utf-8")

text = manifest.read_text(encoding="utf-8")
if "com.facebook.sdk.ApplicationId" not in text:
    marker = "</application>"
    if marker not in text:
        raise SystemExit("Android application closing tag not found")
    metadata = '''
        <meta-data android:name="com.facebook.sdk.ApplicationId" android:value="@string/facebook_app_id" />
        <meta-data android:name="com.facebook.sdk.ClientToken" android:value="@string/facebook_client_token" />
        <meta-data android:name="com.facebook.sdk.AutoInitEnabled" android:value="true" />
        <meta-data android:name="com.facebook.sdk.AutoLogAppEventsEnabled" android:value="true" />
'''
    text = text.replace(marker, metadata + "    " + marker, 1)
elif "com.facebook.sdk.ClientToken" not in text:
    marker = "</application>"
    text = text.replace(marker, '        <meta-data android:name="com.facebook.sdk.ClientToken" android:value="@string/facebook_client_token" />\n    ' + marker, 1)

if "android.permission.INTERNET" not in text:
    text = text.replace("<application", '    <uses-permission android:name="android.permission.INTERNET" />\n\n    <application', 1)

manifest.write_text(text, encoding="utf-8")
# Verify only non-secret configuration values; never print the token.
check = manifest.read_text(encoding="utf-8")
if "com.facebook.sdk.ApplicationId" not in check or "com.facebook.sdk.ClientToken" not in check:
    raise SystemExit("Facebook manifest metadata verification failed")
if dependency not in gradle.read_text(encoding="utf-8"):
    raise SystemExit("Facebook SDK dependency verification failed")
if APP_ID not in strings.read_text(encoding="utf-8"):
    raise SystemExit("Facebook App ID resource verification failed")
print("Meta App Events SDK configured; App ID, client-token resource, manifest metadata, and Gradle dependency verified.")
