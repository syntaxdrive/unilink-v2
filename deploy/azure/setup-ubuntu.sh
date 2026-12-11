#!/usr/bin/env bash
set -euo pipefail

APP_DIR="${APP_DIR:-/opt/unilink}"
DATA_DIR="${DATA_DIR:-/var/lib/unilink}"
DOMAIN="${DOMAIN:-unilink.ng}"
SERVICE_USER="${SERVICE_USER:-azureuser}"

echo "==> Installing system prerequisites (Node.js 22, Nginx, Certbot)..."
sudo apt-get update -y
sudo apt-get install -y curl gnupg ca-certificates nginx certbot python3-certbot-nginx

if ! command -v node >/dev/null 2>&1 || [ "$(node -v | sed 's/v//' | cut -d. -f1)" -lt 20 ]; then
  curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash -
  sudo apt-get install -y nodejs
fi

echo "==> Preparing persistent data directory at ${DATA_DIR}..."
sudo mkdir -p "${DATA_DIR}"
sudo chown -R "${SERVICE_USER}:${SERVICE_USER}" "${DATA_DIR}"

if [ ! -f "${APP_DIR}/.env" ]; then
  echo "==> Creating initial ${APP_DIR}/.env with generated SESSION_SECRET..."
  GENERATED_SESSION_SECRET="$(openssl rand -hex 32)"
  cat <<EOF | sudo tee "${APP_DIR}/.env" >/dev/null
NODE_ENV=production
PORT=3000
TRUST_PROXY=1
APP_URL=https://${DOMAIN}
ALLOWED_ORIGIN=https://${DOMAIN}
UNILINK_DATA_DIR=${DATA_DIR}
SESSION_SECRET=${GENERATED_SESSION_SECRET}
ADMIN_PASSCODE=
RESEND_API_KEY=
EMAIL_FROM=UniLink <no-reply@${DOMAIN}>
GEMINI_API_KEY=
EOF
  sudo chmod 600 "${APP_DIR}/.env"
  sudo chown "${SERVICE_USER}:${SERVICE_USER}" "${APP_DIR}/.env"
fi

echo "==> Installing Node dependencies and building frontend bundle..."
cd "${APP_DIR}"
npm install
npm run build

echo "==> Configuring Nginx for ${DOMAIN}..."
sudo cp "${APP_DIR}/deploy/azure/nginx-unilink.conf" /etc/nginx/sites-available/unilink
sudo ln -sf /etc/nginx/sites-available/unilink /etc/nginx/sites-enabled/unilink
sudo rm -f /etc/nginx/sites-enabled/default
sudo nginx -t
sudo systemctl reload nginx

echo "==> Registering systemd service..."
sudo cp "${APP_DIR}/deploy/azure/unilink.service" /etc/systemd/system/unilink.service
sudo systemctl daemon-reload
sudo systemctl enable unilink
sudo systemctl restart unilink

echo ""
echo "UniLink 2.0 is running behind Nginx on http://${DOMAIN}!"
echo "Next steps:"
echo "  1. Edit ${APP_DIR}/.env to add your RESEND_API_KEY, ADMIN_PASSCODE, and optional GEMINI_API_KEY, then run:"
echo "       sudo systemctl restart unilink"
echo "  2. Once DNS A records for ${DOMAIN} and www.${DOMAIN} point to this VM, enable free HTTPS SSL:"
echo "       sudo certbot --nginx -d ${DOMAIN} -d www.${DOMAIN}"
