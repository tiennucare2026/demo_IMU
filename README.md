# 🛰️ IMU Real-time Human Posture Recognition & UURT Telemetry System

> **Real-time human posture recognition and telemetry monitoring system powered by wearable IMU inertial sensors.**  
> Features a multi-protocol hardware gateway (Port 3000 Raw TCP / WebSocket / HTTP REST), an intuitive Web Dashboard (Port 3001), multi-device management, anti-flicker graceful reconnection, and bilingual EN/KO support.

---

## 📌 Detailed Documentation
- 📘 **Comprehensive Guide (Usage & Ubuntu Deployment A–Z)**: [HUONG_DAN_SU_DUNG_VA_DEPLOY.md](HUONG_DAN_SU_DUNG_VA_DEPLOY.md)
- 👉 **Complete User Guide**: [USER_GUIDE.md](USER_GUIDE.md)
- 👉 **In-Depth Ubuntu Server Deployment Guide**: [UBUNTU_DEPLOY_GUIDE.md](UBUNTU_DEPLOY_GUIDE.md)

---

## 🚀 Quick Start

### 1. Start the Server (Pure Node.js, minimal dependencies)
```bash
# Open the project directory
cd D:\TienNV\web\demo\IMU

# Start the server
node server.js
```

### 2. Access the Web Dashboard
- **Local computer**: [http://localhost:3001](http://localhost:3001)
- **Phone / Tablet on the same LAN**: `http://<Server_IP>:3001` (e.g. `http://172.30.1.41:3001`)

### 3. Connect Hardware Devices to Port 3000
- **Raw TCP Socket**: `<Server_IP>:3000` (for ESP32, SIMCom, C++ streaming raw `UURT,len:{...}` packets)
- **WebSocket Gateway**: `ws://<Server_IP>:3000/ws/imu`
- **HTTP POST API**: `POST http://<Server_IP>:3000/api/telemetry`
- **REST API to query connected devices**: `GET http://<Server_IP>:3000/api/devices`

---

## 🌟 Key Features

1. **Dedicated Dual-Port Architecture (Ports 3000 & 3001)**:
   - **Port 3000**: Dedicated hardware telemetry gateway with a high-speed UURT packet parser supporting multiple protocols (Raw TCP, WebSocket, HTTP POST).
   - **Port 3001**: Real-time Web Dashboard UI for monitoring live worker postures and radiation telemetry.
2. **Biomechanical Posture Recognition (IMU Research)**:
   - Automatically maps recognized action codes (`SA1`..`SA6`, `DA1`..`DA6`, `ADJUST`, `LEAN_LEFT`, `LEAN_RIGHT`, `LEAN_BACK`) to clear biomechanical visualizations highlighting spine alignment and lumbar flexion.
3. **Multi-Device Management**:
   - The server automatically detects each device's source IP address upon packet arrival.
   - A `Device IP` dropdown selector lets users choose which device to monitor.
   - Automatically selects the first connected device by default.
4. **2-Stage Graceful Reconnection Buffer (Grace Period)**:
   - When Wi-Fi is weak or signal drops briefly: transitions to an amber `Reconnecting...` state while preserving the current posture visual and metrics to prevent jarring flicker.
   - When signal returns: immediately restores the green LIVE status.
   - When silence persists past the grace period: transitions to the red `Disconnected` (Standby) state.
5. **International UI & Bilingual EN / KO Support**:
   - Clean, high-contrast Light Mode design optimized for both desktop and mobile screens.
   - Instant language switching between **English (Default)** and **Korean (KO)**.
6. **Real-Time Socket Logs**:
   - Dark terminal viewer displaying incoming raw socket streams with Toggle View, Auto-Scroll, Pause/Resume, Copy Raw, and Clear Logs controls.
7. **Posture Simulator**:
   - Collapsed by default; lets users trigger preset postures manually or run Auto Demo mode for testing without hardware.

---

## 📁 Source Code Structure

```
IMU/
├── assets/
│   └── postures/               # Biomechanical posture reference illustrations
│       ├── standing.jpg
│       ├── waist_bent_45.jpg
│       ├── waist_bent_90.jpg
│       ├── full_squat.jpg
│       ├── adjust.jpg
│       ├── lean_left.jpg
│       ├── lean_right.jpg
│       └── lean_back.jpg
├── css/
│   └── style.css               # CSS Design System stylesheet
├── js/
│   ├── constants.js            # Posture configs, action mappings & EN/KO dictionaries
│   ├── sound-fx.js             # Web Audio API sound feedback synthesizer
│   ├── theme-manager.js        # Light theme manager
│   ├── imu-engine.js           # EMA filter, tilt estimation & motion algorithms
│   ├── hardware-connector.js   # WebSocket client & sensor data stream connector
│   ├── posture-visualizer.js   # Real-time 2D SVG skeletal posture animation engine
│   └── app.js                  # Main Dashboard orchestrator (multi-device, 2-stage watchdog)
├── arduino/
│   ├── esp32_uurt_device.ino   # ESP32 firmware pushing UURT packets to Port 3000
│   └── esp32_mpu6050_imu.ino   # ESP32 firmware reading MPU6050 IMU sensor
├── index.html                  # Web Dashboard HTML page
├── server.js                   # Port 3000 Telemetry Gateway & Port 3001 Web Server
├── USER_GUIDE.md               # Detailed user manual
└── README.md                   # Project overview
```

---
*IMU Posture Recognition System — Ready for workplace safety and biomechanical monitoring.*
