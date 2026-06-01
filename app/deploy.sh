#!/bin/bash
# deploy.sh — Full deployment script for UberClone on Amazon Linux 2023 EC2
# Usage: bash deploy.sh
# Run this once on a fresh EC2 instance to set everything up

set -e  # Exit immediately if any command fails

echo "============================================"
echo "  UberClone — Deployment Script"
echo "============================================"

# ─── Step 1: Install Node.js ──────────────────────────────────────────────────
echo ""
echo "[1/5] Installing Node.js..."
curl -fsSL https://rpm.nodesource.com/setup_18.x | sudo bash -
sudo yum install -y nodejs
echo "Node.js version: $(node --version)"
echo "npm version:     $(npm --version)"

# ─── Step 2: Install CloudWatch Agent ─────────────────────────────────────────
echo ""
echo "[2/5] Installing CloudWatch Agent..."
sudo yum install -y amazon-cloudwatch-agent
echo "CloudWatch Agent installed."

# ─── Step 3: Set up app directory and install dependencies ───────────────────
echo ""
echo "[3/5] Setting up app..."
mkdir -p ~/app
cd ~/app

if [ ! -f "package.json" ]; then
  echo "ERROR: package.json not found in ~/app/"
  echo "Please copy app.js and package.json to ~/app/ first"
  exit 1
fi

npm install
echo "Dependencies installed."

# ─── Step 4: Configure and start CloudWatch Agent ────────────────────────────
echo ""
echo "[4/5] Configuring CloudWatch Agent..."

sudo tee /opt/aws/amazon-cloudwatch-agent/etc/amazon-cloudwatch-agent.json > /dev/null <<'EOF'
{
  "metrics": {
    "metrics_collected": {
      "mem": {
        "measurement": ["mem_used_percent"]
      },
      "disk": {
        "measurement": ["disk_used_percent"],
        "resources": ["/"]
      }
    }
  },
  "logs": {
    "logs_collected": {
      "files": {
        "collect_list": [
          {
            "file_path": "/home/ec2-user/app/app.log",
            "log_group_name": "uberclone-demo",
            "log_stream_name": "app-logs",
            "timestamp_format": "%Y-%m-%dT%H:%M:%S"
          }
        ]
      }
    }
  }
}
EOF

sudo /opt/aws/amazon-cloudwatch-agent/bin/amazon-cloudwatch-agent-ctl \
  -a fetch-config -m ec2 -s \
  -c file:/opt/aws/amazon-cloudwatch-agent/etc/amazon-cloudwatch-agent.json

echo "CloudWatch Agent started."

# ─── Step 5: Start the app ────────────────────────────────────────────────────
echo ""
echo "[5/5] Starting UberClone app..."
cd ~/app
nohup node server.js > /dev/null 2>&1 &

sleep 2
if curl -s http://localhost:3000/health > /dev/null; then
  echo "App is running successfully on port 3000"
else
  echo "WARNING: App may not have started. Check ~/app/app.log for errors."
fi

# ─── Done ─────────────────────────────────────────────────────────────────────
echo ""
echo "============================================"
echo "  Deployment complete!"
echo "============================================"
echo ""
echo "Useful commands:"
echo "  curl http://localhost:3000/health          — check app health"
echo "  tail -f ~/app/app.log                      — watch live logs"
echo "  bash traffic.sh http://localhost:3000 5    — generate traffic"
echo "  sudo systemctl status amazon-cloudwatch-agent — check agent"
echo ""