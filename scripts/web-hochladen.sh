#!/bin/bash
# =====================================================================
#  Lunaxora – Angebotsseite (nur die Seite zum Annehmen, NICHT die App)
#  fertig machen und per SFTP in den Unterordner von lunaxora.de hochladen
#
#  Aufruf (im Projektordner):   bash scripts/web-hochladen.sh
#  Kundenseite (Datenschutz-Link, Ordner "Kunde"):
#                               bash scripts/web-hochladen.sh kunde
#  Kündigungsbutton „Verträge hier kündigen“ (Ordner "kuendigen"):
#                               bash scripts/web-hochladen.sh kuendigen
#  Datenschutz, AGB und AV-Vertrag der App (Ordner "App"):
#                               bash scripts/web-hochladen.sh recht
#  NICHT MEHR: "web" (die ganze App im Browser, lunaxora.de/Web/) – die
#    Browser-Version ist seit dem 5. Dezember 2026 eingestellt. Das Skript
#    bricht bei "web" mit einer Meldung ab. Tester bekommen die Mac-App
#    (npm run mac:dmg, siehe supabase/README.md, Abschnitt 30).
#
#  - Nimmt web-angebot/index.html, setzt die öffentliche Supabase-Adresse und
#    den Publishable Key aus der .env ein und legt das Ergebnis in
#    dist-angebot/index.html ab (die kannst du auch selbst hochladen).
#  - Der Unterordner kommt aus EXPO_PUBLIC_WEB_URL in der .env
#    (https://lunaxora.de/angebot -> Ordner "angebot"). Direkt in den
#    Hauptordner lädt das Skript nie – dort liegt die Lunaxora-Homepage.
#  - Fragt beim ersten Mal Server, Benutzer und den Ordner der Domain ab und
#    merkt sie sich in ~/.nexora-upload.conf (OHNE Passwort).
#  - Das Passwort fragt das Mac-Programm "sftp" selbst ab – es wird
#    nirgends gespeichert.
#  - Lädt nur in einen Ordner hoch, in dessen Pfad "lunaxora" vorkommt, damit
#    nie aus Versehen die Gartenservice-Seite überschrieben wird. Gibt es den
#    Ordner der Domain auf dem Server nicht, bricht sftp ab, ohne etwas zu
#    verändern; den Unterordner legt es bei Bedarf an.
# =====================================================================

set -u
cd "$(dirname "$0")/.." || exit 1
CONF="$HOME/.nexora-upload.conf"

grn() { printf '\033[32m%s\033[0m\n' "$*"; }
red() { printf '\033[31m%s\033[0m\n' "$*"; }

# --- 0. Browser-Version eingestellt (5. Dezember 2026) ---------------------
case "$(printf '%s' "${1:-}" | tr '[:upper:]' '[:lower:]')" in
    web|browser)
        red "Die Browser-Version (lunaxora.de/Web/) ist seit dem 5. Dezember 2026 eingestellt – \"$1\" baut und lädt nichts mehr hoch."
        echo "Auf dem Server liegt im Ordner Web nur noch die .htaccess, die auf die Startseite weiterleitet."
        echo "Tester bekommen stattdessen die Mac-App: npm run mac:dmg, dann release/Lunaxora-<Version>-arm64.dmg"
        echo "als Tester/lunaxora-mac.dmg hochladen (supabase/README.md, Abschnitt 30)."
        exit 1 ;;
esac

# --- 1. Seite fertig machen ------------------------------------------------
envval() { grep -E "^$1=" .env | tail -1 | cut -d= -f2- | tr -d '"'"'"' \r'; }
SB_URL="$(envval EXPO_PUBLIC_SUPABASE_URL)"
SB_KEY="$(envval EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY)"
printf '%s' "$SB_URL" | grep -Eq '^https://[A-Za-z0-9.-]+$' || { red "EXPO_PUBLIC_SUPABASE_URL fehlt oder ist ungültig in der .env."; exit 1; }
printf '%s' "$SB_KEY" | grep -Eq '^[A-Za-z0-9._-]+$' || { red "EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY fehlt oder ist ungültig in der .env."; exit 1; }

# Unterordner aus der Web-Adresse: https://lunaxora.de/angebot -> angebot
WEB_URL="$(envval EXPO_PUBLIC_WEB_URL)"; WEB_URL="${WEB_URL%/}"
SUB="$(printf '%s' "$WEB_URL" | sed -E 's|^https://[^/]+/?||')"
printf '%s' "$SUB" | grep -Eq '^[A-Za-z0-9-]+$' || {
    red "EXPO_PUBLIC_WEB_URL in der .env muss auf einen Unterordner zeigen, z. B. https://lunaxora.de/angebot"
    red "(jetzt: \"$WEB_URL\") – in den Hauptordner wird nie hochgeladen, dort liegt die Homepage."
    exit 1
}

# Welche Seite? Standard: Angebotsseite; "kunde": Kundenseite für neue Kunden
# (Links https://lunaxora.de/Kunde/?einladung=…, Server-Funktion "mail")
SRC="web-angebot"; DIST="dist-angebot"; TEST_URL="$WEB_URL/"; FILES="index.html .htaccess"
case "${1:-angebot}" in
    angebot) ;;
    kunde)
        # Formular + Standard-Datenschutzerklärung
        SRC="web-kunde"; DIST="dist-kunde"; SUB="Kunde"; FILES="index.html datenschutz.html .htaccess"
        TEST_URL="$(printf '%s' "$WEB_URL" | sed -E 's|^(https://[^/]+).*|\1|')/Kunde/" ;;
    kuendigen)
        # Kündigungsbutton nach § 312k BGB (Datenbank: 20261205090000_kuendigung.sql)
        SRC="web-kuendigen"; DIST="dist-kuendigen"; SUB="kuendigen"; FILES="index.html .htaccess"
        TEST_URL="$(printf '%s' "$WEB_URL" | sed -E 's|^(https://[^/]+).*|\1|')/kuendigen/" ;;
    recht)
        # Rechtstexte der App (ohne Platzhalter, werden nur kopiert)
        SRC="web-recht"; DIST="dist-recht"; SUB="App"; FILES="datenschutz.html agb.html avv.html"
        TEST_URL="$(printf '%s' "$WEB_URL" | sed -E 's|^(https://[^/]+).*|\1|')/App/datenschutz.html" ;;
    *) red "Unbekannte Seite \"$1\" – erlaubt: angebot (Standard), kunde, kuendigen oder recht"; exit 1 ;;
esac

mkdir -p "$DIST"
for F in $FILES; do
    sed -e "s|%%SUPABASE_URL%%|$SB_URL|g" -e "s|%%SUPABASE_KEY%%|$SB_KEY|g" "$SRC/$F" > "$DIST/$F"
    if grep -q '%%SUPABASE_' "$DIST/$F"; then red "Platzhalter in $F nicht ersetzt – nichts hochgeladen."; exit 1; fi
    grn "Fertig: $DIST/$F"
done

# --- 2. Hochladen ----------------------------------------------------------
WEB_HOST=""; WEB_USER=""; WEB_DIR=""
[ -f "$CONF" ] && . "$CONF"
if [ -z "$WEB_HOST" ] || [ -z "$WEB_USER" ] || [ -z "$WEB_DIR" ]; then
    echo
    echo "Einmalige Einrichtung (steht im webgo-Kundenbereich unter FTP-/SSH-Zugänge):"
    read -r -p "  Server [s179.goserver.host]: " WEB_HOST
    WEB_HOST="${WEB_HOST:-s179.goserver.host}"
    read -r -p "  Benutzername: " WEB_USER
    echo "  Jetzt den Ordner, in dem deine HOMEPAGE liegt – nicht \"$SUB\", den hängt das Skript selbst an."
    read -r -p "  Ordner der Domain lunaxora.de [/home/www/lunaxora.de]: " WEB_DIR
    WEB_DIR="${WEB_DIR:-/home/www/lunaxora.de}"
    WEB_DIR="/${WEB_DIR#/}"; WEB_DIR="${WEB_DIR%/}"
    case "$(printf '%s' "$WEB_DIR" | tr '[:upper:]' '[:lower:]')" in
        *lunaxora*) ;;
        *) red "\"$WEB_DIR\" ist nicht der Ordner der Domain (im Pfad muss \"lunaxora\" vorkommen, z. B. /home/www/lunaxora.de)."
           red "Nichts gespeichert – einfach das Skript neu starten."
           exit 1 ;;
    esac
    printf 'WEB_HOST=%q\nWEB_USER=%q\nWEB_DIR=%q\n' "$WEB_HOST" "$WEB_USER" "$WEB_DIR" > "$CONF"
    chmod 600 "$CONF"
fi

case "$(printf '%s' "$WEB_DIR" | tr '[:upper:]' '[:lower:]')" in
    *lunaxora*) ;;
    *) red "Zielordner \"$WEB_DIR\" enthält nicht \"lunaxora\" – abgebrochen."
       red "Einstellungen ändern: rm ~/.nexora-upload.conf und das Skript neu starten."
       exit 1 ;;
esac

echo
echo "Ziel:  $WEB_USER@$WEB_HOST (SFTP)  →  $WEB_DIR/$SUB/  ($FILES)"
echo "       (die Homepage in $WEB_DIR bleibt unberührt)"
read -r -p "Hochladen? (j/n) " OK
[ "$OK" = "j" ] || [ "$OK" = "J" ] || { echo "Abgebrochen."; exit 0; }

BATCH="$(mktemp)"
trap 'rm -f "$BATCH"' EXIT
{
    # ohne "-": gibt es den Ordner der Domain nicht, bricht sftp hier ab
    echo "cd \"$WEB_DIR\""
    echo "-mkdir \"$SUB\""
    # ohne "-": klappt der Wechsel in den Unterordner nicht, wird nichts hochgeladen
    echo "cd \"$SUB\""
    echo "pwd"
    echo "lcd $DIST"
    for F in $FILES; do echo "put $F"; done
    echo "ls -l $FILES"
} > "$BATCH"

echo
echo "Gleich fragt sftp nach dem Passwort (beim Tippen ist nichts zu sehen)."
if sftp -o BatchMode=no -o StrictHostKeyChecking=accept-new \
        -o PreferredAuthentications=keyboard-interactive,password \
        -b "$BATCH" "$WEB_USER@$WEB_HOST"; then
    echo
    grn "Fertig. Test: $TEST_URL im Browser öffnen."
else
    echo
    red "Hochladen fehlgeschlagen (siehe Meldung oben)."
    red "Häufigster Grund: Der Ordner $WEB_DIR existiert nicht oder dieser Benutzer darf nicht hinein."
    exit 1
fi
