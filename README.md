# 🛰️ IMU Real-time Human Posture Recognition & UURT Telemetry System

> **Hệ thống giám sát viễn trắc và nhận diện tư thế người làm việc theo thời gian thực dựa trên cảm biến quán tính IMU.**  
> Tích hợp máy chủ đa giao thức (Port 3000 Raw TCP / WebSocket / HTTP REST), Web Dashboard trực quan (Port 3001), quản lý đa thiết bị, cơ chế chống ngắt kết nối ảo và hỗ trợ song ngữ EN/KO.

---

## 📌 Tài Liệu Hướng Dẫn Chi Tiết
- 📘 **Cẩm nang Toàn diện (Sử dụng & Deploy Ubuntu từ A-Z)**: [HUONG_DAN_SU_DUNG_VA_DEPLOY.md](file:///D:/TienNV/web/demo/IMU/HUONG_DAN_SU_DUNG_VA_DEPLOY.md)
- 👉 **Hướng dẫn sử dụng đầy đủ**: [USER_GUIDE.md](file:///D:/TienNV/web/demo/IMU/USER_GUIDE.md)
- 👉 **Hướng dẫn Deploy Server Ubuntu chuyên sâu**: [UBUNTU_DEPLOY_GUIDE.md](file:///D:/TienNV/web/demo/IMU/UBUNTU_DEPLOY_GUIDE.md)

---

## 🚀 Khởi Động Nhanh

### 1. Khởi động Server (Node.js thuần, 0 dependency phức tạp)
```bash
# Mở thư mục dự án
cd D:\TienNV\web\demo\IMU

# Khởi động máy chủ
node server.js
```

### 2. Truy cập Web Dashboard
- **Máy tính cục bộ**: [http://localhost:3001](http://localhost:3001)
- **Điện thoại / Máy tính bảng cùng mạng LAN**: `http://<IP_Server>:3001` (ví dụ: `http://172.30.1.41:3001`)

### 3. Thiết bị phần cứng kết nối vào Cổng 3000
- **Raw TCP Socket**: `<IP_Server>:3000` (dành cho ESP32, SIMCom, C++ stream gói tin thô `UURT,len:{...}`)
- **WebSocket Gateway**: `ws://<IP_Server>:3000/ws/imu`
- **HTTP POST API**: `POST http://<IP_Server>:3000/api/telemetry`
- **REST API tra cứu thiết bị**: `GET http://<IP_Server>:3000/api/devices`

---

## 🌟 Tính Năng Chính

1. **Kiến Trúc Tách Biệt Cổng 3000 & 3001**:
   - **Port 3000**: Cổng Gateway chuyên biệt thu nhận dữ liệu phần cứng với bộ phân tích gói tin UURT tốc độ cao, hỗ trợ đa giao thức (Raw TCP, WebSocket, HTTP POST).
   - **Port 3001**: Màn hình Web Dashboard phục vụ người dùng theo dõi theo thời gian thực.
2. **Nhận Diện 12 Tư Thế Chuẩn Y Sinh (IMU Research)**:
   - Tự động phân loại các mã hành động: `SA1`..`SA6`, `DA1`..`DA6`, `ADJUST`, `LEAN_LEFT`, `LEAN_RIGHT`, `LEAN_BACK` thành các hình ảnh minh họa cơ sinh học rõ nét thể hiện trục cột sống và độ gập thắt lưng.
3. **Quản Lý Đa Thiết Bị (Multi-Device Management)**:
   - Server tự động phát hiện IP của từng thiết bị gửi gói tin.
   - Thanh chọn `Device IP` dạng dropdown cho phép chọn thiết bị muốn xem dữ liệu.
   - Tự động chọn thiết bị kết nối đầu tiên làm mặc định.
4. **Cơ Chế Đệm 2 Giai Đoạn Chống Chập Chờn Mạng (3-5s Grace Period)**:
   - Khi mạng Wi-Fi yếu hoặc mất tín hiệu tạm thời: Chuyển sang trạng thái Loading màu vàng `Reconnecting...` trong 4s, giữ nguyên ảnh và chỉ số trên màn hình để tránh chớp tắt khó chịu.
   - Khi có tín hiệu lại: Tự động khôi phục Live Xanh lập tức.
   - Khi sau 4s hoàn toàn im lặng: Chuyển sang trạng thái Mất kết nối màu Đỏ (`Disconnected`).
5. **Giao Diện Chuẩn Quốc Tế & Song Ngữ EN / KO**:
   - Thiết kế nền sáng hiện đại, độ tương phản cao, tối ưu cho cả desktop lẫn thiết bị di động.
   - Chuyển đổi ngôn ngữ tức thì giữa **English (Mặc định)** và **Tiếng Hàn (KO)**.
6. **Nhật Ký Dữ Liệu Socket (Real-time Socket Logs)**:
   - Terminal màu tối hiển thị dòng dữ liệu thô, có nút Bật/Tắt xem log, Tự động cuộn, Tạm dừng, Sao chép dữ liệu thô.
7. **Bộ Giả Lập Tư Thế (Simulator)**:
   - Mặc định ẩn gọn gàng, cho phép kích hoạt nhanh các tư thế mẫu và chế độ tự động chạy demo để kiểm thử.

---

## 📁 Cấu Trúc Mã Nguồn

```
IMU/
├── assets/
│   └── postures/           # Bộ hình ảnh minh họa tư thế y sinh chuẩn
│       ├── standing.jpg
│       ├── waist_bent_45.jpg
│       ├── waist_bent_90.jpg
│       ├── full_squat.jpg
│       ├── adjust.jpg
│       ├── lean_left.jpg
│       ├── lean_right.jpg
│       └── lean_back.jpg
├── css/
│   └── style.css           # Bảng phong cách CSS Design System
├── js/
│   ├── constants.js        # Cấu hình tư thế, quy tắc ánh xạ & từ điển EN/KO
│   ├── sound-fx.js         # Âm thanh phản hồi Web Audio API
│   ├── theme-manager.js    # Quản lý giao diện sáng
│   ├── imu-engine.js       # Bộ lọc EMA, xử lý góc nghiêng & thuật toán chuyển động
│   ├── hardware-connector.js # Kết nối WebSocket & quản lý luồng dữ liệu
│   ├── posture-visualizer.js # Bộ cập nhật hình ảnh minh họa tư thế
│   └── app.js              # Bộ điều phối chính Dashboard (Multi-device, 2-stage watchdog)
├── arduino/
│   ├── esp32_uurt_device.ino   # Firmware ESP32 kết nối Cổng 3000 bắn gói tin UURT
│   └── esp32_mpu6050_imu.ino   # Firmware ESP32 đọc cảm biến MPU6050
├── index.html              # Màn hình Dashboard HTML
├── server.js               # Máy chủ Gateway Cổng 3000 & Web Dashboard Cổng 3001
├── USER_GUIDE.md           # Sách hướng dẫn sử dụng chi tiết
└── README.md               # Tài liệu tóm tắt dự án
```

---
*IMU Posture Recognition System - Sẵn sàng cho môi trường giám sát an toàn lao động và y sinh học.*
