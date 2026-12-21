# Putting the AIAC-NB platform online

This guide takes the platform from this repository to a secure web address such as **https://admin.aiacnb.ca**. It takes about an hour, and every command is given in full below. It helps to have someone comfortable with a terminal, but they don't need to be a developer.

## What you will end up with

- A small virtual server in a **Canadian data centre** (Toronto or Montreal). Records about community members, staff and finances stay in Canada.
- The platform running in Docker, behind **Caddy**, which gets and renews the HTTPS certificate on its own.
- **Automatic daily backups** on the server (the last 30 are kept), plus full backups you can download from the platform.
- Automatic security updates for the server, and a firewall that only lets web traffic and SSH in.
- One command to install updates, and one to restore a backup.

## Before you start

You need:

1. **A hosting account** with one of these:
   - **DigitalOcean**, *Toronto* region (TOR1). Recommended.
   - **AWS Lightsail**, *Canada (Central)* / Montreal region.

   Avoid hosts that only offer US or European data centres if you want the data to stay in Canada.
2. **Access to the DNS settings for aiacnb.ca.** This is usually wherever the domain was bought, or the company that hosts the current website. You will add one record.
3. **Access to the GitHub repository** `bridgehouseagency/aicnb`.

### Expected cost

Check the current prices on the host's pricing page before you sign up, because they change. At the time of writing:

- A basic server with **1 GB of memory** is enough for a team of this size. On DigitalOcean that starts at about **$6–12 USD a month**.
- Turning on the host's **automatic server backups** adds about 20–30% to that price.

---

## Step 1 — Create the server

**DigitalOcean:** Create → Droplets.

| Setting | Choose |
|---|---|
| Region | **Toronto** |
| Image | **Ubuntu 24.04 LTS** |
| Size | Basic, Regular, **1 GB RAM / 1 CPU** (or 2 GB for more headroom) |
| Backups | **Enable** (weekly or daily) |
| Authentication | **SSH key** (safer than a password) |
| Hostname | `aiacnb-admin` |

**AWS Lightsail:** Create instance.

| Setting | Choose |
|---|---|
| Region | **Canada (Central)** |
| Platform | Linux/Unix |
| Blueprint | OS only, **Ubuntu 24.04** |
| Plan | **1 GB or 2 GB** |

On Lightsail, also do these two things:
- Under **Networking**, attach a **static IP** and add firewall rules for **HTTPS (443)** and **HTTP (80)**.
- Turn on **automatic snapshots**.

Write down the server's **public IP address**.

## Step 2 — Point the web address at the server

In the DNS settings for **aiacnb.ca**, add:

| Type | Name / Host | Value | TTL |
|---|---|---|---|
| A | `admin` | *the server's IP address* | 3600 (or default) |

This creates **admin.aiacnb.ca** and leaves the public website untouched. It can take a few minutes, sometimes an hour, to start working.

## Step 3 — Connect to the server

On a Mac or Linux computer, open Terminal. On Windows, open PowerShell. Then run:

```bash
ssh root@SERVER_IP
```

On Lightsail the user is `ubuntu` instead of `root`, or you can use the "Connect" button in the console.

## Step 4 — Download the platform onto the server

The repository is private, so the server needs read-only permission to download it. Create a key on the server:

```bash
ssh-keygen -t ed25519 -f ~/.ssh/aiacnb_deploy -N ""
```

```bash
cat ~/.ssh/aiacnb_deploy.pub
```

Copy the line it prints. In GitHub, open the repository → **Settings → Deploy keys → Add deploy key**. Paste the line and leave **"Allow write access" unchecked**.

Then download the code:

```bash
GIT_SSH_COMMAND="ssh -i ~/.ssh/aiacnb_deploy" git clone git@github.com:bridgehouseagency/aicnb.git /opt/aiacnb
```

```bash
cd /opt/aiacnb && git config core.sshCommand "ssh -i ~/.ssh/aiacnb_deploy"
```

> If the code has not been merged into the main branch yet, add `-b claude/confident-darwin-hi44v5` after `git clone`.

## Step 5 — Install and start

```bash
cd /opt/aiacnb && sudo bash deploy/install.sh
```

The script asks for three things:
- the web address (press Enter to accept `admin.aiacnb.ca`)
- the CEO's email
- the CEO's name

It then installs everything and starts the platform. At the end it **prints a temporary CEO password. Write it down.**

## Step 6 — First sign-in

1. Open **https://admin.aiacnb.ca**.
2. Sign in with the CEO email and the temporary password. You will be asked to choose a new password.
3. In **Paramètres / Settings**, check:
   - the organization name
   - the fiscal-year start month
   - the HST rates
   - the budget categories
4. In **Comptes utilisateurs / User accounts**, create an account for each person with the right role. Give each person their temporary password privately, for example in person or by phone, not by email.

Do **not** run `npm run seed:demo` on the real server. It is only for trying the platform with sample data.

---

## Backups — please read

There are three layers of protection:

1. **Daily copies on the server.** These are automatic and the last 30 are kept. They protect against mistakes such as something deleted by accident.
2. **The host's server backups or snapshots** (Step 1). These protect against the server itself failing.
3. **Your own copy.** At least once a month, the CEO goes to **Settings → Backups → Download full backup** and saves the file somewhere outside the server, such as the organization's shared drive. This protects against losing the hosting account itself.

### Restoring a backup

Copy the downloaded `aiacnb-backup-….tar.gz` file to the server. For example, from your own computer:

```bash
scp aiacnb-backup-2027-01-31-0900.tar.gz root@SERVER_IP:/root/
```

Then, on the server:

```bash
cd /opt/aiacnb && sudo bash deploy/restore.sh /root/aiacnb-backup-2027-01-31-0900.tar.gz
```

The script asks you to type `RESTORE` to confirm. It replaces **all** current data with the backup.

## Installing updates

When a new version is pushed to GitHub, run this on the server:

```bash
cd /opt/aiacnb && sudo bash deploy/update.sh
```

It saves a backup first, downloads the new version and restarts. Records are kept. People already signed in may need to refresh the page.

## Day-to-day checks

| To | Run (on the server, in `/opt/aiacnb`) |
|---|---|
| See if it's running | `docker compose ps` |
| See recent messages / errors | `docker compose logs --tail 100 app` |
| Restart | `docker compose restart` |

**Free uptime monitoring (optional):** create a monitor at a service such as UptimeRobot or Better Stack for `https://admin.aiacnb.ca/healthz`. It will email you if the platform goes down.

## Security checklist

- [ ] Server uses an SSH key (no root password login).
- [ ] Host backups / snapshots are turned on.
- [ ] CEO changed the temporary password at first sign-in.
- [ ] Each person has their own account; nobody shares logins.
- [ ] When someone leaves, the CEO **deactivates** their account the same day (User accounts → edit → uncheck "Account active").
- [ ] A full backup is downloaded every month and kept off the server.

## Troubleshooting

- **The browser says the site can't be reached, or the certificate is invalid.** The DNS record from Step 2 is probably not active yet, or points to the wrong IP. Check it with `ping admin.aiacnb.ca`. Then run `docker compose restart caddy` and wait a minute.
- **Port 80/443 errors on Lightsail.** Add the HTTP and HTTPS firewall rules in the Lightsail console (Networking tab).
- **Someone forgot their password.** The CEO resets it in User accounts.
- **The CEO forgot their password.** On the server, run this. It prints a new temporary password:

  ```bash
  cd /opt/aiacnb && docker compose exec app node --no-warnings server/reset-password.js ceo@aiacnb.ca
  ```
