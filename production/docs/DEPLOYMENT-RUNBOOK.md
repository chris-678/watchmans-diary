# The Watchman's Diary — Deployment Runbook (Namecheap VPS, WHM/cPanel)

**Target:** Chris's existing Namecheap VPS (`server1`, WHM/cPanel, skillzversity.com).
**Address:** `https://diary.skillzversity.com` — the interim production home.
Chris does not currently control `cwccrm.ca` DNS, so the Diary launches on the
Skillzversity subdomain and moves to `diary.cwccrm.ca` later by config + DNS
change only (see §11 — no rebuild). The domain lives in one config value,
`APP_DOMAIN`.
**Cost:** $0 additional — existing VPS, free AutoSSL certificate, server's own mail.
**Status:** NOT YET DEPLOYED. Deploy only after Chris confirms the first-account and
assembly inputs in the go-live checklist.

## Route chosen (and why)

**systemd service + Apache reverse proxy**, not cPanel Application Manager:

- The app requires **Node 22+** (built-in `node:sqlite`). cPanel's Application
  Manager Node selector on many WHM builds tops out below 22; a standalone Node 22
  under systemd removes that dependency entirely and survives cPanel updates.
- systemd gives clean restart-on-crash, journal logs, and environment-file secrets.
- Apache (already fronting every cPanel vhost) reverse-proxies the subdomain to the
  app on `127.0.0.1:8788` and terminates TLS with the AutoSSL certificate.
- If a future WHM build offers Node 22+ in Application Manager, the same code can
  move there unchanged (it reads `PORT` from the environment); systemd remains the
  simpler, proven route today.

## 0. Preconditions

- [ ] Chris has confirmed: subdomain name, first assembly (name + timezone), first
      administrator + pastor accounts (names/emails), safeguarding contact,
      retention period (see go-live checklist).
- [ ] Fresh server backup/snapshot taken (WHM backup or VPS snapshot).
- [ ] Package uploaded to `/home/skillzversity/watchmans-diary/` (see step 2).

## 1. Create the subdomain + SSL (cPanel)

1. cPanel → **Domains** → **Create A New Domain**: `diary.skillzversity.com`,
   document root `/home/skillzversity/diary.skillzversity.com` (the docroot will
   only hold the proxy `.htaccess` fallback if used; the app itself lives outside
   the web root in step 2).
2. DNS: the subdomain A record is created automatically when the domain is added
   in cPanel (zone is on the same server). Verify: `dig +short diary.skillzversity.com`
   returns the VPS IP.
3. WHM → **SSL/TLS → Manage AutoSSL**: ensure AutoSSL is enabled for the account;
   run it for the new subdomain. Verify the certificate covers
   `diary.skillzversity.com` (cPanel → SSL/TLS Status). Do not proceed to real
   accounts until HTTPS works — session cookies are Secure-only in production.

## 2. Install the application (SSH/WHM Terminal)

```bash
# Node 22 (official tarball, no package manager conflicts)
cd /usr/local/src
curl -fsSLO https://nodejs.org/dist/v22.14.0/node-v22.14.0-linux-x64.tar.xz
tar -xf node-v22.14.0-linux-x64.tar.xz
ln -sfn /usr/local/src/node-v22.14.0-linux-x64 /usr/local/node22
/usr/local/node22/bin/node --version   # expect v22.x

# App directory (outside the web root)
mkdir -p /home/skillzversity/watchmans-diary/{data,backups}
# upload the production package here (src/, public/, scripts/, package.json)
chown -R skillzversity:skillzversity /home/skillzversity/watchmans-diary
chmod 750 /home/skillzversity/watchmans-diary/data
```

Configuration — create `/home/skillzversity/watchmans-diary/.env` (mode 600):

```ini
NODE_ENV=production
APP_DOMAIN=diary.skillzversity.com
HOST=127.0.0.1
PORT=8788
DB_PATH=/home/skillzversity/watchmans-diary/data/watchmans-diary.db
COOKIE_SECURE=1
TRUST_PROXY=1
MAIL_TRANSPORT=log
MAIL_FROM=diary@skillzversity.com
```

`MAIL_TRANSPORT=log` stays until Chris approves the sender identity (step 6).

## 3. systemd service

Create `/etc/systemd/system/watchmans-diary.service`:

```ini
[Unit]
Description=The Watchman's Diary (WCCRM church management)
After=network.target

[Service]
Type=simple
User=skillzversity
WorkingDirectory=/home/skillzversity/watchmans-diary
EnvironmentFile=/home/skillzversity/watchmans-diary/.env
ExecStart=/usr/local/node22/bin/node src/server.js
Restart=on-failure
RestartSec=3
NoNewPrivileges=true
PrivateTmp=true
ProtectSystem=full
ReadWritePaths=/home/skillzversity/watchmans-diary

[Install]
WantedBy=multi-user.target
```

```bash
systemctl daemon-reload
systemctl enable --now watchmans-diary
curl -s http://127.0.0.1:8788/api/setup/status   # expect {"ok":true,"needs_setup":true}
journalctl -u watchmans-diary -n 20 --no-pager
```

## 4. Apache reverse proxy (WHM)

WHM → **Apache Configuration → Include Editor** → Pre VirtualHost Include is NOT
used; add a per-vhost include so cPanel rebuilds keep it:

```bash
mkdir -p /etc/apache2/conf.d/userdata/ssl/2_4/skillzversity/diary.skillzversity.com
cat > /etc/apache2/conf.d/userdata/ssl/2_4/skillzversity/diary.skillzversity.com/proxy.conf <<'EOF'
ProxyPreserveHost On
ProxyRequests Off
ProxyPass / http://127.0.0.1:8788/
ProxyPassReverse / http://127.0.0.1:8788/
RequestHeader set X-Forwarded-Proto "https"
EOF
# also the plain-HTTP vhost: redirect to HTTPS
mkdir -p /etc/apache2/conf.d/userdata/std/2_4/skillzversity/diary.skillzversity.com
cat > /etc/apache2/conf.d/userdata/std/2_4/skillzversity/diary.skillzversity.com/redirect.conf <<'EOF'
Redirect permanent / https://diary.skillzversity.com/
EOF
/scripts/ensure_vhost_includes --all-users
/scripts/rebuildhttpdconf && systemctl restart httpd
```

Verify: `curl -sI https://diary.skillzversity.com/` → 200, and the login/setup
screen loads in a browser with a valid certificate.

> Fallback if userdata includes are unavailable on this WHM build: put the same
> `ProxyPass` lines in `/home/skillzversity/diary.skillzversity.com/.htaccess`
> (requires mod_proxy enabled for the account). Prefer the include route — it
> survives docroot changes.

## 5. First-run bootstrap (Chris's inputs)

Open `https://diary.skillzversity.com` → the setup screen appears (no accounts
exist yet). It pre-fills Toronto (190 Milvan Drive, Unit 3, Toronto, ON
M9L 1Z9, America/Toronto) and offers Regina/Calgary/Winnipeg as inactive
assembly templates (created switched off; an administrator activates each
when that assembly onboards). Enter, from Chris's confirmed inputs:

- Assembly name/address/timezone (pre-filled; correct if needed)
- Administrator name, email, password (Chris sets/approves the password)
- Pastor name, email, password (recommended at bootstrap)

Then: pastor/admin sign in, create teams, invite workers (workers use
"Request an account"; pastor/admin approves and assigns roles). **No demo data
exists in production** — the database starts empty apart from the assembly and
the bootstrap accounts.

## 6. Mail sender (password resets)

Default is `MAIL_TRANSPORT=log`: reset codes land in `journalctl -u watchmans-diary`
and no email leaves the server. When Chris approves the sender identity:

1. cPanel → **Email Accounts** → create `diary@skillzversity.com` (or the approved
   sender). Confirm SPF/DKIM for the domain already cover the server (they do for
   existing Skillzversity mail).
2. Set `MAIL_TRANSPORT=sendmail` and `MAIL_FROM=diary@skillzversity.com` in `.env`
   (sendmail uses the server's own Exim — same path as Skillzversity's official
   mail, so the signature/website links pattern is unaffected; reset emails are
   plain transactional text).
3. `systemctl restart watchmans-diary`, then run a real reset test to an address
   Chris controls and confirm delivery + code entry works.

SMTP (`MAIL_TRANSPORT=smtp` + `SMTP_*`) is available if a different sender host is
ever preferred.

## 7. Backups (alongside the existing routine)

The app database is one SQLite file; back it up with the included script and let
the existing WHM backup carry the snapshots off-server:

```bash
chmod +x /home/skillzversity/watchmans-diary/scripts/*.sh
# cPanel → Cron Jobs (or crontab -e as skillzversity): nightly 02:15
15 2 * * * /home/skillzversity/watchmans-diary/scripts/backup.sh >> /home/skillzversity/watchmans-diary/backups/backup.log 2>&1
```

Snapshots land in `.../watchmans-diary/backups/` (30-day retention) and are picked
up by the account's existing WHM backup. Verify one restore into a scratch path
before go-live (step 9).

## 8. Post-launch verification (walk it as users will)

1. Phone: open the site, sign in as pastor → queues show zeroes (empty states).
2. Register a fictional newcomer as a missionary test account → pastor sees
   Awaiting assignment = 1 → assign → feedback → pastor comment → reassign →
   second worker sees history. (Use clearly fictional names; delete via
   close-with-reason "deployment test" afterwards, or restore the pre-launch
   backup to wipe test records.)
3. Confirm HTTPS padlock, sign-out, password reset (log mode: read code from
   journal), CSV export downloads.
4. Confirm `journalctl` shows no errors; confirm nightly backup cron exists.

## 9. Rollback

- **App rollback:** `systemctl stop watchmans-diary`, restore the previous package
  directory (keep `watchmans-diary.prev/` at each update), start again. Database
  schema migrations are forward-only; the pre-update backup is the data rollback.
- **Data rollback:** `./scripts/restore.sh backups/watchmans-diary-<stamp>.db.gz`
  (stops service, preserves current DB as `.pre-restore-*`, restores, restarts,
  health-checks).
- **Full removal:** remove the proxy includes + rebuild httpd, disable the
  service, delete the subdomain in cPanel. Skillzversity's site and mail are
  untouched by every step above (separate vhost, separate port, separate files).

## 10. Updates after launch

1. Take a backup (`scripts/backup.sh`).
2. Copy the new package over `src/` + `public/` (keep `.env`, `data/`, `backups/`).
3. `systemctl restart watchmans-diary` (migrations apply automatically on boot).
4. Re-run the phone walk (step 8, items 1–3) and check the journal.

## Production vs demo

- **Production:** this deployment — real accounts, real assemblies, empty start.
- **Demo/preview:** the Assistant Space `the-watchman-s-diary` stays as the
  fictional-data preview for training and walkthroughs. Never enter real church
  members' information into the demo Space.

## 11. Domain migration: diary.skillzversity.com → diary.cwccrm.ca

Chris does not yet control `cwccrm.ca` DNS, so the Diary launches on
`diary.skillzversity.com`. When DNS access arrives, the move is config + DNS
only — no rebuild, no data migration (same server, same database).

1. **DNS records to request/create** at the `cwccrm.ca` registrar/DNS host:
   - `A  diary.cwccrm.ca  → <VPS IP>` (TTL 300 during the move)
   - For the website cutover at the same time: `A  cwccrm.ca → <VPS IP>` and
     `A  www.cwccrm.ca → <VPS IP>` (or CNAME www → cwccrm.ca). Leave MX/SPF/DKIM
     records untouched unless mail is also moving — ask before changing them.
2. **cPanel:** add `diary.cwccrm.ca` as a domain on the account; run AutoSSL so
   the certificate covers it before switching traffic.
3. **Apache:** copy the proxy include from §4 to the new vhost's userdata paths
   (`.../diary.cwccrm.ca/proxy.conf`, same contents), rebuild httpd.
4. **App config:** set `APP_DOMAIN=diary.cwccrm.ca` in `.env`;
   `systemctl restart watchmans-diary`. Nothing else changes — `HOST`/`PORT`/
   `DB_PATH` stay; sessions are server-side rows keyed by token hash, so
   existing sign-ins keep working once the browser reaches the new host.
5. **Cookies:** session cookies are host-scoped (no `Domain` attribute), so
   workers simply sign in once on the new address; no cookie migration needed.
   CSRF cookie likewise re-issues automatically.
6. **Redirect the old subdomain:** in the `diary.skillzversity.com` vhost
   include, replace the proxy with
   `Redirect permanent / https://diary.cwccrm.ca/` for at least 90 days so
   bookmarks and printed links keep working.
7. **Website cutover (same window):** deploy the website package
   (`files/website/`) for `cwccrm.ca` per its README (systemd service
   `wccrm-website` on port 8790 + proxy include, or docroot copy), update
   `SITE_URL=https://www.cwccrm.ca`, update the Diary link in
   `content.json` (`diary_url`) to `https://diary.cwccrm.ca`, redirect
   `wccrm.skillzversity.com` → `https://www.cwccrm.ca/`.
8. **Verify:** HTTPS padlock on both new hosts, pastor + missionary phone
   walk, password-reset test, contact-form test, sitemap URLs, old-subdomain
   redirects. Keep the old WordPress host running untouched until the new
   site has been verified for several days; only then decommission it.
9. **Rollback:** point the DNS A records back (TTL 300 makes this fast) and
   restore the previous proxy include; the database is untouched throughout.
