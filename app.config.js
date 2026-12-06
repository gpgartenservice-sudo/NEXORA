// Konfiguration kommt aus app.json. Mit LUNAXORA_WEB_BASE lässt sich der Web-Export für einen
// Unterordner bauen, z. B.:
//   LUNAXORA_WEB_BASE=/Web npx expo export --platform web --output-dir dist-web
// Das war die Browser-Version unter lunaxora.de/Web/ – die ist seit dem 5. Dezember 2026 eingestellt
// (/Web/ leitet auf die Startseite um, "web-hochladen.sh web" bricht ab), wird also nicht mehr gebaut.
// Ohne die Variable bleibt alles wie bisher (Mac-App, iPhone, Android).
module.exports = ({ config }) => {
  const base = process.env.LUNAXORA_WEB_BASE;
  if (!base) return config;
  if (!/^\/[A-Za-z0-9-]+$/.test(base)) throw new Error(`LUNAXORA_WEB_BASE muss wie "/Web" aussehen (jetzt: ${base})`);
  return { ...config, experiments: { ...config.experiments, baseUrl: base } };
};
