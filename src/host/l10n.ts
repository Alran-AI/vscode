/** German for what the host itself says: page buttons, empty pages, the status bar and notifications. */
import * as vscode from 'vscode';

const DE: Readonly<Record<string, string>> = {
  // Page buttons
  'New session': 'Neue Sitzung',
  'Resume a session': 'Sitzung fortsetzen',
  'Resume a session…': 'Sitzung fortsetzen…',
  Refresh: 'Neu laden',
  'Revert all changes': 'Alle Änderungen zurücksetzen',
  'Clear the list': 'Liste leeren',
  'Restore changes since a turn': 'Änderungen seit einem Schritt zurücknehmen',
  'Stop all sub-agents': 'Alle Unteragenten stoppen',
  'Stop this agent': 'Diesen Agenten stoppen',
  'Plugin Store': 'Plugin Store',
  'Skill Library': 'Skill-Bibliothek',
  'Add credit and manage billing': 'Guthaben aufladen und Abrechnung',
  'Add or replace your Anthropic key (Claude)': 'Anthropic-Schlüssel hinzufügen oder ersetzen (Claude)',
  'Sign in or change how you connect': 'Anmelden oder Zugang ändern',
  'Update the Alran CLI': 'Alran CLI aktualisieren',
  'Fork this session': 'Sitzung abzweigen',
  'Close this session tab': 'Sitzungs-Tab schließen',
  Install: 'Installieren',
  Disable: 'Deaktivieren',
  Enable: 'Aktivieren',
  Uninstall: 'Deinstallieren',
  Remove: 'Entfernen',
  Test: 'Testen',
  'Sign in': 'Anmelden',
  'Other ways to connect…': 'Andere Zugänge…',
  'Use my own provider': 'Eigenen Anbieter verwenden',
  // Empty pages
  'Your previous sessions in this workspace appear here.': 'Frühere Sitzungen dieses Arbeitsbereichs erscheinen hier.',
  'Sub-agents the current session starts appear here while they work.': 'Unteragenten dieser Sitzung erscheinen hier, während sie arbeiten.',
  'Open a chat to list its skills, MCP servers, plugins and model providers.': 'Einen Chat öffnen, um Skills, MCP-Server, Plugins und Modellanbieter zu sehen.',
  'Sign in with your Ottili account to use Ottili Werk and Claude models and to see your credit and usage here. No account? Use your own model provider with your own API key.':
    'Mit dem Ottili-Konto anmelden, um Ottili Werk und Claude zu nutzen und Guthaben und Verbrauch hier zu sehen. Ohne Konto lässt sich ein eigener Modellanbieter mit eigenem API-Schlüssel verwenden.',
  // Status bar
  'Alran is waiting for your answer': 'Alran wartet auf eine Antwort',
  Show: 'Anzeigen',
  'Alran is working': 'Alran arbeitet',
  'Not signed in': 'Nicht angemeldet',
  'CLI not found': 'CLI nicht gefunden',
  'The agent stopped': 'Der Agent wurde beendet',
  'Show logs': 'Protokolle anzeigen',
  'Signed in as {name}': 'Angemeldet als {name}',
  'Credit: {credit} available': 'Guthaben: {credit} verfügbar',
  'Add credit': 'Guthaben aufladen',
  'Ottili account: not signed in': 'Ottili-Konto: nicht angemeldet',
  'Open chat': 'Chat öffnen',
  Account: 'Konto',
  Logs: 'Protokolle',
  'Alran: Sign in': 'Alran: Anmelden',
  'Alran: waiting for you': 'Alran wartet',
  'Full Access: Alran runs commands and writes files without asking. Click to change.':
    'Vollzugriff: Alran führt Befehle aus und schreibt Dateien ohne Rückfrage. Zum Ändern klicken.',
  'Click to change.': 'Zum Ändern klicken.',
  // Notifications
  'Alran needs permission: {title}': 'Alran braucht eine Freigabe: {title}',
  'Alran asks: {title}': 'Alran fragt: {title}',
  Answer: 'Antworten',
  'Alran failed: {title}': 'Alran ist gescheitert: {title}',
  'Alran finished: {title}': 'Alran ist fertig: {title}',
};

function german(): boolean {
  try {
    return /^de\b/iu.test(vscode.env.language);
  } catch {
    return false;
  }
}

/** `text` in the editor's language, with `{name}` values filled in. */
export function l(text: string, values: Readonly<Record<string, string>> = {}): string {
  const said = german() ? (DE[text] ?? text) : text;
  return said.replace(/\{(\w+)\}/gu, (match, name: string) => values[name] ?? match);
}
