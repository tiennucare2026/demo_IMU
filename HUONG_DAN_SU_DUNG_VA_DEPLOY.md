# 📖 TÀI LIỆU TOÀN DIỆN: HƯỚNG DẪN SỬ DỤNG VÀ DEPLOY HỆ THỐNG IMU

> **Dự án**: IMU Human Posture Recognition & Radiation Telemetry Dashboard  
> **Phiên bản**: 1.2.0 Production  
> **Tài liệu gồm 2 phần lớn**:  
> 1. **Cẩm nang vận hành & sử dụng hệ thống (User Guide)**  
> 2. **Hướng dẫn triển khai chi tiết lên Server Ubuntu (Deployment Guide)**

---

## MỤC LỤC
- [PHẦN I: TỔNG QUAN KIẾN TRÚC HỆ THỐNG](#phần-i-tổng-quan-kiến-trúc-hệ-thống)
- [PHẦN II: GIAO THỨC TRUYỀN THÔNG UURT & BẢNG MÃ HÀNH ĐỘNG](#phần-ii-giao-thức-truyền-thông-uurt--bảng-mã-hành-động)
- [PHẦN III: CÁC TÍNH NĂNG THÔNG MINH NỔI BẬT](#phần-iii-các-tính-năng-thông-minh-nổi-bật)
- [PHẦN IV: HƯỚNG DẪN VẬN HÀNH TRÊN GIAO DIỆN WEB](#phần-iv-hướng-dẫn-vận-hành-trên-giao-diện-web)
- [PHẦN V: HƯỚNG DẪN DEPLOY LÊN SERVER UBUNTU (TỪ A - Z)](#phần-v-hướng-dẫn-deploy-lên-server-ubuntu-từ-a---z)
- [PHẦN VI: KẾT NỐI THIẾT BỊ PHẦN CỨNG (ESP32 / MCU)](#phần-vi-kết-nối-thiết-bị-phần-cứng-esp32--mcu)
- [PHẦN VII: KHẮC PHỤC SỰ CỐ THƯỜNG GẶP (TROUBLESHOOTING)](#phần-vii-khắc-phục-sự-cố-thường-gặp-troubleshooting)

---

# PHẦN I: TỔNG QUAN KIẾN TRÚC HỆ THỐNG

Hệ thống được thiết kế theo kiến trúc **Dual-Port (2 Cổng mạng độc lập)** chạy trên nền Node.js thuần, tối ưu hóa tốc độ và không phụ thuộc framework nặng:

```
+-------------------------------------------------------------------------------+
|                       MÁY CHỦ TRUNG TÂM (SERVER.JS)                          |
+-------------------------------------------------------------------------------+
                                  |
         +------------------------+------------------------+
         |                                                 |
         v                                                 v
+----------------------------------+     +------------------------------------+
|     PORT 3000: SOCKET GATEWAY    |     |      PORT 3001: WEB DASHBOARD      |
+----------------------------------+     +------------------------------------+
| 1. Raw TCP Socket (Port 3000)    |     | 1. HTTP Server phục vụ giao diện   |
| 2. WebSocket ws://:3000/ws/imu   |     |    (HTML, CSS, JS, Assets ảnh)     |
| 3. HTTP REST POST /api/telemetry |     | 2. WebSocket đồng bộ ws://:3001    |
| 4. HTTP GET /api/devices         |     | 3. Tối ưu Responsive PC & Mobile   |
+----------------------------------+     +------------------------------------+
         ^                                                 ^
         | (Truyền gói tin UURT)                           | (Xem Dashboard)
+----------------------------------+             +-------------------+
| THIẾT BỊ NHÚNG (ESP32, MCU, IMU) |             | BÁC SĨ / KỸ SƯ    |
+----------------------------------+             +-------------------+
```

### Cấu trúc mã nguồn dự án:
```
IMU/
├── server.js                  # Máy chủ trung tâm (Gateway Port 3000 & Web Port 3001)
├── package.json               # Cấu hình dự án (Chỉ phụ thuộc thư viện 'ws')
├── index.html                 # Giao diện Web Dashboard chính
├── css/
│   └── style.css              # Tùy biến hiệu ứng Theme, Glow, Animation, Dropdown
├── js/
│   ├── app.js                 # Điều khiển luồng ứng dụng chính, TTL 2 phút, Grace period
│   ├── constants.js           # Định nghĩa 12 tư thế, màu sắc, từ điển song ngữ EN/KO
│   ├── hardware-connector.js  # Bộ kết nối WebSocket / TCP tự động phục hồi
│   ├── imu-engine.js          # Bộ lọc động học IMU & phát hiện té ngã
│   ├── posture-visualizer.js  # Quản lý hình ảnh minh họa cơ sinh học
│   ├── sound-fx.js            # Hiệu ứng âm thanh cảnh báo Audio Synthesizer
│   └── theme-manager.js       # Quản lý giao diện Sáng / Tối
├── assets/
│   ├── logo.png               # Logo dự phòng offline
│   └── postures/              # Bộ ảnh vẽ cơ sinh học độ nét cao (Standing, Bending, Squat...)
└── scripts/
    └── test_device_push.js    # Script kiểm thử đẩy gói tin giả lập TCP / WebSocket
```

---

# PHẦN II: GIAO THỨC TRUYỀN THÔNG UURT & BẢNG MÃ HÀNH ĐỘNG

## 1. Định dạng gói tin UURT chuẩn
Thiết bị phần cứng truyền chuỗi ký tự thô lên server cổng 3000 theo định dạng:
```text
UURT,<độ_dài_json>:{"cps":"%d", "doserate":"%2f", "neutron":"%2f", "calib":[%f,%f,%f], "spc":"%s", "timestamp":%lld, "Action":"%s"}
```

**Ví dụ gói tin thực tế:**
```json
UURT,108:{"cps":"45","doserate":"0.08","neutron":"0.00","calib":[0.0,9.81,0.0],"Action":"SA1","timestamp":1794445633165}
```

## 2. Bảng phân loại 12 tư thế y sinh học (Clinical Actions)

| Mã Action | Tên tư thế chuẩn | Tên Tiếng Hàn | Góc nghiêng (Pitch / Roll) | Ảnh minh họa | Ý nghĩa cơ sinh học |
| :---: | :--- | :--- | :---: | :---: | :--- |
| **SA1** | Standing | 서 있는 상태 | Pitch ~0° | `standing.jpg` | Đứng thẳng tự nhiên, cột sống chuẩn. |
| **SA2** | Standing Steady | 안정 기립 자세 | Pitch ~0° | `standing.jpg` | Giữ nguyên tư thế đứng ổn định. |
| **SA3** | Waist Bent 45° | 허리 45도 구부림 | Pitch ~45° | `waist_bent_45.jpg` | Gập lưng vừa 45°, tăng áp lực đĩa đệm. |
| **SA4** | Waist Bent 90° | 허리 90도 구부림 | Pitch ~88° | `waist_bent_90.jpg` | Cúi gập sâu 90°, tải trọng lưng rất cao. |
| **SA5** | Full Squat | 완전 쪼그려 앉기 | Pitch ~20° | `full_squat.jpg` | Ngồi xổm gập gối tối đa. |
| **SA6** | Deep Squat | 깊은 스쿼트 | Pitch ~25° | `full_squat.jpg` | Tư thế squat sâu. |
| **DA1..DA6** | Tương đương SA1..6 | Đồng bộ SA1..6 | Đồng bộ | Đồng bộ | Các tư thế chu kỳ vận động tương ứng. |
| **ADJUST** | Moving / Adjust | 움직임 / 이동 | Pitch ~5° | `walking.jpg` | Đang di chuyển, bước đi hoặc đổi tư thế. |
| **LEAN_LEFT** | Leaning Left | 왼쪽으로 기울임 | Roll -35° | `lean_left.jpg` | Nghiêng lệch trọng tâm về bên trái. |
| **LEAN_RIGHT**| Leaning Right | 오른쪽으로 기울임 | Roll +35° | `lean_right.jpg` | Nghiêng lệch trọng tâm về bên phải. |
| **LEAN_BACK** | Leaning Back | 뒤로 젖힘 | Pitch -45° | `lean_back.jpg` | Ngửa người quá mức về phía sau. |

> [!NOTE]
> Khi thiết bị gửi một chuỗi hành động lạ nằm ngoài bảng trên: Giao diện sẽ hiển thị vòng xoay **Analyzing Posture...** trên ảnh để người dùng nhận biết thiết bị đang tính toán tư thế.

---

# PHẦN III: CÁC TÍNH NĂNG THÔNG MINH NỔI BẬT

### 1. Quản lý Đa Thiết Bị (Multi-Device Management)
- **Tự động nhận diện IP**: Khi thiết bị kết nối vào cổng 3000, server tự bóc tách IP nguồn và lưu vào danh sách.
- **Mặc định chọn thiết bị đầu tiên**: Tránh màn hình trống khi khởi chạy.
- **Hộp chọn Dropdown `#device-ip-select`**: Người dùng có thể chọn bất kỳ IP nào để theo dõi.
- **Bộ lọc hiển thị độc lập**: Chỉ dữ liệu của IP đang chọn mới hiển thị lên bảng điều khiển; dữ liệu các thiết bị khác vẫn được ghi đầy đủ vào Terminal Log.

### 2. Bộ đệm chống mạng chập chờn 2 giai đoạn (Grace Period 3-5s)
Tránh hiện tượng mất gói tin 1-2 giây làm màn hình chớp tắt báo ngắt kết nối:
1. **Sau 2.5s mất tín hiệu**: Chuyển sang trạng thái **Reconnecting...** (Vàng Amber, ping nhấp nháy), giữ nguyên ảnh và số đo trên màn hình.
2. **Nếu có tín hiệu lại trong 4s tiếp theo**: Tức thì phục hồi về trạng thái Live Xanh.
3. **Nếu sau 4s vẫn mất tín hiệu**: Lúc này mới chính thức bật màn hình đỏ báo Disconnected (Standby).

### 3. Tự động xóa thiết bị sau 2 phút mất kết nối (Auto-Purge 2 Minutes)
- Cứ mỗi 5 giây, tiến trình quét ngầm `cleanupExpiredDevices()` sẽ kiểm tra thời gian `Date.now() - lastSeen` của từng thiết bị.
- Nếu một thiết bị **mất tín hiệu quá 2 phút (120 giây)**:
  - Thiết bị đó bị loại bỏ khỏi hộp chọn `#device-ip-select` để đảm bảo menu chỉ chứa thiết bị đang Live.
  - **Trường hợp hết sạch thiết bị (0 dev)**: Hộp chọn hiển thị thông báo **`No Devices`** (Tiếng Hàn: `연결된 기기 없음`), badge về `0 dev`, và Dashboard chuyển về trạng thái Standby.
  - Khi thiết bị hoạt động trở lại: Tự động thêm lại vào danh sách và kích hoạt lại Dashboard ngay tức thì.

---

# PHẦN IV: HƯỚNG DẪN VẬN HÀNH TRÊN GIAO DIỆN WEB

### 1. Khu vực Header
- **Logo NuCare**: Tối ưu responsive (lớn sắc nét `56px` trên PC, gọn gàng `32px` trên Mobile).
- **Socket IP Badge**: Hiển thị địa chỉ IP và Port của máy chủ (`Socket IP: 172.30.1.41:3000`). Chấm xanh thể hiện kết nối WebSocket tới server ổn định.
- **Nút chuyển đổi ngôn ngữ (EN / KO)**: Chuyển đổi toàn bộ giao diện sang Tiếng Hàn hoặc Tiếng Anh tức thì.

### 2. Thanh Device Socket (UURT)
- Chứa đèn trạng thái kết nối, ô chọn **Device IP** và nhãn giao thức **TCP :3000**.
- Nút **View Log**: Bấm vào để cuộn nhanh xuống màn hình Terminal xem gói tin thô.

### 3. Khung hiển thị tư thế trung tâm
- **Huy hiệu Device Action**: Gộp chung tên tư thế và mã hành động (ví dụ: `Device Action: Standing (SA1)`).
- **Ảnh minh họa chuẩn y sinh**: Chuyển ảnh mượt mà, không giật lag.
- **Standby Overlay**: Tự động bật khi mất kết nối.
- **Analyzing Overlay**: Vòng xoay phân tích khi mã tư thế chưa xác định.

### 4. Bảng Giả Lập Tư Thế (Simulator - Mặc định ẩn)
- Bấm vào thanh **"Device Posture Simulator"** để mở ra.
- Có đầy đủ 8 nút tư thế mẫu (`Standing`, `Waist Bent 45°`, `Waist Bent 90°`, `Full Squat`, `Adjust`, `Lean Left`, `Lean Right`, `Lean Back`).
- Nút **Auto Demo**: Tự động chuyển đổi các tư thế tuần tự mỗi 2.5s để trình diễn tính năng.

### 5. Terminal Nhật Ký Socket (Socket Logs - Mặc định ẩn)
- Hiển thị dòng dữ liệu thô gửi lên máy chủ.
- Hỗ trợ các nút: **Auto-scroll** (Tự cuộn), **Pause / Resume** (Tạm dừng), **Copy Raw** (Sao chép), **Clear Logs** (Xóa log).

---

# PHẦN V: HƯỚNG DẪN DEPLOY LÊN SERVER UBUNTU (TỪ A - Z)

Áp dụng cho **Ubuntu Server 20.04 / 22.04 / 24.04 LTS**.

## BƯỚC 1: Cài đặt Node.js và PM2 trên Ubuntu
Đăng nhập SSH vào server Ubuntu:
```bash
ssh username@<IP_UBUNTU_SERVER>
```

Chạy chuỗi lệnh sau để cập nhật và cài đặt Node.js 20.x LTS:
```bash
# 1. Cập nhật apt
sudo apt update && sudo apt upgrade -y
sudo apt install -y curl wget git ufw

# 2. Cài đặt Node.js 20.x
curl -fsSL https://deb.nodesource.com/setup_20.x | sudo -E bash -
sudo apt install -y nodejs

# 3. Kiểm tra phiên bản
node -v   # Phải >= v18.0.0 (Khuyên dùng v20.x)
npm -v

# 4. Cài đặt PM2 (Process Manager production)
sudo npm install -g pm2
```

---

## BƯỚC 2: Tải mã nguồn dự án lên Server
Tạo thư mục làm việc:
```bash
sudo mkdir -p /var/www/imu-dashboard
sudo chown -R $USER:$USER /var/www/imu-dashboard
cd /var/www/imu-dashboard
```

Đưa mã nguồn lên bằng Git hoặc SCP:
- **Dùng Git:**
  ```bash
  git clone <URL_GIT_CUA_BAN> .
  ```
- **Hoặc copy từ máy tính cá nhân bằng SCP:**
  ```bash
  # Chạy lệnh này từ máy tính của bạn
  scp -r * username@<IP_UBUNTU_SERVER>:/var/www/imu-dashboard/
  ```

Cài đặt thư viện dependencies:
```bash
cd /var/www/imu-dashboard
npm install --omit=dev
```

---

## BƯỚC 3: Cấu hình Firewall (Mở cổng mạng UFW)

> [!WARNING]
> Luôn luôn mở cổng SSH (`22/tcp`) trước khi bật tường lửa để tránh mất quyền điều khiển server qua SSH!

```bash
# Cho phép SSH
sudo ufw allow 22/tcp

# Cho phép cổng Gateway thiết bị phần cứng
sudo ufw allow 3000/tcp

# Cho phép cổng Web Dashboard
sudo ufw allow 3001/tcp

# (Tùy chọn) Cho phép cổng Web tiêu chuẩn nếu dùng Nginx
sudo ufw allow 80/tcp
sudo ufw allow 443/tcp

# Kích hoạt Firewall
sudo ufw enable
sudo ufw status
```

*(Lưu ý: Nếu dùng VPS trên AWS, Google Cloud, DigitalOcean, Azure, Oracle Cloud: Hãy mở thêm Inbound Rule cho Port `3000` và `3001` trên bảng điều khiển Security Group của nhà cung cấp).*

---

## BƯỚC 4: Khởi chạy dịch vụ với PM2 (Chạy 24/7)

Chạy dự án:
```bash
cd /var/www/imu-dashboard
pm2 start server.js --name "imu-server"
```

Cấu hình tự khởi động cùng hệ thống khi reboot server:
```bash
pm2 startup
# Copy và thực thi dòng lệnh sudo do PM2 in ra màn hình
pm2 save
```

**Các lệnh kiểm tra hữu ích:**
```bash
pm2 status                  # Xem trạng thái CPU, Memory
pm2 logs imu-server         # Xem log dữ liệu thiết bị realtime
pm2 restart imu-server      # Khởi động lại khi sửa code
pm2 stop imu-server         # Tắt server
```

---

## BƯỚC 5: (Tùy chọn) Cấu hình Nginx Reverse Proxy & SSL (HTTPS)

Nếu bạn muốn truy cập qua Tên miền (Domain) và cổng 80/443 thay vì phải gõ cổng `:3001`:

1. Cài đặt Nginx:
   ```bash
   sudo apt install -y nginx
   ```
2. Tạo file cấu hình:
   ```bash
   sudo nano /etc/nginx/sites-available/imu
   ```
   Dán nội dung sau vào file (thay `yourdomain.com` bằng domain của bạn):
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
3. Kích hoạt và khởi động lại Nginx:
   ```bash
   sudo ln -sf /etc/nginx/sites-available/imu /etc/nginx/sites-enabled/
   sudo nginx -t
   sudo systemctl restart nginx
   ```
4. Cài SSL Let's Encrypt tự động:
   ```bash
   sudo apt install -y certbot python3-certbot-nginx
   sudo certbot --nginx -d yourdomain.com
   ```

---

# PHẦN VI: KẾT NỐI THIẾT BỊ PHẦN CỨNG (ESP32 / MCU)

Trong code C++ của vi điều khiển ESP32, cấu hình IP máy chủ Ubuntu và cổng 3000:

```cpp
#include <WiFi.h>

const char* ssid = "YOUR_WIFI_SSID";
const char* password = "YOUR_WIFI_PASSWORD";

// Địa chỉ IP của máy chủ Ubuntu và Cổng 3000
const char* serverHost = "172.30.1.41"; // Hoặc IP Public của Server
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
        // Chuỗi dữ liệu UURT mô phỏng
        String packet = "UURT,100:{\"cps\":\"45\",\"doserate\":\"0.08\",\"neutron\":\"0.00\",\"Action\":\"SA1\"}";
        client.println(packet);
        delay(1000); // Gửi gói tin mỗi 1 giây
    }
}
```

---

# PHẦN VII: KHẮC PHỤC SỰ CỐ THƯỜNG GẶP (TROUBLESHOOTING)

### 1. Không mở được Web `http://<IP>:3001` từ trình duyệt
- Kiểm tra xem tiến trình server có đang chạy không: `pm2 status`.
- Kiểm tra firewall trên server: `sudo ufw status`. Cần đảm bảo có dòng `3001/tcp ALLOW`.
- Nếu dùng Cloud VPS (AWS, GCP, DigitalOcean...): Kiểm tra phần **Security Groups / Inbound Rules** trên Web Console của nhà cung cấp đã mở cổng 3001 chưa.

### 2. Thiết bị phần cứng không gửi được dữ liệu tới Cổng 3000
- Kiểm tra cổng 3000 có đang lắng nghe: `sudo netstat -tlpn | grep 3000` (hoặc `ss -tulpn | grep 3000`).
- Từ máy tính khác, gõ lệnh kiểm tra kết nối cổng: `nc -zv <IP_SERVER> 3000` hoặc `telnet <IP_SERVER> 3000`.

### 3. Kiểm thử đẩy dữ liệu giả lập từ máy tính cá nhân
Trong thư mục dự án trên máy tính của bạn, có thể chạy script kiểm thử trỏ trực tiếp đến IP của server Ubuntu:
```bash
node scripts/test_device_push.js <IP_UBUNTU_SERVER>
```
Nếu màn hình Web Dashboard lập tức hiển thị IP thiết bị và tư thế nhảy số, nghĩa là hệ thống đã hoạt động hoàn hảo 100%.

### 4. Xem log chi tiết trên Server
```bash
# Xem 100 dòng log gần nhất
pm2 logs imu-server --lines 100
```
