# Deploying UniLink 2.0 on Microsoft Azure (Azure for Students) + Resend

## 1. Azure Portal Setup (`portal.azure.com`)
1. Activate your **Azure for Students** ($100 credit, no credit card required) via the GitHub Student Developer Pack.
2. Create a **Virtual machine** (`unilink-vm`) in resource group `unilink-rg`:
   - Region: `UK South` or `West Europe`
   - Image: `Ubuntu Server 24.04 LTS - x64 Gen2`
   - Size: `Standard_B1s` (750 free hours/month)
   - Inbound ports: `SSH (22)`, `HTTP (80)`, `HTTPS (443)`
   - Disk: `Standard SSD` or `Standard HDD` (30 GB)
3. Open the VM's **Public IP address** -> **Configuration** -> set **Assignment** to **Static** -> **Save**.

## 2. DNS Setup (`unilink.ng`)
In your domain registrar (or Cloudflare Free DNS):
- Add `A` record `@` -> `<Azure VM Static Public IP>`
- Add `A` record `www` -> `<Azure VM Static Public IP>`

## 3. Resend Setup (`resend.com`, Free 3,000 emails/month)
1. Create a free Resend account and add domain **`unilink.ng`**.
2. Copy the SPF & DKIM DNS records from Resend into your `unilink.ng` DNS panel until Resend shows **Verified**.
3. Create an API key in Resend (`RESEND_API_KEY`).

## 4. Deploy on the Azure VM
SSH into your VM (via Azure Portal **Connect -> Native SSH** or your terminal):

```bash
sudo mkdir -p /opt/unilink
sudo chown -R azureuser:azureuser /opt/unilink
# Clone or upload your project into /opt/unilink, then run:
bash /opt/unilink/deploy/azure/setup-ubuntu.sh
```

Add your keys (`RESEND_API_KEY`, `EMAIL_FROM=UniLink <no-reply@unilink.ng>`, `ADMIN_PASSCODE`, and optional `GEMINI_API_KEY`) to `/opt/unilink/.env`:

```bash
nano /opt/unilink/.env
sudo systemctl restart unilink
```

Enable free HTTPS SSL with Let's Encrypt once DNS propagates:

```bash
sudo certbot --nginx -d unilink.ng -d www.unilink.ng
```
