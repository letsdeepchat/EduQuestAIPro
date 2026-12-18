#!/usr/bin/env bash
# Build the EduQuestAI "lite" APK with only the Android SDK (aapt2, javac, d8,
# zipalign, apksigner). No Gradle, no Google Maven, no AndroidX: useful when
# dl.google.com is unreachable. The Capacitor project in ../android remains
# the primary build (see docs/ANDROID.md).
#
# Usage:  ANDROID_HOME=/path/to/sdk android-lite/build.sh
# Env:    SKIP_WEB=1             reuse an existing dist/ (built with --mode android)
#         APP_VERSION_CODE / APP_VERSION_NAME
#         LITE_KEYSTORE, LITE_KEYSTORE_PASS, LITE_KEY_ALIAS   (default: a local debug key)
#         BUNDLETOOL=/path/to/bundletool-all.jar   also build a signed Android App Bundle (.aab)
#                                                  for Google Play, same package and key
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
LITE="$ROOT/android-lite"
OUT="$ROOT/build/android-lite"
SDK="${ANDROID_HOME:-${ANDROID_SDK_ROOT:-}}"
[ -n "$SDK" ] || { echo "Set ANDROID_HOME to your Android SDK" >&2; exit 1; }

BT="$(ls -d "$SDK"/build-tools/* | sort -V | tail -1)"
PLATFORM="$(ls -d "$SDK"/platforms/android-* | grep -E 'android-[0-9]+$' | sort -V | tail -1)"
ANDROID_JAR="$PLATFORM/android.jar"
# Framework resources to link against (default: the platform jar).
RES_JAR="${LITE_RES_JAR:-$ANDROID_JAR}"
VERSION_CODE="${APP_VERSION_CODE:-1}"
VERSION_NAME="${APP_VERSION_NAME:-1.0-lite}"
# Package name (application id). The Java classes stay in com.eduquestai.prep (like Gradle's namespace).
APP_ID="${APP_ID:-com.eduquestai.prep}"
echo "build-tools: $BT"
echo "platform:    $PLATFORM"

if [ "${SKIP_WEB:-}" != "1" ]; then
  (cd "$ROOT" && npm run build:android)
fi
[ -f "$ROOT/dist/index.html" ] || { echo "dist/ missing: run npm run build:android" >&2; exit 1; }

rm -rf "$OUT" && mkdir -p "$OUT"/{assets,res,gen,classes,dex}

# Web bundle + Capacitor's JS bridge (the shell speaks its protocol)
cp -r "$ROOT/dist" "$OUT/assets/public"
cp "$ROOT/node_modules/@capacitor/android/capacitor/src/main/assets/native-bridge.js" "$OUT/assets/"

# Resources: lite-specific + launcher icons shared with the Capacitor project
cp -r "$LITE/res/." "$OUT/res/"
ICONS="$ROOT/android/app/src/main/res"
for d in "$ICONS"/mipmap-*; do cp -r "$d" "$OUT/res/"; done
cp "$ICONS/values/ic_launcher_background.xml" "$OUT/res/values/"

"$BT/aapt2" compile --dir "$OUT/res" -o "$OUT/res.zip"
"$BT/aapt2" link -o "$OUT/base.apk" -I "$RES_JAR" \
  --manifest "$LITE/AndroidManifest.xml" -A "$OUT/assets" --java "$OUT/gen" \
  --min-sdk-version 24 --target-sdk-version 36 \
  --version-code "$VERSION_CODE" --version-name "$VERSION_NAME" \
  --rename-manifest-package "$APP_ID" \
  "$OUT/res.zip"

if [ -n "${BUNDLETOOL:-}" ]; then
  # The same resources in protobuf format, which an App Bundle needs.
  "$BT/aapt2" link --proto-format -o "$OUT/base-proto.apk" -I "$RES_JAR" \
    --manifest "$LITE/AndroidManifest.xml" -A "$OUT/assets" \
    --min-sdk-version 24 --target-sdk-version 36 \
    --version-code "$VERSION_CODE" --version-name "$VERSION_NAME" \
  --rename-manifest-package "$APP_ID" \
    "$OUT/res.zip"
fi

find "$LITE/src" "$OUT/gen" -name '*.java' > "$OUT/sources.txt"
if [ "${LITE_JAVAC_RELEASE:-}" = "1" ]; then
  # For an android.jar without java.* (e.g. Robolectric's android-all): JDK 8 API + Android classes.
  JAVA_TARGET=(--release 8 -classpath "$ANDROID_JAR")
else
  JAVA_TARGET=(-source 8 -target 8 -bootclasspath "$ANDROID_JAR:$BT/core-lambda-stubs.jar" -classpath "$ANDROID_JAR")
fi
javac -nowarn -Xlint:-options -encoding UTF-8 "${JAVA_TARGET[@]}" \
  -d "$OUT/classes" @"$OUT/sources.txt"
"$BT/d8" --release --min-api 24 --lib "$ANDROID_JAR" --output "$OUT/dex" \
  $(find "$OUT/classes" -name '*.class')
(cd "$OUT/dex" && zip -q "$OUT/base.apk" classes.dex)

"$BT/zipalign" -f -p 4 "$OUT/base.apk" "$OUT/aligned.apk"

KS="${LITE_KEYSTORE:-$HOME/.android/eduquest-lite-debug.jks}"
KS_PASS="${LITE_KEYSTORE_PASS:-android}"
KEY_ALIAS="${LITE_KEY_ALIAS:-eduquest}"
if [ ! -f "$KS" ]; then
  mkdir -p "$(dirname "$KS")"
  keytool -genkeypair -keystore "$KS" -storepass "$KS_PASS" -keypass "$KS_PASS" \
    -alias "$KEY_ALIAS" -keyalg RSA -keysize 2048 -validity 10000 \
    -dname "CN=EduQuestAI Debug" >/dev/null 2>&1
fi
APK="$OUT/EduQuestAI-${VERSION_NAME}.apk"
"$BT/apksigner" sign --ks "$KS" --ks-pass "pass:$KS_PASS" --ks-key-alias "$KEY_ALIAS" \
  --out "$APK" "$OUT/aligned.apk"
"$BT/apksigner" verify "$APK"
echo "APK: $APK ($(du -h "$APK" | cut -f1))"

if [ -n "${BUNDLETOOL:-}" ]; then
  # App Bundle module layout: manifest/, dex/, res/, assets/, resources.pb
  MOD="$OUT/aab-base"
  rm -rf "$MOD" && mkdir -p "$MOD/manifest" "$MOD/dex"
  (cd "$MOD" && unzip -q "$OUT/base-proto.apk")
  mv "$MOD/AndroidManifest.xml" "$MOD/manifest/AndroidManifest.xml"
  cp "$OUT/dex/classes.dex" "$MOD/dex/"
  (cd "$MOD" && zip -q -r "$OUT/base-module.zip" .)
  AAB="$OUT/EduQuestAI-${VERSION_NAME}.aab"
  rm -f "$AAB"
  java -jar "$BUNDLETOOL" build-bundle --modules="$OUT/base-module.zip" --output="$AAB"
  jarsigner -sigalg SHA256withRSA -digestalg SHA-256 -keystore "$KS" -storepass "$KS_PASS" "$AAB" "$KEY_ALIAS" >/dev/null
  jarsigner -verify "$AAB" >/dev/null && echo "AAB signature verified"
  java -jar "$BUNDLETOOL" validate --bundle="$AAB" >/dev/null && echo "AAB valid"
  echo "AAB: $AAB ($(du -h "$AAB" | cut -f1))"
fi
