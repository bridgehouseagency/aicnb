# Putting the AIAC-NB platform online — DigitalOcean (Toronto)

This guide takes the platform from this repository to a secure address such as **https://admin.aiacnb.ca**. It runs on a DigitalOcean server in **Toronto**, so your records stay in Canada.

- **Time needed:** about 1 hour, done once.
- **Skills needed:** careful copy and paste. Everything happens in your web browser, so there's nothing to install on your computer.
- **Cost:** new DigitalOcean accounts get a **free trial credit ($200 USD for 60 days** at the time of writing — check the [current offer](https://try.digitalocean.com/freetrialoffer)). After that, the server costs roughly **$6 USD/month**, plus about 20% for weekly backups. Check prices on the signup page; they change.

> 📅 **As soon as you sign up, put a reminder in your calendar for day 50 of the trial.** You'll decide then whether to keep paying DigitalOcean or move (see "Moving to another host" at the end).

---

## Checklist

- [ ] 1. Create the DigitalOcean account
- [ ] 2. Create the server (a "Droplet")
- [ ] 3. Add the web address (DNS record). **Optional for now:** skip it and use a free temporary address
- [ ] 4. Open the server console
- [ ] 5. Download the platform onto the server
- [ ] 6. Install and start
- [ ] 7. First sign-in and set-up
- [ ] 8. Turn on monitoring (optional, 5 minutes)

---

## 1. Create the DigitalOcean account

1. Go to the [DigitalOcean free trial page](https://try.digitalocean.com/freetrialoffer) and sign up. Use an **organization email** that will still work if staff change, for example `admin@aiacnb.ca`. Don't use someone's personal address.
2. Add a payment method when asked. The trial credit is used first.
3. Turn on **two-factor authentication**: avatar (top right) → **My Account** → **Security**.

## 2. Create the server

Click **Create → Droplets**, then choose:

| Setting | Choose |
|---|---|
| **Region** | **Toronto** (TOR1) |
| **Image** | **Ubuntu 24.04 (LTS) x64** |
| **Droplet type** | **Basic** |
| **CPU options** | **Regular** → the **1 GB / 1 CPU** plan (about $6/month) |
| **Backups** | **Enable automated backups** → **Weekly** is fine to start |
| **Authentication** | **Password**. Choose a long password and save it in a password manager. You will rarely need it, because the browser console logs you in. |
| **Hostname** | `aiacnb-admin` |

Click **Create Droplet**. After about a minute it shows an **IP address** such as `159.203.12.34`. **Write it down.**

## 3. Add the web address (DNS record)

> **Want to show the platform before this is done?** Skip this step. In step 6, press Enter to accept the temporary address the install suggests, such as `159-203-12-34.sslip.io` (your IP with dashes). It works from any laptop or phone, with HTTPS, right away. Add the record below whenever you're ready, then switch with one command (see "Switching to admin.aiacnb.ca" below). Records are kept.

Whoever manages the **aiacnb.ca** domain needs to add **one record**. That's usually the company that hosts the current website, or wherever the domain was bought.

| Type | Name / Host | Value / Points to | TTL |
|---|---|---|---|
| **A** | `admin` | *the Droplet's IP address* | default (or 3600) |

This creates **admin.aiacnb.ca** without touching the public website. It usually starts working within minutes, but it can take up to a few hours. You can carry on with the next steps while you wait.

> To use a different address, replace `admin.aiacnb.ca` with it in step 6.

## 4. Open the server console

In DigitalOcean, click your Droplet → **Access** (left menu) → **Launch Droplet Console**.

A black terminal window opens in your browser, already logged in as `root`. Do all the following steps there.

- **To paste:** right-click → Paste, or Ctrl+Shift+V (⌘V on Mac).
- **To run a command:** paste it and press Enter.

## 5. Download the platform onto the server

The code is in a **private** GitHub repository, so the server needs a read-only "deploy key" to download it.

**5a.** Paste this to create the key. It prints one long line starting with `ssh-ed25519`:

```bash
ssh-keygen -t ed25519 -f ~/.ssh/aiacnb_deploy -N "" -q && cat ~/.ssh/aiacnb_deploy.pub
```

**5b.** Select that whole line and copy it.

**5c.** In GitHub, open **github.com/bridgehouseagency/aicnb** → **Settings** → **Deploy keys** → **Add deploy key**:
- Title: `DigitalOcean server`
- Key: paste the line
- **Leave "Allow write access" unchecked**
- Click **Add key**

You need admin access to the repository to do this.

**5d.** Back in the console, download the code:

```bash
ssh-keyscan github.com >> ~/.ssh/known_hosts 2>/dev/null; GIT_SSH_COMMAND="ssh -i ~/.ssh/aiacnb_deploy" git clone git@github.com:bridgehouseagency/aicnb.git /opt/aiacnb && cd /opt/aiacnb && git config core.sshCommand "ssh -i ~/.ssh/aiacnb_deploy" && echo "DOWNLOAD OK"
```

You should see **DOWNLOAD OK**.

> **Until the work is merged into the main branch,** use this command instead. It downloads the working branch:
> ```bash
> ssh-keyscan github.com >> ~/.ssh/known_hosts 2>/dev/null; GIT_SSH_COMMAND="ssh -i ~/.ssh/aiacnb_deploy" git clone -b claude/confident-darwin-hi44v5 git@github.com:bridgehouseagency/aicnb.git /opt/aiacnb && cd /opt/aiacnb && git config core.sshCommand "ssh -i ~/.ssh/aiacnb_deploy" && echo "DOWNLOAD OK"
> ```

## 6. Install and start

```bash
cd /opt/aiacnb && bash deploy/install.sh
```

It asks three questions:

1. **Web address:** press Enter to accept the suggested temporary address (`…sslip.io`), or type `admin.aiacnb.ca` if the DNS record from step 3 is already in place.
2. **CEO email:** the CEO's address. This will be their login.
3. **CEO full name.**

It then installs everything, which takes 3–6 minutes. At the end it shows:

```
  First CEO sign-in:  ceo@aiacnb.ca
  Temporary password: xxxxxxxxxxxxx
```

**Copy the temporary password somewhere safe now.**

## 7. First sign-in and set-up

1. Open the address the install printed at the end, for example **https://159-203-12-34.sslip.io** or **https://admin.aiacnb.ca**. If you used admin.aiacnb.ca and the browser can't reach it, the DNS record from step 3 isn't active yet. Wait and try again; see Troubleshooting.
2. Sign in with the CEO email and the temporary password, then choose your own password.
3. **Paramètres / Settings:** check the organization name, fiscal-year start month, HST rates and budget categories.
4. **Comptes utilisateurs / User accounts:** create an account for each person with the right role. Give each person their temporary password **privately**, in person or by phone, not by email.
5. Start adding real information: funders first, then applications, projects and programs.

### Showing the platform with sample data

To present the platform before real use, fill it with sample funders, applications, projects, expenses and tasks:

```bash
cd /opt/aiacnb && bash deploy/demo.sh load
```

Sign in as any role with the password `Demo2026`: `ceo@`, `admin@`, `finance@`, `pm@`, `intern@`, `intern2@` or `board@aiacnb.ca`. Signing in as different roles shows what each person sees. (If you chose `ceo@aiacnb.ca` as the CEO email at install, that account keeps the install password.)

⚠️ Anyone who knows `Demo2026` can sign in to these sample accounts, so **don't enter real information yet**. When you're ready for real use, erase everything:

```bash
cd /opt/aiacnb && bash deploy/demo.sh erase
```

This deletes all records and receipts. Only the CEO account from the install is created again, with its install password. To see that password again: `grep PASSWORD /opt/aiacnb/.env`.

### Switching to admin.aiacnb.ca

Once the DNS record from step 3 is active (check at [dnschecker.org](https://dnschecker.org)), run:

```bash
cd /opt/aiacnb && bash deploy/change-address.sh admin.aiacnb.ca
```

Records are kept. Everyone signs in again at the new address; the old temporary address stops working.

## 8. Turn on monitoring (optional)

DigitalOcean can email you if the server has problems. Go to Droplet → **Monitoring** → **Create alert policy**, for example CPU above 90% for 10 minutes, or disk above 85%.

To be told when the website itself is down, create a free monitor at a service such as UptimeRobot or Better Stack for:

```
https://admin.aiacnb.ca/healthz
```

---

## Backups — please read

There are three layers of protection:

1. **Daily copies on the server.** These are automatic, and the last 30 are kept. They protect against mistakes, such as something deleted by accident.
2. **DigitalOcean's weekly backups** (step 2). These protect against the server itself failing. Restore one from Droplet → **Backups**.
3. **Your own copy.** Once a month, the CEO goes to **Paramètres → Sauvegardes → Télécharger une sauvegarde complète** and saves the file on the organization's shared drive. This protects against losing the DigitalOcean account itself.

### Restoring a downloaded backup

1. Upload the backup file to the server. In the Droplet console the easiest way is through a link: put the file on your shared drive, create a download link, then run:

   ```bash
   curl -L -o /root/backup.tar.gz "PASTE-THE-DOWNLOAD-LINK-HERE"
   ```

2. Then run:

   ```bash
   cd /opt/aiacnb && bash deploy/restore.sh /root/backup.tar.gz
   ```

The script asks you to type `RESTORE` to confirm. It replaces **all** current data with the backup.

## Installing updates

When a new version is pushed to GitHub, open the Droplet console and run:

```bash
cd /opt/aiacnb && bash deploy/update.sh
```

It saves a backup first, downloads the new version and restarts. Records are kept.

## Day-to-day commands

Run these in the Droplet console.

| To | Run |
|---|---|
| See if it's running | `cd /opt/aiacnb && docker compose ps` |
| See recent messages / errors | `cd /opt/aiacnb && docker compose logs --tail 100 app` |
| Restart | `cd /opt/aiacnb && docker compose restart` |
| Reset the CEO's password | `cd /opt/aiacnb && docker compose exec app node --no-warnings server/reset-password.js ceo@aiacnb.ca` |

Anyone else's password is reset by the CEO, in **User accounts**.

## Security checklist

- [ ] Two-factor authentication is on for the DigitalOcean account.
- [ ] Droplet backups are enabled.
- [ ] The CEO changed the temporary password at first sign-in.
- [ ] Each person has their own account; nobody shares logins.
- [ ] When someone leaves, the CEO **deactivates** their account the same day (User accounts → edit → uncheck "Account active").
- [ ] A full backup is downloaded every month and kept off the server.

## Troubleshooting

- **"This site can't be reached", or a certificate warning.** The DNS record isn't active yet or has the wrong IP. Check it at [dnschecker.org](https://dnschecker.org) by searching `admin.aiacnb.ca`; it should show the Droplet's IP. Once it does, run `cd /opt/aiacnb && docker compose restart caddy` and wait a minute.
- **Certificate warning on the temporary `…sslip.io` address.** The free certificate service limits how many certificates it gives out for sslip.io each week, because many people share it. Wait an hour and run `cd /opt/aiacnb && docker compose restart caddy`. If it still fails, use the same address with `nip.io` instead of `sslip.io`: `bash deploy/change-address.sh 159-203-12-34.nip.io` (with your IP).
- **The install stopped with an error.** Run `cd /opt/aiacnb && bash deploy/install.sh` again. It's safe to repeat. If it fails again, copy the last 20 lines of the output and send them to whoever supports the platform.
- **The page loads but shows an error.** Run `docker compose logs --tail 100 app` (from `/opt/aiacnb`) and send the output to whoever supports the platform.

---

## Moving to another host

Use this at the end of the trial, or any time, to move to another server: for example AWS Lightsail (Montreal) if you receive TechSoup AWS credits, or a bigger Droplet.

1. **Announce a short pause.** Ask the team not to enter anything for about 30 minutes.
2. **Download a full backup:** Paramètres → Sauvegardes → Télécharger une sauvegarde complète.
3. **Prepare the new server.** Create it with Ubuntu 24.04 in a Canadian region, then follow **steps 4–6** on it. For AWS Lightsail, also open ports 80 and 443 in its Networking tab. You can type any CEO email at the install questions, because the backup replaces it.
4. **Restore your data** on the new server with the backup from point 2, as in "Restoring a downloaded backup" above.
5. **Point the web address to the new server.** Change the `admin` A record to the new server's IP address. Within minutes to a few hours, everyone is using the new server. Everyone signs in again, with the same passwords as before.
6. **Check, then delete the old server.** Confirm the latest records are there and that you can sign in. Only then delete the old server, and remember to delete its backups too, so you stop being billed.
