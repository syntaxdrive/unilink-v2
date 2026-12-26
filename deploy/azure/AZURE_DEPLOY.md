# Deploying UniLink 2.0 on Microsoft Azure + Cloudflare + Resend

## 1. Azure Portal Setup (`portal.azure.com`)
1. Activate **Azure for Students** ($100 credit) via the GitHub Student Developer Pack.
2. Create an **Ubuntu Server 24.04 LTS** VM (`unilink-vm2`), opening inbound ports **`SSH (22)`**, **`HTTP (80)`**, and **`HTTPS (443)`** in **Networking → Network settings**.
3. Set the VM's **Public IP address** to **Static** (`158.158.121.15`).

## 2. Cloudflare DNS & SSL Setup (`dash.cloudflare.com`)
1. Add `unilink.ng` to Cloudflare (Free plan) and update your domain registrar's nameservers to the two Cloudflare nameservers shown.
2. Under Cloudflare **DNS → Records**:
   - `A` record `@` → `158.158.121.15` (**Proxied / Orange Cloud**)
   - `A` record `www` → `158.158.121.15` (**Proxied / Orange Cloud**)
3. Under Cloudflare **SSL/TLS → Overview**:
   - Set SSL mode to **Full (strict)** (or **Full**) once HTTPS is installed on the VM.
   - Under **SSL/TLS → Edge Certificates**, enable **Always Use HTTPS**.
   - Under **Network**, ensure **WebSockets** is **On** (default On).

## 3. Resend Email DNS Setup (`resend.com`, Free 3,000 emails/month)
1. Add domain **`unilink.ng`** in Resend.
2. Copy the SPF (`TXT` / `MX`) and DKIM (`TXT` / `CNAME`) records from Resend into Cloudflare **DNS → Records** (keep email `CNAME` records **DNS only / Grey Cloud**).
3. Wait until Resend shows **Verified**, then generate your `RESEND_API_KEY`.

## 4. Deploy & Enable HTTPS on the Azure VM
SSH into the VM and run setup:

```bash
sudo mkdir -p /opt/unilink && sudo chown -R azureuser:azureuser /opt/unilink
git clone git@github.com:syntaxdrive/unilink-v2.git /opt/unilink
bash /opt/unilink/deploy/azure/setup-ubuntu.sh
```

Add `RESEND_API_KEY`, `EMAIL_FROM=UniLink <no-reply@unilink.ng>`, `ADMIN_PASSCODE`, and optional `GEMINI_API_KEY` in `/opt/unilink/.env`:

```bash
nano /opt/unilink/.env
sudo systemctl restart unilink
```

Install HTTPS on the VM (Cloudflare **SSL/TLS → Origin Server → Create Certificate**, or Certbot while temporarily set to DNS-only):

```bash
# Option A: Certbot (temporarily switch @ and www to Grey Cloud / DNS-only, run certbot, then switch back to Orange Cloud + Full Strict)
sudo certbot --nginx -d unilink.ng -d www.unilink.ng
```
