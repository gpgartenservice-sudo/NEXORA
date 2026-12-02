// Konfiguration kommt aus app.json. Nur für die Browser-Version unter lunaxora.de/Web/ wird der
// Unterordner gesetzt (bash scripts/web-hochladen.sh web baut so):
//   LUNAXORA_WEB_BASE=/Web npx expo export --platform web --output-dir dist-web
// Ohne die Variable bleibt alles wie bisher (Mac-App, iPhone, Android).
module.exports = ({ config }) => {
  const base = process.env.LUNAXORA_WEB_BASE;
  if (!base) return config;
  if (!/^\/[A-Za-z0-9-]+$/.test(base)) throw new Error(`LUNAXORA_WEB_BASE muss wie "/Web" aussehen (jetzt: ${base})`);
  return { ...config, experiments: { ...config.experiments, baseUrl: base } };
};
