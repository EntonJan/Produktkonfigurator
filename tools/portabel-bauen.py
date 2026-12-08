"""Tragbares Paket des Produktkonfigurators für Kollegen ohne Docker: PHP + WordPress (SQLite) + Plugin in einem Ordner.

Der Kollege entpackt die ZIP und startet Start.bat – beim ersten Start wird WordPress automatisch eingerichtet,
danach öffnet sich der Browser auf der Admin-Seite „Konfigurator Test“ (automatische Anmeldung, nur 127.0.0.1).
Mails (z. B. Anfragen aus dem Anfragekorb) werden nicht verschickt, sondern als .eml in den Ordner „Anfragen“
gelegt (Outlook öffnet sie als Entwurf zum Senden).

Aufruf (im Repo-Hauptordner):
    python tools/portabel-bauen.py <php-8.x-nts-Win32-…-x64.zip> <wordpress-…-de_DE.zip> <sqlite-database-integration.zip>
Ausgabe: dist/EPS-Produktkonfigurator-portabel.zip
Für Updates reicht beim Kollegen der Plugin-Ordner wordpress/wp-content/plugins/eps-produktkonfigurator.
"""
from __future__ import annotations

import secrets
import shutil
import sys
import zipfile
from pathlib import Path

REPO = Path(__file__).resolve().parents[1]
NAME = "EPS-Produktkonfigurator-portabel"
PORT = 8090
EMPFAENGER = "jandean.enkelmann@eps-germany.de"

START_BAT = rf"""@echo off
chcp 65001 >nul
title EPS-Produktkonfigurator
cd /d "%~dp0"
set PORT={PORT}

php\php.exe -c php\php.ini -v >nul 2>&1
if errorlevel 1 (
  echo PHP startet nicht. Meist fehlt die "Visual C++ Runtime" von Microsoft.
  echo Bitte installieren ^(Link oeffnet sich^), danach Start.bat erneut starten.
  start "" "https://aka.ms/vs/17/release/vc_redist.x64.exe"
  pause
  exit /b 1
)

if not exist "wordpress\wp-content\database\.ht.sqlite" (
  echo Erster Start: WordPress wird eingerichtet ...
  php\php.exe -c php\php.ini einrichten.php
  if errorlevel 1 ( pause & exit /b 1 )
)

echo.
echo  EPS-Produktkonfigurator laeuft:  http://127.0.0.1:%PORT%
echo  Dieses Fenster offen lassen. Zum Beenden das Fenster schliessen.
echo.
start "" "http://127.0.0.1:%PORT%/wp-admin/admin.php?page=eps-konfigurator-test"
php\php.exe -c php\php.ini -S 127.0.0.1:%PORT% -t wordpress
"""

PHP_INI = """; PHP-Einstellungen für den tragbaren EPS-Produktkonfigurator
extension_dir = "php\\ext"
extension = pdo_sqlite
extension = sqlite3
extension = mbstring
extension = openssl
extension = fileinfo
extension = curl
extension = gd
extension = intl
extension = zip
extension = exif
memory_limit = 512M
max_execution_time = 120
upload_max_filesize = 32M
post_max_size = 32M
date.timezone = Europe/Berlin
display_errors = Off
log_errors = On
error_log = php-fehler.log
"""

EINRICHTEN = """<?php
// Einmalige Einrichtung beim ersten Start (von Start.bat aufgerufen).
define( 'WP_INSTALLING', true );
$_SERVER['HTTP_HOST'] = '127.0.0.1:%(port)d';
$_SERVER['REQUEST_URI'] = '/';
require __DIR__ . '/wordpress/wp-load.php';
require_once ABSPATH . 'wp-admin/includes/upgrade.php';
require_once ABSPATH . 'wp-admin/includes/plugin.php';

add_filter( 'pre_wp_mail', '__return_true', 1 ); // keine „Neue WordPress-Website“-Mail
if ( ! is_blog_installed() ) {
	$r = wp_install( 'EPS-Produktkonfigurator', 'eps', 'eps@localhost.invalid', false, '', wp_generate_password( 32 ), 'de_DE' );
	if ( is_wp_error( $r ) ) { fwrite( STDERR, "Einrichtung fehlgeschlagen.\\n" ); exit( 1 ); }
}
update_option( 'WPLANG', 'de_DE' );
update_option( 'timezone_string', 'Europe/Berlin' );
update_option( 'eps_anfrage_empfaenger', '%(empfaenger)s' );
foreach ( array( 'sqlite-database-integration/load.php', 'eps-produktkonfigurator/eps-produktkonfigurator.php' ) as $p ) {
	$e = activate_plugin( $p );
	if ( is_wp_error( $e ) ) { fwrite( STDERR, "Plugin $p: " . $e->get_error_message() . "\\n" ); exit( 1 ); }
}
if ( ! get_page_by_path( 'konfigurator' ) ) {
	$id = wp_insert_post( array( 'post_title' => 'Konfigurator', 'post_name' => 'konfigurator', 'post_type' => 'page',
		'post_status' => 'publish', 'post_content' => '<!-- wp:shortcode -->[eps_konfigurator]<!-- /wp:shortcode -->' ) );
	update_option( 'show_on_front', 'page' );
	update_option( 'page_on_front', $id );
}
echo "Fertig eingerichtet.\\n";
"""

MU_PLUGIN = """<?php
/**
 * Plugin Name: EPS tragbar (lokal)
 * Description: Nur für das tragbare Paket: automatische Anmeldung auf 127.0.0.1 und Mails als .eml-Datei statt Versand.
 */

function eps_portabel_lokal() {
	return in_array( $_SERVER['REMOTE_ADDR'] ?? '', array( '127.0.0.1', '::1' ), true );
}

// WooCommerce wird vom Konfigurator noch nicht genutzt; die Prüfung des Plugins hier als erfüllt melden.
add_filter( 'active_plugins', function ( $plugins ) {
	$plugins   = (array) $plugins;
	$plugins[] = 'woocommerce/woocommerce.php';
	return array_values( array_unique( $plugins ) );
} );

// Automatisch als Administrator anmelden (Server lauscht nur auf 127.0.0.1).
add_action( 'init', function () {
	if ( is_user_logged_in() || ! eps_portabel_lokal() || ( defined( 'WP_CLI' ) && WP_CLI ) || php_sapi_name() === 'cli' ) {
		return;
	}
	$admin = get_users( array( 'role' => 'administrator', 'number' => 1, 'fields' => 'ID' ) );
	if ( $admin ) {
		wp_set_current_user( (int) $admin[0] );
		wp_set_auth_cookie( (int) $admin[0], true );
	}
}, 0 );
add_action( 'login_init', function () {
	if ( eps_portabel_lokal() && ( $_GET['action'] ?? '' ) !== 'logout' ) {
		wp_safe_redirect( admin_url( 'admin.php?page=eps-konfigurator-test' ) );
		exit;
	}
} );

// Mails nicht versenden, sondern als .eml (Entwurf, X-Unsent) im Ordner „Anfragen“ ablegen.
add_filter( 'pre_wp_mail', function ( $null, $atts ) {
	if ( null !== $null ) {
		return $null;
	}
	$ordner = dirname( ABSPATH ) . '/Anfragen';
	if ( ! is_dir( $ordner ) ) {
		mkdir( $ordner, 0777, true );
	}
	$an      = is_array( $atts['to'] ) ? implode( ', ', $atts['to'] ) : $atts['to'];
	$grenze  = 'eps-' . md5( uniqid( '', true ) );
	$kopf    = array( 'X-Unsent: 1', 'To: ' . $an, 'Subject: =?UTF-8?B?' . base64_encode( $atts['subject'] ) . '?=',
		'MIME-Version: 1.0', 'Content-Type: multipart/mixed; boundary="' . $grenze . '"' );
	foreach ( (array) ( is_array( $atts['headers'] ) ? $atts['headers'] : explode( "\\n", (string) $atts['headers'] ) ) as $h ) {
		if ( preg_match( '/^(Reply-To|Cc|Bcc):/i', trim( $h ) ) ) {
			$kopf[] = trim( $h );
		}
	}
	$teile = "--$grenze\\r\\nContent-Type: text/plain; charset=UTF-8\\r\\nContent-Transfer-Encoding: base64\\r\\n\\r\\n"
		. chunk_split( base64_encode( $atts['message'] ) );
	foreach ( (array) $atts['attachments'] as $name => $pfad ) {
		if ( is_readable( $pfad ) ) {
			$dateiname = is_string( $name ) ? $name : basename( $pfad );
			$teile .= "--$grenze\\r\\nContent-Type: application/octet-stream; name=\\"$dateiname\\"\\r\\n"
				. "Content-Disposition: attachment; filename=\\"$dateiname\\"\\r\\nContent-Transfer-Encoding: base64\\r\\n\\r\\n"
				. chunk_split( base64_encode( file_get_contents( $pfad ) ) );
		}
	}
	$teile .= "--$grenze--\\r\\n";
	$datei = $ordner . '/' . date( 'Y-m-d_H-i-s' ) . '_' . sanitize_file_name( $atts['subject'] ) . '.eml';
	return false !== file_put_contents( $datei, implode( "\\r\\n", $kopf ) . "\\r\\n\\r\\n" . $teile );
}, 10, 2 );

// Hinweis im Backend.
add_action( 'admin_notices', function () {
	echo '<div class="notice notice-info"><p><strong>Tragbare Version:</strong> Mails werden nicht verschickt, sondern als Datei im Ordner <code>Anfragen</code> abgelegt (Doppelklick öffnet sie in Outlook zum Senden).</p></div>';
} );
"""

LIESMICH = f"""EPS-Produktkonfigurator – tragbare Version (nur für den internen Gebrauch)
=========================================================================

Starten:   Start.bat doppelklicken. Der Browser öffnet sich auf „Konfigurator Test“.
           Das schwarze Fenster offen lassen, solange du das Programm benutzt.
Beenden:   Das schwarze Fenster schließen.
Adresse:   http://127.0.0.1:{PORT}  (Kunden-Ansicht: Startseite, Admin: /wp-admin)

Nichts wird installiert, keine Admin-Rechte nötig. Das Programm ist nur auf diesem Rechner erreichbar.
Anfragen werden NICHT per Mail verschickt, sondern als .eml-Datei im Ordner „Anfragen“ gespeichert –
Doppelklick öffnet sie in Outlook als Entwurf, dann auf „Senden“ klicken.

Fehlermeldung „Visual C++ Runtime“: den angezeigten Microsoft-Download installieren, Start.bat neu starten.

Neue Gerätedaten: den Ordner wordpress\\wp-content\\plugins\\eps-produktkonfigurator durch die neue Version ersetzen.
"""


def main(php_zip: str, wp_zip: str, sqlite_zip: str) -> None:
    dist = REPO / "dist"
    ziel = dist / NAME
    if ziel.exists():
        shutil.rmtree(ziel)
    ziel.mkdir(parents=True)

    with zipfile.ZipFile(php_zip) as z:
        z.extractall(ziel / "php")
    with zipfile.ZipFile(wp_zip) as z:
        z.extractall(ziel)                      # enthält den Ordner „wordpress/“
    wp = ziel / "wordpress"
    with zipfile.ZipFile(sqlite_zip) as z:
        z.extractall(wp / "wp-content" / "plugins")
    sqlite = wp / "wp-content" / "plugins" / "sqlite-database-integration"
    (wp / "wp-content" / "db.php").write_text(
        (sqlite / "db.copy").read_text("utf-8").replace("{SQLITE_PLUGIN}", "sqlite-database-integration/load.php"), "utf-8")
    shutil.copytree(REPO / "eps-produktkonfigurator", wp / "wp-content" / "plugins" / "eps-produktkonfigurator",
                    ignore=shutil.ignore_patterns(".git*", "__pycache__"))
    # Das Plugin nutzt WooCommerce (noch) nicht – im Paket ohne WooCommerce: Abhängigkeit im Kopf entfernen,
    # die Laufzeitprüfung erfüllt das mu-Plugin (Filter active_plugins).
    haupt = wp / "wp-content" / "plugins" / "eps-produktkonfigurator" / "eps-produktkonfigurator.php"
    text = haupt.read_text("utf-8")
    assert " * Requires Plugins:   woocommerce\n" in text
    haupt.write_text(text.replace(" * Requires Plugins:   woocommerce\n", ""), "utf-8")
    (wp / "wp-content" / "mu-plugins").mkdir(exist_ok=True)
    (wp / "wp-content" / "mu-plugins" / "eps-portabel.php").write_text(MU_PLUGIN, "utf-8")
    (wp / "wp-content" / "database").mkdir(exist_ok=True)

    salze = "\n".join(f"define( '{k}', '{secrets.token_urlsafe(48)}' );" for k in (
        "AUTH_KEY", "SECURE_AUTH_KEY", "LOGGED_IN_KEY", "NONCE_KEY", "AUTH_SALT", "SECURE_AUTH_SALT", "LOGGED_IN_SALT", "NONCE_SALT"))
    (wp / "wp-config.php").write_text(f"""<?php
// Tragbarer EPS-Produktkonfigurator: SQLite statt MySQL, nur lokal auf 127.0.0.1:{PORT}.
define( 'DB_NAME', 'wordpress' );
define( 'DB_USER', '' );
define( 'DB_PASSWORD', '' );
define( 'DB_HOST', 'localhost' );
define( 'DB_CHARSET', 'utf8mb4' );
define( 'DB_COLLATE', '' );
define( 'DB_DIR', __DIR__ . '/wp-content/database/' );
define( 'DB_FILE', '.ht.sqlite' );
define( 'WP_HOME', 'http://127.0.0.1:{PORT}' );
define( 'WP_SITEURL', 'http://127.0.0.1:{PORT}' );
define( 'WP_HTTP_BLOCK_EXTERNAL', true );
define( 'AUTOMATIC_UPDATER_DISABLED', true );
define( 'DISALLOW_FILE_EDIT', true );
define( 'WP_DEBUG', false );
{salze}
$table_prefix = 'wp_';
if ( ! defined( 'ABSPATH' ) ) {{
	define( 'ABSPATH', __DIR__ . '/' );
}}
require_once ABSPATH . 'wp-settings.php';
""", "utf-8")
    (ziel / "php" / "php.ini").write_text(PHP_INI, "utf-8")
    (ziel / "einrichten.php").write_text(EINRICHTEN % {"port": PORT, "empfaenger": EMPFAENGER}, "utf-8")
    (ziel / "Start.bat").write_bytes(START_BAT.replace("\n", "\r\n").encode("utf-8"))
    (ziel / "LIESMICH.txt").write_bytes(LIESMICH.replace("\n", "\r\n").encode("utf-8-sig"))
    (ziel / "Anfragen").mkdir()

    zip_pfad = dist / f"{NAME}.zip"
    with zipfile.ZipFile(zip_pfad, "w", zipfile.ZIP_DEFLATED, compresslevel=9) as z:
        for f in sorted(ziel.rglob("*")):
            z.write(f, Path(NAME) / f.relative_to(ziel))
    print(f"{zip_pfad}  ({zip_pfad.stat().st_size / 1048576:.1f} MB)")


if __name__ == "__main__":
    if len(sys.argv) != 4:
        sys.exit(__doc__)
    main(*sys.argv[1:])
