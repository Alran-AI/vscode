/** The failure texts in German. `errors.ts` decides what happened; this only says it in German. */
import type { FailureView } from './errors';

type Text = (provider: string) => readonly [title: string, detail?: string];

export const GERMAN_FAILURES: Readonly<Record<FailureView['code'], Text>> = {
  anthropicBilling: () => [
    'Das Anthropic-Konto kann diese Anfrage nicht bezahlen',
    'Claude rechnet Anthropic direkt über das eigene Konto ab, nicht Ottili. Guthaben in der Anthropic Console prüfen oder zu Ottili Werk wechseln.',
  ],
  anthropicKeyRejected: () => [
    'Anthropic akzeptiert den API-Schlüssel nicht',
    'Claude läuft über den eigenen Anthropic-Schlüssel. Schlüssel in der Ottili AI Platform ersetzen oder zu Ottili Werk wechseln.',
  ],
  anthropicKeyMissing: () => [
    'Claude braucht einen Anthropic-Schlüssel',
    'Claude läuft über den eigenen Anthropic-Schlüssel, den Anthropic direkt abrechnet. Schlüssel in der Ottili AI Platform eintragen oder zu Ottili Werk wechseln.',
  ],
  purchasedCredit: () => [
    'Dieses Modell braucht gekauftes Guthaben',
    'Das Startguthaben gilt für Ottili Werk. Zu Werk wechseln oder Guthaben für Claude aufladen.',
  ],
  providerCredit: (provider) => [
    `${provider} meldet, dass das Konto kein Guthaben mehr hat`,
    'Guthaben für diesen Anbieter aufladen oder ein anderes Modell wählen.',
  ],
  ottiliCredit: () => ['Das Ottili-Guthaben ist aufgebraucht', 'Guthaben aufladen oder die Ausgaben dieses Monats ansehen.'],
  providerAuth: (provider) => [`${provider} hat den API-Schlüssel abgelehnt`, 'Schlüssel und Adresse des Anbieters prüfen, dann erneut senden.'],
  sessionEnded: () => ['Die Ottili-Anmeldung ist abgelaufen', 'Zum Fortfahren erneut anmelden. Die Nachricht bleibt erhalten.'],
  accessDenied: (provider) => [
    provider ? `${provider} verweigert den Zugriff auf dieses Modell` : 'Der Zugriff auf dieses Modell wurde verweigert',
    'Prüfen, ob Konto oder Schlüssel das gewählte Modell nutzen dürfen.',
  ],
  rateLimit: (provider) => [
    provider ? `${provider} begrenzt gerade die Anfragen` : 'Gerade zu viele Anfragen',
    'Kurz warten, dann erneut versuchen.',
  ],
  contextLimit: () => [
    'Das Gespräch passt nicht mehr in den Kontext des Modells',
    'Gespräch zusammenfassen oder eine neue Sitzung beginnen.',
  ],
  outputLimit: () => ['Die Antwort hat die Ausgabegrenze des Modells erreicht', 'Weniger Denkaufwand wählen oder um eine kürzere Antwort bitten.'],
  safety: () => ['Die Antwort wurde von der Inhaltsprüfung gestoppt', 'Die Nachricht umformulieren und erneut senden.'],
  network: (provider) => [
    provider ? `${provider} ist nicht erreichbar` : 'Das Ottili AI Gateway ist nicht erreichbar',
    'Netzwerkverbindung prüfen, dann erneut versuchen.',
  ],
  unavailable: (provider) => [
    provider ? `${provider} ist vorübergehend nicht verfügbar` : 'Das Modell ist vorübergehend nicht verfügbar',
    'Gleich noch einmal versuchen.',
  ],
  invalidRequest: (provider) => [
    provider ? `${provider} hat die Anfrage abgelehnt` : 'Das Modell hat die Anfrage abgelehnt',
    'Die Anfrage war ungültig. Versuchen Sie es mit einem anderen Modell oder kürzerem Text.',
  ],
  unknown: () => [
    'Die Antwort ist fehlgeschlagen',
    'Alran konnte die Antwort nicht verarbeiten. Versuchen Sie es erneut, oder zeigen Sie die Protokolle an.',
  ],
};

/** The title and explanation of a failure in German; the raw reason stays under the details. */
export function germanFailure(failure: FailureView): { readonly title: string; readonly detail?: string } {
  const [title, detail] = (GERMAN_FAILURES[failure.code] ?? GERMAN_FAILURES.unknown)(failure.provider ?? '');
  return { title, ...(detail ? { detail } : failure.detail ? { detail: failure.detail } : {}) };
}
