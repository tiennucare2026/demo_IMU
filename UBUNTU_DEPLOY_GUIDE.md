# HƯỚNG DẪN DEPLOY HỆ THỐNG IMU LÊN SERVER UBUNTU (TỪ A - Z)

Tài liệu này hướng dẫn chi tiết cách triển khai hệ thống **IMU Posture Recognition Dashboard & Hardware Gateway** lên máy chủ Ubuntu (Ubuntu 20.04 / 22.04 / 24.04 LTS).

---

## 1. THÔNG SỐ KIẾN TRÚC MẠNG & CỔNG (PORTS)

| Cổng | Giao thức | Mục đích | Đối tượng sử dụng |
| :--- | :--- | :--- | :--- |
| **3000** | **TCP & WebSocket** | Gateway thu thập dữ liệu thô UURT từ thiết bị phần cứng & API REST | Thiết bị nhúng (ESP32, MCU), Script test, Web client |
| **3001** | **HTTP & WebSocket** | Máy chủ phục vụ giao diện Web Dashboard | Trình duyệt người dùng (PC, Tablet, Mobile) |
| **80 / 443** | **HTTP / HTTPS** | *(Tùy chọn)* Nginx Reverse Proxy nếu dùng tên miền riêng (Domain) | Người dùng cuối |

---

## 2. BƯỚC 1: CẬP NHẬT HỆ ĐIỀU HÀNH VÀ CÀI ĐẶT NODE.JS

Đăng nhập vào server Ubuntu qua SSH:
```bash
ssh username@<IP_UBUNTU_SERVER>
```

Cập nhật hệ thống:
```bash
sudo apt update && sudo apt upgrade -y
sudo apt install -y curl wget git ufw
```

Cài đặt **Node.js LTS (v20 hoặc v22)** thông qua NodeSource:
```bash
# Cài đặt NodeSource repository cho Node.js 20.x LTS
curl -fsSL https://deb.nodesource.com/setup_20.x | sudo -E bash -

# Cài đặt Node.js và npm
sudo apt install -y nodejs

# Kiểm tra phiên bản cài đặt thành công
node -v   # Yêu cầu >= v18.0.0 (khuyên dùng v20.x)
npm -v
```

Cài đặt **PM2** (Trình quản lý tiến trình NodeJS hàng đầu cho môi trường production):
```bash
sudo npm install -g pm2
```

---

## 3. BƯỚC 2: ĐƯA MÃ NGUỒN DỰ ÁN LÊN SERVER

Tạo thư mục chứa dự án (ví dụ: `/var/www/imu-dashboard`):
```bash
sudo mkdir -p /var/www/imu-dashboard
sudo chown -R $USER:$USER /var/www/imu-dashboard
cd /var/www/imu-dashboard
```

### Cách A: Nếu bạn dùng Git (Khuyên dùng)
```bash
git clone <URL_REPO_CUA_BAN> .
```

### Cách B: Sao chép từ máy tính cá nhân lên Server qua SCP
Mở Terminal trên máy tính của bạn (PowerShell hoặc Git Bash):
```bash
# Đứng tại thư mục dự án IMU trên máy tính
scp -r * username@<IP_UBUNTU_SERVER>:/var/www/imu-dashboard/
```

### Cài đặt Dependencies trên Ubuntu:
Tại thư mục `/var/www/imu-dashboard` trên Ubuntu server:
```bash
npm install --omit=dev
```

Kiểm tra cú pháp code đảm bảo không có lỗi:
```bash
node --check server.js
```

---

## 4. BƯỚC 3: MỞ TƯỜNG LỬA (UFW FIREWALL)

Để thiết bị phần cứng và người dùng truy cập được vào server, bạn cần mở các cổng trên tường lửa của Ubuntu:

> [!WARNING]
> Luôn luôn mở cổng SSH (cổng 22) trước khi bật tường lửa để tránh bị khóa truy cập SSH vào server!

```bash
# 1. Cho phép SSH (BẮT BUỘC)
sudo ufw allow 22/tcp

# 2. Cổng 3000 cho Thiết bị phần cứng kết nối (Raw TCP Socket + Gateway)
sudo ufw allow 3000/tcp

# 3. Cổng 3001 cho Web Dashboard
sudo ufw allow 3001/tcp

# 4. (Tùy chọn) Cổng 80 và 443 nếu dùng Web Server Nginx
sudo ufw allow 80/tcp
sudo ufw allow 443/tcp

# Bật tường lửa
sudo ufw enable

# Kiểm tra trạng thái tường lửa
sudo ufw status
```

---

## 5. BƯỚC 4: CHẠY DỰ ÁN VỚI PM2 (TỰ ĐỘNG CHẠY CÙNG SERVER)

PM2 giúp ứng dụng chạy ngầm liên tục 24/7, tự động khởi động lại nếu bị lỗi (crash) và tự khởi động lại khi server bị reboot.

### 1. Khởi chạy ứng dụng:
Tại thư mục `/var/www/imu-dashboard`:
```bash
pm2 start server.js --name "imu-server"
```

### 2. Thiết lập khởi động cùng hệ thống (Auto-start on OS Boot):
```bash
# Lệnh này sẽ tạo ra 1 dòng lệnh sudo env PATH=... bạn hãy copy và chạy dòng đó
pm2 startup

# Lưu lại danh sách tiến trình hiện tại để ghi nhớ sau khi reboot
pm2 save
```

### 3. Các lệnh quản lý PM2 thường dùng:
```bash
pm2 status                  # Xem trạng thái đang chạy, CPU, RAM
pm2 logs imu-server         # Xem log thời gian thực (realtime)
pm2 restart imu-server      # Khởi động lại ứng dụng
pm2 stop imu-server         # Tạm dừng ứng dụng
pm2 reload imu-server       # Tải lại zero-downtime
```

---

## 6. BƯỚC 5 (TÙY CHỌN KHUYÊN DÙNG): CẤU HÌNH NGINX REVERSE PROXY & SSL (HTTPS)

Nếu bạn muốn truy cập qua tên miền (Domain) trên cổng 80/443 thay vì phải gõ `:3001`:

### 1. Cài đặt Nginx:
```bash
sudo apt install -y nginx
```

### 2. Tạo file cấu hình Nginx:
```bash
sudo nano /etc/nginx/sites-available/imu
```

Dán nội dung cấu hình sau vào file (thay `yourdomain.com` bằng domain hoặc IP của bạn):
```nginx
server {
    listen 80;
    server_name yourdomain.com; # Hoặc điền IP server nếu không có domain

    # Giao diện Web Dashboard
    location / {
        proxy_pass http://127.0.0.1:3001;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    }

    # Hỗ trợ kết nối WebSocket thời gian thực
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

    # API Telemetry & Device Query
    location /api/ {
        proxy_pass http://127.0.0.1:3000;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
    }
}
```

### 3. Kích hoạt cấu hình và khởi động lại Nginx:
```bash
sudo ln -sf /etc/nginx/sites-available/imu /etc/nginx/sites-enabled/
sudo nginx -t
sudo systemctl restart nginx
```

### 4. Cài đặt chứng chỉ SSL miễn phí (HTTPS) với Certbot:
*(Yêu cầu đã trỏ Domain về IP Server)*
```bash
sudo apt install -y certbot python3-certbot-nginx
sudo certbot --nginx -d yourdomain.com
```

---

## 7. BƯỚC 6: KIỂM THỬ HỆ THỐNG TRÊN UBUNTU

### 1. Kiểm tra Web Dashboard
- Mở trình duyệt trên máy tính/điện thoại:
  - Nếu không dùng Nginx: `http://<IP_UBUNTU_SERVER>:3001`
  - Nếu đã cấu hình Nginx: `http://<IP_UBUNTU_SERVER>` hoặc `https://yourdomain.com`
- Kiểm tra góc trên Header: `Socket IP:` phải hiển thị chính xác IP Server của bạn với chấm xanh.

### 2. Kiểm tra API danh sách thiết bị
Trên terminal Ubuntu hoặc máy tính:
```bash
curl http://localhost:3000/api/devices
# Kết quả mong đợi: {"devices":[],"count":0,"time":...}
```

### 3. Kiểm thử đẩy gói tin giả lập lên Server
Bạn có thể chạy script kiểm thử có sẵn để kiểm tra dữ liệu bắn lên cổng 3000:
```bash
# Chạy script test TCP từ chính server hoặc từ máy tính cá nhân
node scripts/test_device_push.js localhost
```
Sau khi chạy, giao diện Web Dashboard sẽ lập tức hiển thị:
- Thiết bị IP được nhận diện trong ô ListBox `Device IP`.
- Tư thế chuyển sang Live màu xanh.
- Các chỉ số CPS, Doserate, Neutron nhảy số thực tế.

---

## 8. CẤU HÌNH THIẾT BỊ PHẦN CỨNG (ESP32 / MCU)

Trong mã nguồn vi điều khiển ESP32 / Arduino của bạn, cấu hình địa chỉ IP máy chủ Ubuntu:
```cpp
const char* serverHost = "<IP_UBUNTU_SERVER>"; // Địa chỉ IP máy chủ Ubuntu
const uint16_t serverPort = 3000;              // Cổng TCP Socket

WiFiClient client;
if (client.connect(serverHost, serverPort)) {
    // Bắn chuỗi định dạng UURT tiêu chuẩn
    client.print("UURT,100:{\"cps\":\"45\",\"doserate\":\"0.08\",\"neutron\":\"0.00\",\"Action\":\"SA1\"}");
}
```

---

## 9. KHẮC PHỤC SỰ CỐ THƯỜNG GẶP (TROUBLESHOOTING)

1. **Không mở được Web `http://<IP>:3001` từ ngoài internet:**
   - Kiểm tra xem firewall server đã mở cổng chưa: `sudo ufw status`.
   - Nếu dùng VPS trên các nhà cung cấp đám mây (AWS EC2, Google Cloud, DigitalOcean, Azure, Linode): hãy vào mục **Security Groups / Firewall** trên trang quản trị Web của nhà cung cấp để mở Inbound Rule cho cổng `3000` và `3001` (TCP).
2. **Thiết bị ESP32 không kết nối được tới cổng 3000:**
   - Dùng lệnh `nc -zv <IP_SERVER> 3000` hoặc `telnet <IP_SERVER> 3000` từ máy tính khác trong mạng để kiểm tra kết nối tới cổng 3000.
3. **Xem log trực tiếp khi thiết bị gửi tin:**
   - Chạy: `pm2 logs imu-server --lines 100` để xem chi tiết từng byte dữ liệu thô gửi lên.
