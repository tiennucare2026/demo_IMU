# 📖 COMPREHENSIVE GUIDE: IMU SYSTEM OPERATION & DEPLOYMENT

> **Project**: IMU Human Posture Recognition & Radiation Telemetry Dashboard  
> **Version**: 1.2.0 Production  
> **This document covers two major sections**:  
> 1. **System Operation & User Guide**  
> 2. **Ubuntu Server Deployment Guide (A – Z)**

---

## TABLE OF CONTENTS
- [PART I: SYSTEM ARCHITECTURE OVERVIEW](#part-i-system-architecture-overview)
- [PART II: UURT PROTOCOL & BIOMECHANICAL ACTION CODES](#part-ii-uurt-protocol--biomechanical-action-codes)
- [PART III: KEY INTELLIGENT FEATURES](#part-iii-key-intelligent-features)
- [PART IV: WEB DASHBOARD OPERATION GUIDE](#part-iv-web-dashboard-operation-guide)
- [PART V: UBUNTU SERVER DEPLOYMENT GUIDE (A – Z)](#part-v-ubuntu-server-deployment-guide-a--z)
- [PART VI: HARDWARE DEVICE INTEGRATION (ESP32 / MCU)](#part-vi-hardware-device-integration-esp32--mcu)
- [PART VII: TROUBLESHOOTING](#part-vii-troubleshooting)

---

# PART I: SYSTEM ARCHITECTURE OVERVIEW

The system uses a **Dual-Port Architecture (two independent network ports)** built on pure Node.js, optimized for low latency without heavy framework overhead:

```
+-------------------------------------------------------------------------------+
|                         CENTRAL SERVER (SERVER.JS)                            |
+-------------------------------------------------------------------------------+
                                  |
         +------------------------+------------------------+
         |                                                 |
         v                                                 v
+----------------------------------+     +------------------------------------+
|     PORT 3000: SOCKET GATEWAY    |     |      PORT 3001: WEB DASHBOARD      |
+----------------------------------+     +------------------------------------+
| 1. Raw TCP Socket (Port 3000)    |     | 1. HTTP Server serving Web UI      |
| 2. WebSocket ws://:3000/ws/imu   |     |    (HTML, CSS, JS, Assets)         |
| 3. HTTP REST POST /api/telemetry |     | 2. WebSocket sync ws://:3001       |
| 4. HTTP GET /api/devices         |     | 3. Responsive PC & Mobile layout   |
+----------------------------------+     +------------------------------------+
         ^                                                 ^
         | (Streams UURT packets)                          | (Monitors Dashboard)
+----------------------------------+             +----------------------+
| EMBEDDED DEVICE (ESP32, MCU, IMU)|             | OPERATOR / ENGINEER  |
+----------------------------------+             +----------------------+
```

### Project Source Structure:
```
IMU/
├── server.js                  # Central server (Gateway Port 3000 & Web Port 3001)
├── package.json               # Project configuration (depends only on 'ws')
├── index.html                 # Main Web Dashboard UI
├── css/
│   └── style.css              # Custom styling, themes, glow, animations & dropdowns
├── js/
│   ├── app.js                 # Main app controller, 2-min TTL, grace-period watchdog
│   ├── constants.js           # Posture definitions, colors & EN/KO dictionaries
│   ├── hardware-connector.js  # Auto-reconnecting WebSocket / sensor connector
│   ├── imu-engine.js          # IMU kinematic filter & fall detection engine
│   ├── posture-visualizer.js  # Real-time 2D SVG biomechanical skeletal visualizer
│   ├── sound-fx.js            # Web Audio API feedback & alarm synthesizer
│   └── theme-manager.js       # Light theme controller
├── assets/
│   ├── logo.png               # Offline fallback logo
│   └── postures/              # Reference biomechanical posture illustrations
└── scripts/
    └── test_device_push.js    # TCP / WebSocket simulated telemetry test script
```

---

# PART II: UURT PROTOCOL & BIOMECHANICAL ACTION CODES

## 1. Standard UURT Packet Format
Hardware devices stream raw telemetry strings to Port 3000 using the format:
```text
UURT,<json_length>:{"cps":"%d", "doserate":"%2f", "neutron":"%2f", "calib":[%f,%f,%f], "spc":"%s", "timestamp":%lld, "Action":"%s"}
```

**Real-world packet example:**
```json
UURT,108:{"cps":"45","doserate":"0.08","neutron":"0.00","calib":[0.0,9.81,0.0],"Action":"SA1","timestamp":1794445633165}
```

## 2. Clinical Biomechanical Action Classification Table

| Action Code | Standard Posture Name | Korean Name | Tilt Angle (Pitch / Roll) | Reference Asset | Biomechanical Meaning |
| :---: | :--- | :--- | :---: | :---: | :--- |
| **SA1** | Standing | 서 있는 상태 | Pitch ~0° | `standing.jpg` | Natural upright standing with neutral spine. |
| **SA2** | Standing Arms Raised | 서서 손 올림 | Pitch ~0° | `standing.jpg` | Upright standing posture with arms raised. |
| **SA3** | Waist Bent 45° | 허리 45도 구부림 | Pitch ~45° | `waist_bent_45.jpg` | Moderate 45° forward bend, increased disc load. |
| **SA4** | Waist Bent 90° | 허리 90도 구부림 | Pitch ~88° | `waist_bent_90.jpg` | Deep 90° stooping, peak lumbar spine torque. |
| **SA5** | Full Squat | 완전 쪼그려 앉기 | Pitch ~20° | `full_squat.jpg` | Full squat with deep knee flexion. |
| **SA6** | Squat Arms Raised | 완전히 앉아 손 올림 | Pitch ~20° | `full_squat.jpg` | Deep squat with arms raised. |
| **DA1..DA6** | Dynamic SA1..SA6 | Dynamic SA1..SA6 | Synced | Synced | Corresponding dynamic motion / transition actions. |
| **ADJUST** | Moving / Adjust | 움직임 / 이동 | Pitch ~5° | `adjust.jpg` | Dynamic gait, walking, or posture transition. |
| **LEAN_LEFT** | Leaning Left | 왼쪽으로 기울임 | Roll -35° | `lean_left.jpg` | Lateral body tilt toward the left side. |
| **LEAN_RIGHT** | Leaning Right | 오른쪽으로 기울임 | Roll +35° | `lean_right.jpg` | Lateral body tilt toward the right side. |
| **LEAN_BACK** | Leaning Back | 뒤로 젖힘 | Pitch -45° | `lean_back.jpg` | Backward torso extension beyond neutral axis. |

> [!NOTE]
> When a device sends an unrecognized action outside the table above, the dashboard displays an **Analyzing Posture...** spinner overlay so operators know the device is still computing the posture.

---

# PART III: KEY INTELLIGENT FEATURES

### 1. Multi-Device Management
- **Automatic IP Detection**: When a device connects to Port 3000, the server extracts its source IP and adds it to the active device pool.
- **Auto-Select First Device**: Prevents an empty screen on initial startup.
- **`#device-ip-select` Dropdown**: Lets users switch between any connected device IP on the fly.
- **Independent Display Filtering**: Only telemetry from the selected IP drives the main cards and visualizer, while packets from all devices continue to be logged in the terminal viewer.

### 2. 2-Stage Graceful Reconnection Buffer
Prevents brief 1–2 second packet drops from causing jarring disconnect flickers:
1. **Heartbeat Timeout**: Transitions to an amber **Reconnecting...** state (pulsing beacon) while retaining the current posture visual and telemetry values.
2. **Signal Recovers Within Grace Window**: Immediately restores green LIVE status.
3. **Grace Period Expires Without Packets**: Officially switches to the red **Disconnected (Standby)** state.

### 3. Automatic 2-Minute Inactive Device Purge
- Every 5 seconds, the background sweeper `cleanupExpiredDevices()` checks `Date.now() - lastSeen` for each device.
- If a device remains **silent for more than 2 minutes (120 seconds)**:
  - It is removed from `#device-ip-select` so the dropdown only lists live devices.
  - **When 0 devices remain (`0 dev`)**: The dropdown shows **`No Devices`** (Korean: `연결된 기기 없음`), the badge displays `0 dev`, and the Dashboard enters Standby mode.
  - When the device resumes streaming, it is automatically re-registered and the Dashboard immediately returns to LIVE mode.

---

# PART IV: WEB DASHBOARD OPERATION GUIDE

### 1. Header Bar
- **NuCare Logo**: Responsive sizing (`56px` on desktop, compact `32px` on mobile).
- **Socket IP Badge**: Displays the gateway server IP and port (`Socket IP: 172.30.1.41:3000`). A green dot confirms an active WebSocket connection.
- **Language Switcher (EN / KO)**: Switches all UI labels between English and Korean instantaneously.

### 2. Device Socket (UURT) Bar
- Displays the live connection status indicator, **Device IP** selector dropdown, and **TCP :3000** protocol badge.
- **View Log** button: Smoothly scrolls down and expands the live terminal log viewer.

### 3. Central Posture Stage
- **Device Action Badge**: Displays the recognized posture name together with the action code (e.g., `Device Action: Standing Upright (SA1)`).
- **Biomechanical Visualization**: Smooth, real-time 2D skeletal animation with an optional **Show Detail** spine protractor overlay.
- **Standby Overlay**: Displayed automatically when no device is connected.
- **Analyzing Overlay**: Displays a spinner when an unrecognized action code persists.

### 4. Device Posture Simulator (Collapsed by Default)
- Click the **"Device Posture Simulator"** header bar to expand.
- Provides preset buttons (`Standing`, `Waist Bent 45°`, `Waist Bent 90°`, `Full Squat`, `Lean Left`, `Lean Right`, `Lean Back`).
- **Auto Demo** button: Automatically cycles through presets every 2.5s for demonstrations.

### 5. Real-Time Socket Logs Terminal (Collapsed by Default)
- Displays incoming raw telemetry packets received by the server.
- Includes **Auto-scroll**, **Pause / Resume**, **Copy Raw**, and **Clear Logs** controls.

---

# PART V: UBUNTU SERVER DEPLOYMENT GUIDE (A – Z)

Applies to **Ubuntu Server 20.04 / 22.04 / 24.04 LTS**.

## STEP 1: Install Node.js and PM2 on Ubuntu
Connect to your Ubuntu server via SSH:
```bash
ssh username@<UBUNTU_SERVER_IP>
```

Update packages and install Node.js 20.x LTS:
```bash
# 1. Update apt
sudo apt update && sudo apt upgrade -y
sudo apt install -y curl wget git ufw

# 2. Install Node.js 20.x
curl -fsSL https://deb.nodesource.com/setup_20.x | sudo -E bash -
sudo apt install -y nodejs

# 3. Verify versions
node -v   # Must be >= v18.0.0 (v20.x recommended)
npm -v

# 4. Install PM2 (Production Process Manager)
sudo npm install -g pm2
```

---

## STEP 2: Upload Project Source Code to the Server
Create the deployment directory:
```bash
sudo mkdir -p /var/www/imu-dashboard
sudo chown -R $USER:$USER /var/www/imu-dashboard
cd /var/www/imu-dashboard
```

Upload the source code via Git or SCP:
- **Using Git:**
  ```bash
  git clone <YOUR_GIT_URL> .
  ```
- **Or copy from your local machine via SCP:**
  ```bash
  # Run this command from your local computer
  scp -r * username@<UBUNTU_SERVER_IP>:/var/www/imu-dashboard/
  ```

Install dependencies:
```bash
cd /var/www/imu-dashboard
npm install --omit=dev
```

---

## STEP 3: Configure Firewall (UFW Ports)

> [!WARNING]
> Always allow SSH (`22/tcp`) before enabling UFW so you do not lose remote SSH access!

```bash
# Allow SSH
sudo ufw allow 22/tcp

# Allow Hardware Device Gateway Port
sudo ufw allow 3000/tcp

# Allow Web Dashboard Port
sudo ufw allow 3001/tcp

# (Optional) Allow standard HTTP/HTTPS ports if using Nginx
sudo ufw allow 80/tcp
sudo ufw allow 443/tcp

# Enable Firewall
sudo ufw enable
sudo ufw status
```

*(Note: If running on a cloud VPS such as AWS, Google Cloud, DigitalOcean, Azure, or Oracle Cloud, also add Inbound Rules for TCP ports `3000` and `3001` in your cloud provider's Security Group console.)*

---

## STEP 4: Start the Service with PM2 (24/7 Operation)

Start the server:
```bash
cd /var/www/imu-dashboard
pm2 start server.js --name "imu-server"
```

Configure auto-start on system reboot:
```bash
pm2 startup
# Copy and execute the `sudo` command printed by PM2
pm2 save
```

**Useful PM2 commands:**
```bash
pm2 status                  # Check CPU, memory, and running status
pm2 logs imu-server         # View real-time telemetry logs
pm2 restart imu-server      # Restart after code updates
pm2 stop imu-server         # Stop the server
```

---

## STEP 5: (Optional) Configure Nginx Reverse Proxy & SSL (HTTPS)

If you want to access the dashboard via a custom domain on ports 80/443 instead of `:3001`:

1. Install Nginx:
   ```bash
   sudo apt install -y nginx
   ```
2. Create the site config:
   ```bash
   sudo nano /etc/nginx/sites-available/imu
   ```
   Paste the following configuration (replace `yourdomain.com` with your domain):
   ```nginx
   server {
       listen 80;
       server_name yourdomain.com;

       location / {
           proxy_pass http://127.0.0.1:3001;
           proxy_http_version 1.1;
           proxy_set_header Host $host;
           proxy_set_header X-Real-IP $remote_addr;
           proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
       }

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

       location /api/ {
           proxy_pass http://127.0.0.1:3000;
           proxy_http_version 1.1;
           proxy_set_header Host $host;
           proxy_set_header X-Real-IP $remote_addr;
       }
   }
   ```
3. Enable the site and restart Nginx:
   ```bash
   sudo ln -sf /etc/nginx/sites-available/imu /etc/nginx/sites-enabled/
   sudo nginx -t
   sudo systemctl restart nginx
   ```
4. Provision a free Let's Encrypt SSL certificate:
   ```bash
   sudo apt install -y certbot python3-certbot-nginx
   sudo certbot --nginx -d yourdomain.com
   ```

---

# PART VI: HARDWARE DEVICE INTEGRATION (ESP32 / MCU)

In your ESP32 C++ firmware, configure the Ubuntu server IP and Port 3000:

```cpp
#include <WiFi.h>

const char* ssid = "YOUR_WIFI_SSID";
const char* password = "YOUR_WIFI_PASSWORD";

// Ubuntu server IP address and Port 3000
const char* serverHost = "172.30.1.41"; // Or your server's Public IP
const uint16_t serverPort = 3000;

WiFiClient client;

void setup() {
    Serial.begin(115200);
    WiFi.begin(ssid, password);
    while (WiFi.status() != WL_CONNECTED) {
        delay(500);
        Serial.print(".");
    }
    Serial.println("\nWiFi Connected!");
}

void loop() {
    if (!client.connected()) {
        Serial.println("Connecting to Socket Gateway...");
        client.connect(serverHost, serverPort);
    } else {
        // Sample UURT telemetry packet
        String packet = "UURT,100:{\"cps\":\"45\",\"doserate\":\"0.08\",\"neutron\":\"0.00\",\"Action\":\"SA1\"}";
        client.println(packet);
        delay(1000); // Send packet every 1 second
    }
}
```

---

# PART VII: TROUBLESHOOTING

### 1. Cannot open `http://<IP>:3001` in a browser
- Check whether the server process is running: `pm2 status`.
- Check the server firewall: `sudo ufw status` (ensure `3001/tcp ALLOW` is listed).
- If using a cloud VPS (AWS, GCP, DigitalOcean, etc.), verify that port 3001 is allowed in your cloud provider's **Security Groups / Inbound Rules**.

### 2. Hardware device cannot send data to Port 3000
- Check if Port 3000 is listening: `sudo netstat -tlpn | grep 3000` (or `ss -tulpn | grep 3000`).
- From another machine, test TCP connectivity: `nc -zv <SERVER_IP> 3000` or `telnet <SERVER_IP> 3000`.

### 3. Test simulated data push from a local computer
From your local project folder, run the test script pointing to your Ubuntu server IP:
```bash
node scripts/test_device_push.js <UBUNTU_SERVER_IP>
```
If the Web Dashboard immediately displays the device IP and updates the live posture, the deployment is working properly.

### 4. View Detailed Server Logs
```bash
# View the latest 100 log lines
pm2 logs imu-server --lines 100
```
