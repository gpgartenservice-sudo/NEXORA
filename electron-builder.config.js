/**
 * Mac-App als .dmg (npm run mac:dmg) – Ergebnis im Ordner release/.
 *
 * Verpackt wird nur .mac-app/ (desktop/ + dist/, siehe scripts/mac-app.mjs).
 *
 * Signatur: ohne Apple-Entwickler-Zertifikat wird die App nur „ad hoc“
 * signiert. Auf dem eigenen Mac startet sie ganz normal. Auf anderen Macs
 * blockiert macOS das erste Öffnen – dann Meldung schließen (nicht „In den
 * Papierkorb legen“) und in Systemeinstellungen › Datenschutz & Sicherheit
 * bei Lunaxora auf „Trotzdem öffnen“ klicken (Rechtsklick › Öffnen reicht seit
 * macOS 15 nicht mehr; so steht es auch in der Tester-Mail und auf
 * lunaxora.de/Tester/, siehe supabase/README.md Abschnitt 30). Für eine
 * Weitergabe ohne diese Meldung braucht es eine Apple Developer ID und
 * Notarisierung.
 */
module.exports = {
  appId: 'de.lunaxora.app',
  productName: 'Lunaxora',
  copyright: 'Lunaxora',
  directories: { app: '.mac-app', output: 'release' },
  // Electron aus node_modules nehmen (gleiche Version wie bei `npm run mac`) statt jedes Mal
  // von GitHub zu laden – sonst bricht der Bau ab, wenn GitHub gerade hakt (504).
  electronDist: 'node_modules/electron/dist',
  // electron-builder lässt jeden Ordner „node_modules“ weg – auch dist/assets/node_modules,
  // wo Bilder von Expo Router/React Navigation liegen (Zurück-Pfeil, Schließen …). Die zweite
  // Regel holt genau diesen Ordner wieder rein.
  files: ['**/*', 'dist/assets/node_modules/**/*'],
  asar: true,
  // desktop/main.js braucht nur Electron und Node selbst – keine node_modules.
  // Ohne das würde electron-builder alle Pakete des Projekts mit einpacken (~780 MB).
  beforeBuild: async () => false,
  mac: {
    target: [{ target: 'dmg', arch: ['arm64'] }],
    category: 'public.app-category.business',
    icon: 'assets/images/icon.png',
    // ad hoc signieren (ohne Zertifikat) – nötig, damit die App auf Apple-Silicon-Macs startet
    identity: '-',
    hardenedRuntime: false,
    gatekeeperAssess: false,
    notarize: false,
    // Texte für die Nachfragen von macOS
    extendInfo: {
      NSMicrophoneUsageDescription: 'Lunaxora braucht das Mikrofon, damit du mit Luna sprechen kannst.',
      NSAppleEventsUsageDescription:
        'Lunaxora bereitet E-Mails mit Angeboten und Rechnungen in Apple Mail vor – mit dem PDF im Anhang.',
    },
  },
  // Windows-App (npm run win:exe): Installer release/Lunaxora-Setup-<version>.exe
  // Ohne Code-Signatur-Zertifikat zeigt Windows beim ersten Start „Der Computer wurde durch
  // Windows geschützt“ – dann „Weitere Informationen“ › „Trotzdem ausführen“.
  win: {
    target: [{ target: 'nsis', arch: ['x64'] }],
    icon: 'assets/images/icon.png',
  },
  nsis: {
    // Installer mit Schritten: „Nur für mich“ (ohne Admin-Rechte) oder „Für alle Benutzer“, Zielordner wählbar
    oneClick: false,
    perMachine: false,
    allowToChangeInstallationDirectory: true,
    createDesktopShortcut: true,
    createStartMenuShortcut: true,
    shortcutName: 'Lunaxora',
    artifactName: 'Lunaxora-Setup-${version}.exe',
  },
  dmg: {
    title: 'Lunaxora',
    artifactName: 'Lunaxora-${version}-${arch}.dmg',
    // Fenster im Lunaxora-Look: Hintergrund aus scripts/dmg-background (npx electron scripts/dmg-background/render.cjs),
    // background@2x.png daneben wird automatisch für Retina genutzt.
    // Die Fenstergröße kommt aus dem Bild (660 × 400) – `window` würde electron-builder hier ignorieren.
    background: 'assets/dmg/background.png',
    iconSize: 108,
    iconTextSize: 13,
    contents: [
      { x: 170, y: 205, type: 'file' },
      { x: 490, y: 205, type: 'link', path: '/Applications', name: 'Programme' },
    ],
  },
};
