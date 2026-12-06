// Konfiguration kommt aus app.json. Mit LUNAXORA_WEB_BASE lässt sich der Web-Export für einen
// Unterordner bauen, z. B.:
//   LUNAXORA_WEB_BASE=/Web npx expo export --platform web --output-dir dist-web
// Das war die Browser-Version unter lunaxora.de/Web/ – die ist seit dem 5. Dezember 2026 eingestellt
// (/Web/ leitet auf die Startseite um, "web-hochladen.sh web" bricht ab), wird also nicht mehr gebaut.
// Ohne die Variable bleibt alles wie bisher (Mac-App, iPhone, Android).
//
// Android-Push (Firebase Cloud Messaging): Liegt google-services.json im Projektordner, kommt sie in
// den Android-Build (supabase/README.md, Abschnitt Push-Mitteilungen). Ohne die Datei baut Android wie
// bisher – nur ohne Push (Mitteilungen kommen dann, solange Lunaxora offen ist).
const fs = require('fs');
const path = require('path');

const GOOGLE_SERVICES = './google-services.json';

module.exports = ({ config, projectRoot }) => {
  const withFirebase = fs.existsSync(path.join(projectRoot ?? process.cwd(), GOOGLE_SERVICES))
    ? { ...config, android: { ...config.android, googleServicesFile: GOOGLE_SERVICES } }
    : config;
  const base = process.env.LUNAXORA_WEB_BASE;
  if (!base) return withFirebase;
  if (!/^\/[A-Za-z0-9-]+$/.test(base)) throw new Error(`LUNAXORA_WEB_BASE muss wie "/Web" aussehen (jetzt: ${base})`);
  return { ...withFirebase, experiments: { ...withFirebase.experiments, baseUrl: base } };
};
