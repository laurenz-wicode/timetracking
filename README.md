# TimeTrack

Installierbare Web-App (PWA) zur Zeiterfassung. Jeder registriert sich selbst, erfasst seine eigenen Zeiten und kann andere per E-Mail-Adresse zum Mitlesen einladen.
React, TypeScript, Vite und Tailwind; Supabase (Frankfurt) für Datenbank, Login und Push; Vercel als Host.

## Entwickeln und testen

```bash
npm install
npm test                 # Summen, Mitternacht, Sommerzeit, Excel, Datenbank, Rechte, Erinnerungen
npm run backend:local    # Testdatenbank im Prozess, kein Supabase nötig
npm run dev:local        # App dazu auf http://localhost:5173
```

Lokale Testkonten: `owner@example.test`, `viewer@example.test` (liest bei owner mit) und `fremd@example.test`, Passwort beliebig. Registrieren legt lokal ein sofort bestätigtes Konto an.

## So ist es gebaut

- **Rechte:** Clients dürfen Tabellen nur lesen. Jede Änderung läuft über eine Datenbankfunktion und schreibt nur ins eigene Konto.
- **Konten:** Registrierung mit E-Mail-Bestätigung. Ein Trigger auf `auth.users` legt Profil und Erinnerungen an.
- **Mitlesen:** `public.viewers` hält Einladungen je E-Mail-Adresse. Erst wenn das Konto mit dieser Adresse annimmt, sieht es Einträge und Export. Änderungsverlauf, Erinnerungen und Geräte bleiben privat.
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

## Supabase-Einstellungen für die Registrierung

Im Dashboard unter Authentication:

1. **Sign In / Providers → Email:** „Allow new users to sign up“ an, „Confirm email“ an.
2. **URL Configuration:** Site URL auf die Vercel-Adresse der App setzen und sie unter Redirect URLs eintragen.
3. **Emails → SMTP Settings:** Für echte Nutzer einen eigenen Mail-Dienst eintragen (bei uns IONOS: `smtp.ionos.de`, Port 465, Benutzer = volle Postfach-Adresse, Absender = dieselbe Adresse). Der eingebaute Versand schickt nur an Mitglieder des Supabase-Teams und nur wenige Mails pro Stunde.
4. **Emails → Templates → Confirm signup:** Betreff „Bitte bestätige deine E-Mail-Adresse“, als Inhalt den kompletten Text aus `supabase/templates/confirmation.html`. Das App-Zeichen in der Mail wird von `{{ .SiteURL }}/icon-192.png` geladen, deshalb muss die Site URL aus Schritt 2 stimmen.
