# UBUNTU SERVER DEPLOYMENT GUIDE FOR THE IMU SYSTEM (A – Z)

This guide explains step by step how to deploy the **IMU Posture Recognition Dashboard & Hardware Gateway** on an Ubuntu server (Ubuntu 20.04 / 22.04 / 24.04 LTS).

---

## 1. NETWORK ARCHITECTURE & PORTS

| Port | Protocol | Purpose | Consumers |
| :--- | :--- | :--- | :--- |
| **3000** | **TCP & WebSocket** | Raw UURT telemetry ingestion gateway & REST API | Embedded devices (ESP32, MCU), test scripts, web clients |
| **3001** | **HTTP & WebSocket** | Web Dashboard UI server | User browsers (PC, Tablet, Mobile) |
| **80 / 443** | **HTTP / HTTPS** | *(Optional)* Nginx Reverse Proxy when using a custom domain | End users |

---

## 2. STEP 1: UPDATE THE OS AND INSTALL NODE.JS

Sign in to your Ubuntu server via SSH:
```bash
ssh username@<UBUNTU_SERVER_IP>
```

Update system packages:
```bash
sudo apt update && sudo apt upgrade -y
sudo apt install -y curl wget git ufw
```

Install **Node.js LTS (v20 or v22)** via NodeSource:
```bash
# Add the NodeSource repository for Node.js 20.x LTS
curl -fsSL https://deb.nodesource.com/setup_20.x | sudo -E bash -

# Install Node.js and npm
sudo apt install -y nodejs

# Verify installed versions
node -v   # Requires >= v18.0.0 (v20.x recommended)
npm -v
```

Install **PM2** (production process manager for Node.js):
```bash
sudo npm install -g pm2
```

---

## 3. STEP 2: UPLOAD THE PROJECT SOURCE CODE

Create the application directory (e.g., `/var/www/imu-dashboard`):
```bash
sudo mkdir -p /var/www/imu-dashboard
sudo chown -R $USER:$USER /var/www/imu-dashboard
cd /var/www/imu-dashboard
```

### Option A: Using Git (Recommended)
```bash
git clone <YOUR_REPO_URL> .
```

### Option B: Copy from your local machine via SCP
Open a terminal on your local machine (PowerShell or Git Bash):
```bash
# Run from the local IMU project directory
scp -r * username@<UBUNTU_SERVER_IP>:/var/www/imu-dashboard/
```

### Install Dependencies on Ubuntu:
Inside `/var/www/imu-dashboard` on the Ubuntu server:
```bash
npm install --omit=dev
```

Verify syntax before launching:
```bash
node --check server.js
```

---

## 4. STEP 3: CONFIGURE THE FIREWALL (UFW)

Open the required ports on Ubuntu's firewall so hardware devices and users can connect:

> [!WARNING]
> Always allow SSH (port 22) before enabling UFW so you do not lock yourself out of the server!

```bash
# 1. Allow SSH (REQUIRED)
sudo ufw allow 22/tcp

# 2. Port 3000 for hardware device connections (Raw TCP Socket + Gateway)
sudo ufw allow 3000/tcp

# 3. Port 3001 for the Web Dashboard
sudo ufw allow 3001/tcp

# 4. (Optional) Ports 80 and 443 if using Nginx
sudo ufw allow 80/tcp
sudo ufw allow 443/tcp

# Enable the firewall
sudo ufw enable

# Check firewall status
sudo ufw status
```

---

## 5. STEP 4: RUN WITH PM2 (24/7 AUTO-START)

PM2 keeps the service running in the background 24/7, restarts it automatically on crashes, and restores it after server reboots.

### 1. Start the application:
Inside `/var/www/imu-dashboard`:
```bash
pm2 start server.js --name "imu-server"
```

### 2. Enable startup on OS boot:
```bash
# This outputs a `sudo env PATH=...` command — copy and run it
pm2 startup

# Save the current process list so PM2 restores it after reboot
pm2 save
```

### 3. Common PM2 management commands:
```bash
pm2 status                  # Inspect running status, CPU, and RAM
pm2 logs imu-server         # Stream real-time logs
pm2 restart imu-server      # Restart the application
pm2 stop imu-server         # Stop the application
pm2 reload imu-server       # Zero-downtime reload
```

---

## 6. STEP 5 (OPTIONAL RECOMMENDED): CONFIGURE NGINX REVERSE PROXY & SSL (HTTPS)

If you want to access the dashboard via a custom domain on ports 80/443 instead of typing `:3001`:

### 1. Install Nginx:
```bash
sudo apt install -y nginx
```

### 2. Create an Nginx site configuration:
```bash
sudo nano /etc/nginx/sites-available/imu
```

Paste the following configuration (replace `yourdomain.com` with your domain or server IP):
```nginx
server {
    listen 80;
    server_name yourdomain.com; # Or use your server IP if you do not have a domain

    # Web Dashboard UI
    location / {
        proxy_pass http://127.0.0.1:3001;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    }

    # Real-time WebSocket endpoint
    location /ws/imu {
        proxy_pass http://127.0.0.1:3000;
        proxy_http_version 1.1;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection "upgrade";
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_read_timeout 86400s;
        proxy_send_timeout 86400s;
    }

    # Telemetry & Device Query API
    location /api/ {
        proxy_pass http://127.0.0.1:3000;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
    }
}
```

### 3. Enable the configuration and restart Nginx:
```bash
sudo ln -sf /etc/nginx/sites-available/imu /etc/nginx/sites-enabled/
sudo nginx -t
sudo systemctl restart nginx
```

### 4. Issue a free SSL certificate (HTTPS) with Certbot:
*(Requires your domain DNS to point to the server IP)*
```bash
sudo apt install -y certbot python3-certbot-nginx
sudo certbot --nginx -d yourdomain.com
```

---

## 7. STEP 6: VERIFY THE DEPLOYMENT ON UBUNTU

### 1. Verify the Web Dashboard
- Open a browser on your computer or phone:
  - Without Nginx: `http://<UBUNTU_SERVER_IP>:3001`
  - With Nginx: `http://<UBUNTU_SERVER_IP>` or `https://yourdomain.com`
- Check the top header: `Socket IP:` should display your server IP with a green indicator dot.

### 2. Verify the Connected Devices API
On the Ubuntu terminal or your computer:
```bash
curl http://localhost:3000/api/devices
# Expected output: {"devices":[],"count":0,"time":...}
```

### 3. Test Simulated Telemetry Push
Run the built-in test script to stream sample packets to Port 3000:
```bash
# Run the TCP test script from the server or your local machine
node scripts/test_device_push.js localhost
```
The Web Dashboard should immediately show:
- The device IP listed in the `Device IP` dropdown.
- The posture view switching to green LIVE status.
- Live CPS, Doserate, and Neutron readings updating in real time.

---

## 8. HARDWARE DEVICE CONFIGURATION (ESP32 / MCU)

In your ESP32 / Arduino firmware, set the Ubuntu server IP and Port 3000:
```cpp
const char* serverHost = "<UBUNTU_SERVER_IP>"; // Ubuntu server IP address
const uint16_t serverPort = 3000;              // TCP Socket port

WiFiClient client;
if (client.connect(serverHost, serverPort)) {
    // Send a standard UURT-formatted telemetry packet
    client.print("UURT,100:{\"cps\":\"45\",\"doserate\":\"0.08\",\"neutron\":\"0.00\",\"Action\":\"SA1\"}");
}
```

---

## 9. TROUBLESHOOTING

1. **Cannot open `http://<IP>:3001` from an external network:**
   - Check that the server firewall allows the port: `sudo ufw status`.
   - If hosted on a cloud VPS (AWS EC2, Google Cloud, DigitalOcean, Azure, Linode), open inbound TCP rules for ports `3000` and `3001` in your cloud provider's **Security Groups / Firewall** console.
2. **ESP32 device cannot connect to Port 3000:**
   - Test connectivity from another machine on the network using `nc -zv <SERVER_IP> 3000` or `telnet <SERVER_IP> 3000`.
3. **Inspect live logs when devices send packets:**
   - Run `pm2 logs imu-server --lines 100` to view incoming telemetry and server events in real time.
