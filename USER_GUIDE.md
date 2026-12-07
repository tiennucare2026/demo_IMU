# 📖 USER GUIDE: IMU POSTURE MONITORING & SOCKET GATEWAY SYSTEM
*(IMU Real-time Human Posture Recognition & Telemetry System)*

---

## 📌 TABLE OF CONTENTS
1. [System Overview](#1-system-overview)
2. [Network Architecture & Ports](#2-network-architecture--ports)
3. [Socket Packet Format (UURT Protocol)](#3-socket-packet-format-uurt-protocol)
4. [Standard Biomechanical Action Classification Table](#4-standard-biomechanical-action-classification-table)
5. [Multi-Device Management](#5-multi-device-management)
6. [2-Stage Graceful Reconnecting Mechanism](#6-2-stage-graceful-reconnecting-mechanism)
7. [Web Dashboard Interface Guide](#7-web-dashboard-interface-guide)
8. [Startup & Hardware Testing Guide](#8-startup--hardware-testing-guide)

---

## 1. SYSTEM OVERVIEW

The **IMU Posture Recognition Dashboard** is a real-time telemetry ingestion and human posture recognition platform powered by wearable IMU inertial sensors.

Engineered to industrial and biomechanical standards:
- **Real-time**: Processes continuous data streams with sub-20ms latency.
- **Clear Visualization**: High-clarity biomechanical visualization clearly illustrating spine alignment and body tilt angles.
- **High Reliability**: Noise filtering, anti-flicker graceful reconnection buffering for unstable Wi-Fi, and clear red alerts upon signal loss.
- **International UI**: Clean modern Light Mode with bilingual **English (EN - Default)** and **Korean (KO)** support.

---

## 2. NETWORK ARCHITECTURE & PORTS

The system cleanly separates the hardware ingestion port from the end-user dashboard port:

```
+-------------------------------------------------------------------------+
|                           SERVER (SERVER.JS)                            |
+-------------------------------------------------------------------------+
       |                                                    |
       v                                                    v
[PORT 3000: SOCKET GATEWAY]                         [PORT 3001: WEB DASHBOARD]
- Raw TCP Socket (C++, ESP32, SIMCom)                - HTTP Web Server
- WebSocket (ws://<IP>:3000/ws/imu)                  - HTML/JS Dashboard UI
- REST API POST (/api/telemetry)                     - LiveReload UI Sync
- REST API GET (/api/devices)
       ^
       | Pushes telemetry
+---------------------------------------+
| WEARABLE SENSOR DEVICE                |
| (ESP32, IMU Sensor, MPU6050...)       |
+---------------------------------------+
```

### Port Details:
| Port | Protocol | Access URL / Address | Purpose |
| :--- | :--- | :--- | :--- |
| **3000** | **Raw TCP Socket** | `<Server_IP>:3000` | Embedded devices streaming raw TCP telemetry packets |
| **3000** | **WebSocket** | `ws://<Server_IP>:3000/ws/imu` | Bidirectional WebSocket telemetry connection |
| **3000** | **HTTP POST** | `http://<Server_IP>:3000/api/telemetry` | HTTP fallback endpoint for pushing telemetry packets |
| **3000** | **HTTP GET** | `http://<Server_IP>:3000/api/devices` | Retrieve the list of currently connected device IPs |
| **3001** | **HTTP Web** | `http://localhost:3001` or `http://<Server_IP>:3001` | Web Dashboard UI for PC, tablets, and mobile browsers |

---

## 3. SOCKET PACKET FORMAT (UURT PROTOCOL)

Hardware devices transmit data to Port 3000 using the standard UURT packet format:

### 3.1. Packet Structure:
```text
UURT,<json_length>:{"cps":"%d", "doserate":"%f", "neutron":"%f", "calib":[%f,%f,%f], "spc":"%s", "timestamp":%lld, "Action": "%s"}
```

*Note: The `UURT,<length>:` prefix is optional. The server automatically parses both UURT-prefixed packets and raw JSON objects `{...}`.*

### 3.2. Field Reference:
| Field | Type | Example | Description |
| :--- | :--- | :--- | :--- |
| `Action` | `String` | `"SA1"`, `"SA3"` | **Device posture / action code** (see Section 4) |
| `cps` | `String / Number` | `"48"` | Radiation pulse count per second (Counts Per Second) |
| `doserate` | `String / Number` | `"0.0885"` | Real-time radiation dose rate ($\mu Sv/h$) |
| `neutron` | `String / Number` | `"0.0000"` | Measured neutron flux rate (cps) |
| `calib` | `Array [3]` | `[0.0, 9.81, 0.0]` | 3-axis acceleration $A_x, A_y, A_z$ ($m/s^2$) |
| `spc` | `String` | `"0,0,0,1,0..."` | 1024-channel energy spectrum string (auto-truncated in logs) |
| `timestamp` | `Integer` | `1794373603308` | Packet timestamp (Unix milliseconds) |

### 3.3. Complete Sample Packet:
```json
UURT,5287:{"cps":"48", "acqTime":"1.00", "doserate":"0.088227", "neutron":"0.000000", "calib":[0.00, 9.81, 0.00], "spc":"0,0,0,0,0,0", "timestamp":1794373603308, "Action": "SA1"}
```

---

## 4. STANDARD BIOMECHANICAL ACTION CLASSIFICATION TABLE

Based on ergonomic biomechanics research (`IMU_Research.pptx`), the system automatically maps incoming `Action` codes into core posture categories:

| No. | Recognized Action Codes | English Name (EN) | Korean Name (KO) | Posture Category | Biomechanical Description |
| :-: | :--- | :--- | :--- | :--- | :--- |
| **1** | `SA1`, `SA2`, `DA1`, `DA4`, `STANDING` | Standing | 서 있는 상태 | **Standing Upright** | Natural upright spine, stable center of gravity |
| **2** | `SA3`, `DA2`, `DA5`, `WAIST_BENT_45` | Waist Bent 45° | 허리 45도 구부림 | **Waist Bent 45°** | Moderate lumbar flexion, elevated lower-back load |
| **3** | `SA4`, `WAIST_BENT_90` | Waist Bent 90° | 허리 90도 구부림 | **Waist Bent 90°** | Deep forward bend, peak lumbar disc compression |
| **4** | `SA5`, `SA6`, `DA3`, `DA6`, `FULL_SQUAT` | Full Squat | 완전히 앉기 (스쿼트) | **Full Squat** | Lowered center of gravity, deep knee flexion |
| **5** | `ADJUST`, `WALKING` | Adjusting / Moving | 자세 조정 / 이동 중 | **Moving / Adjusting** | Dynamic gait or posture transition |
| **6** | `LEAN_LEFT`, `LEAN_BACK_LEFT` | Leaning Left | 왼쪽으로 기울임 | **Leaning Left** | Center of gravity shifted left, lateral spinal bend |
| **7** | `LEAN_RIGHT`, `LEAN_BACK_RIGHT` | Leaning Right | 오른쪽으로 기울임 | **Leaning Right** | Center of gravity shifted right, lateral spinal bend |
| **8** | `LEAN_BACK` | Leaning Back | 뒤로 기울임 | **Leaning Back** | Upper torso tilted backward past neutral axis |

---

## 5. MULTI-DEVICE MANAGEMENT

The system supports multiple devices connected to the socket server simultaneously with automatic cleanup for inactive devices:

1. **Automatic IP Detection**: As soon as a device transmits data, the server extracts its source IP address and registers it in the active device pool.
2. **Auto-Select First Device**: On startup, the first device to connect is selected automatically by default.
3. **`Device IP` Dropdown Selector**:
   - Located in the **DEVICE SOCKET (UURT)** bar.
   - Click to view and switch among all currently active device IPs.
   - The adjacent badge displays the connected device count (e.g., `1 dev` or `2 dev`).
4. **2-Minute Auto-Purge for Disconnected Devices**:
   - If a device remains inactive/disconnected for more than **2 minutes (120 seconds)**, the dashboard automatically removes its IP from `#device-ip-select`.
   - Purpose: Ensures the dropdown always reflects genuinely **LIVE** devices.
   - When 0 devices remain: the selector automatically displays **`No Devices`** (Korean: `연결된 기기 없음`), resets the badge to `0 dev`, and switches the Dashboard to Standby.
   - When a device resumes streaming: it is re-added automatically without requiring a page refresh.
5. **Independent Per-Device Filtering**:
   - Selecting a device IP updates the main view exclusively with that device's telemetry (Posture, CPS, Doserate, Neutron, Action).
   - Packets from other connected devices continue to be recorded in the **Socket Logs** without overwriting the active display.

---

## 6. 2-STAGE GRACEFUL RECONNECTING MECHANISM

Designed to prevent brief Wi-Fi drops from triggering false disconnect alerts:

```
[NORMAL: GREEN LIVE]
          |
          v (No packet received within heartbeat timeout)
[STAGE 1: RECONNECTING GRACE PERIOD (AMBER LOADING)]
  - Device Action badge: "Reconnecting..." (Amber with pulsing beacon)
  - Confidence pill: "Signal Weak"
  - Preserves current posture visual & metrics without flickering
          |
          +---> (Packet arrives within grace window) ---> [INSTANT RECOVERY: GREEN LIVE]
          |
          +---> (Grace period expires in silence) ------> [STAGE 2: DISCONNECTED: RED]
                                                           - All status icons & indicators turn RED
                                                           - Displays Standby overlay
```

---

## 7. WEB DASHBOARD INTERFACE GUIDE

### 7.1. Header Bar
- **Logo & Title**: IMU Posture Recognition System branding.
- **Socket IP Badge**: Displays the server's Socket IP and Port (e.g., `Socket IP: 172.30.1.41:3000`). A green dot indicates an active WebSocket connection to the server; a red dot indicates a lost connection.
- **Language Switcher (EN / KO)**: Click `KO` to switch the entire interface to Korean; click `EN` to switch back to English.

### 7.2. DEVICE SOCKET (UURT) Bar
- **Connection Indicator**: Shows live telemetry reception status (`Live`, `Reconnecting`, `Disconnected`).
- **Device IP Selector**: Dropdown menu for selecting the device to monitor.
- **Protocol**: Displays the active protocol and port (`TCP :3000`).
- **"View Log" Button**: Scrolls directly down to and opens the live socket log viewer.

### 7.3. Top Metric Summary Cards
- **Current Posture**: Currently recognized posture label along with its confidence score (`Confidence: 99%`).
- **CPS**: Radiation counts per second.
- **Doserate**: Real-time radiation dose rate ($\mu Sv/h$).
- **Neutron**: Real-time neutron flux rate (cps).

### 7.4. Central Posture Visualization Card
- **Card Header**: Includes the unified **Device Action** badge showing both posture name and action code (e.g., `Device Action: Standing Upright (SA1)`), plus a **Show Detail** toggle for biomechanical protractor and spine angle overlays.
- **Posture Stage**: Real-time 2D skeletal worker visualization with smooth low-latency transitions.
- **Standby Overlay**: Appears automatically when the device is disconnected.
- **Analyzing Overlay**: Displays a loading indicator when the device sends an unrecognized action code continuously.

### 7.5. Device Posture Simulator (Collapsed by Default)
- Click the **"Device Posture Simulator"** header bar to expand.
- Includes preset buttons (`Standing`, `Waist Bent 45°`, `Waist Bent 90°`, `Full Squat`, `Lean Left`, `Lean Right`, `Lean Back`) for testing the UI without physical hardware.
- **Auto Demo** button: Automatically cycles through posture presets every 2.5 seconds.

### 7.6. Real-Time Socket Telemetry Logs (Collapsed by Default)
- Click the **"REAL-TIME SOCKET TELEMETRY LOGS"** header bar or the **View Log** button on the UURT bar to open.
- **Dark Terminal View**: Streams incoming raw packets received on Port 3000 with timestamps and metrics.
- Controls: **Auto-scroll**, **Pause / Resume**, **Copy Raw** (copies the latest raw packet), and **Clear Logs**.

---

## 8. STARTUP & HARDWARE TESTING GUIDE

### 8.1. Starting the Server:
Requires **Node.js** (v16 or higher):
```bash
# Open the project directory
cd D:\TienNV\web\demo\IMU

# Start the server
node server.js
```

Once running, the terminal outputs:
```text
=======================================================
🚀 IMU Human Posture Recognition & UURT Gateway
=======================================================
👉 Web Dashboard:     http://localhost:3001 (or http://localhost:3000)
📱 LAN Mobile:        http://172.30.1.41:3001
-------------------------------------------------------
🔌 DEVICE TELEMETRY ENDPOINTS (PORT 3000):
   + WebSocket:       ws://172.30.1.41:3000/ws/imu
   + Raw TCP Socket:  172.30.1.41:3000
   + HTTP REST API:   POST http://172.30.1.41:3000/api/telemetry
=======================================================
```

### 8.2. Opening the Dashboard:
- **On the local computer**: Open Chrome/Edge and navigate to `http://localhost:3001`.
- **On a tablet / phone on the same LAN**: Navigate to `http://172.30.1.41:3001`.

### 8.3. Quick Telemetry Tests:

#### Method 1: Push via Raw TCP Socket (Simulating a real device)
Run the following PowerShell snippet:
```powershell
$client = New-Object System.Net.Sockets.TcpClient("127.0.0.1", 3000)
$stream = $client.GetStream()
$writer = New-Object System.IO.StreamWriter($stream)
$writer.WriteLine('UURT,120:{"cps":"55", "doserate":"0.095", "neutron":"0.00", "Action":"SA3", "calib":[0.0, 7.0, 7.0]}')
$writer.Flush()
$client.Close()
```

#### Method 2: Push via cURL (HTTP REST)
```bash
curl -X POST http://localhost:3000/api/telemetry \
     -H "Content-Type: application/json" \
     -d '{"cps":"52", "doserate":"0.089", "neutron":"0.00", "Action":"SA4"}'
```

#### Method 3: Query Connected Devices
```bash
curl http://localhost:3000/api/devices
# Expected output: {"devices":["172.30.1.53"],"count":1,"time":1794373603308}
```

---
*Documentation synchronized with the IMU Dashboard project source code.*
