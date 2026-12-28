# Zeiterfassung

Installierbare Web-App (PWA) zur Zeiterfassung für eine Person, dazu ein Mitleser ohne Schreibrechte.
React, TypeScript, Vite und Tailwind; Supabase (Frankfurt) für Datenbank, Login und Push; Vercel als Host.

## Entwickeln und testen

```bash
npm install
npm test                 # Summen, Mitternacht, Sommerzeit, Excel, Datenbank, Rechte, Erinnerungen
npm run backend:local    # Testdatenbank im Prozess, kein Supabase nötig
npm run dev:local        # App dazu auf http://localhost:5173
```

Lokale Testkonten: `owner@example.test` und `viewer@example.test`, Passwort beliebig.

## So ist es gebaut

- **Rechte:** Clients dürfen Tabellen nur lesen. Jede Änderung läuft über eine Datenbankfunktion, die zuerst die Rolle prüft.
- **Konten:** Ein Trigger auf `auth.users` lässt nur Adressen aus `private.allowed_accounts` zu, höchstens eine je Rolle.
- **Summen:** Gerechnet wird mit den angezeigten Minuten. Dauer = Ende − Beginn − Pausen, in App und Excel gleich.
- **Markierung:** Geänderte Zeiten heißen „geändert“, manuell angelegte „nachgetragen“. Eine reine Notiz zählt nicht als Änderung, wird aber protokolliert.
- **Erinnerungen:** `pg_cron` ruft jede Minute die Edge Function `push` auf. `claim_due_reminders` entscheidet, was fällig ist, und verhindert doppeltes Senden.
- **Geheimnisse:** Der private VAPID-Schlüssel liegt nur in den Supabase-Secrets, das Cron-Geheimnis im Supabase Vault. `.env.production` enthält nur öffentliche Werte.

## Veröffentlichen

```bash
npx supabase db push
npx supabase functions deploy push --no-verify-jwt
npx vercel deploy --prod
```

`--no-verify-jwt` ist nötig, weil der Cron-Job kein Nutzerkonto hat. Die Funktion prüft den Aufrufer selbst.

## Konto anlegen

1. Adresse freigeben (SQL-Editor), Rolle `owner` oder `viewer`:
   `insert into private.allowed_accounts (email, name, role) values ('…', '…', 'owner');`
2. Supabase → Authentication → Users → Add user, „Auto Confirm User“ anhaken.
