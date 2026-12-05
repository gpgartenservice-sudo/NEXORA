// Android: Release-Builds mit dem Upload-Schlüssel der GbR signieren (für Google Play und die Tester-APK).
// Schlüssel und Passwörter stehen NICHT im Projekt, sondern in ~/.gradle/gradle.properties:
//   LUNAXORA_UPLOAD_STORE_FILE=/Pfad/zu/lunaxora-upload.jks
//   LUNAXORA_UPLOAD_STORE_PASSWORD=…
//   LUNAXORA_UPLOAD_KEY_ALIAS=upload
//   LUNAXORA_UPLOAD_KEY_PASSWORD=…
// Fehlen die Angaben (z. B. auf einem anderen Rechner), bleibt es beim Debug-Schlüssel wie bisher.
// Wirkt bei `npx expo prebuild --platform android` (android/ ist nicht im Git und wird neu erzeugt).
const { withAppBuildGradle } = require('expo/config-plugins');

const MARK = '// lunaxora-release-signing';
const HAS = "project.hasProperty('LUNAXORA_UPLOAD_STORE_FILE')";

function addReleaseSigning(gradle) {
  if (gradle.includes(MARK)) return gradle;
  const debugConfig = /(signingConfigs \{\n\s*debug \{[^}]*\})/;
  if (!debugConfig.test(gradle)) throw new Error('with-release-signing: signingConfigs.debug nicht gefunden');
  gradle = gradle.replace(
    debugConfig,
    `$1
        release { ${MARK}
            if (${HAS}) {
                storeFile file(LUNAXORA_UPLOAD_STORE_FILE)
                storePassword LUNAXORA_UPLOAD_STORE_PASSWORD
                keyAlias LUNAXORA_UPLOAD_KEY_ALIAS
                keyPassword LUNAXORA_UPLOAD_KEY_PASSWORD
            }
        }`,
  );
  const releaseType = /(buildTypes \{[\s\S]*?release \{[\s\S]*?)signingConfig signingConfigs\.debug/;
  if (!releaseType.test(gradle)) throw new Error('with-release-signing: buildTypes.release nicht gefunden');
  return gradle.replace(releaseType, `$1signingConfig ${HAS} ? signingConfigs.release : signingConfigs.debug`);
}

module.exports = function withReleaseSigning(config) {
  return withAppBuildGradle(config, (c) => {
    c.modResults.contents = addReleaseSigning(c.modResults.contents);
    return c;
  });
};
module.exports.addReleaseSigning = addReleaseSigning;
