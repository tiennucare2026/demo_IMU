# 🛰️ IMU Human Posture & Activity Recognition System

> **Hệ thống giám sát và nhận diện tư thế con người theo thời gian thực qua cảm biến quán tính IMU (Inertial Measurement Unit).**  
> Tích hợp thuật toán xử lý tín hiệu thông minh, hình ảnh minh họa cơ sinh học chuẩn y tế, đồ thị viễn trắc (telemetry), cảnh báo té ngã khẩn cấp và kết nối đa nền tảng phần cứng.

---

## 🌟 Tính Năng Nổi Bật

1. **Minh Họa Tư Thế Y Sinh Trực Quan (Posture Visualizer)**:
   - Bộ hình ảnh minh họa cơ sinh học chuẩn y tế thể hiện rõ trục cột sống, độ cong thắt lưng và góc gập khớp:
     - 🧍 **Đứng thẳng (Standing)**: Cột sống thẳng tự nhiên, trọng tâm phân bố đều hai chân.
     - 🚶 **Đi bộ (Walking)**: Chu kỳ sải bước nhịp nhàng, đánh tay đối xứng.
     - 🪑 **Ngồi (Sitting)**: Đùi và gối vuông góc $90^\circ$, lưng tựa chuẩn công thái học.
     - 🙇 **Cúi người (Bending/Stooping)**: Cột sống uốn gập về phía trước $>35^\circ$ kèm cảnh báo đĩa đệm.
     - ⚠️ **Té ngã (Fall)**: Toàn thân ngã tiếp sàn kèm chuông báo động cứu hộ SOS và đếm ngược 10s.
   - **Mô hình 3D Khối Cảm Biến IMU (PIP)**: Xoay 360° theo các trục X-Y-Z thực tế theo Pitch, Roll, Yaw.

2. **Thuật Toán Xử Lý Tín Hiệu & Phân Loại Tư Thế (IMU Engine)**:
   - Bộ lọc làm mượt tín hiệu thông thấp EMA (Exponential Moving Average, $\alpha = 0.25$).
   - Tách thành phần trọng lực ($g$) và gia tốc động lực học ($SMA / Dynamic Acceleration$).
   - Thuật toán đếm bước chân (Step Counter) tự động tính toán năng lượng tiêu hao (Kcal).
   - Máy trạng thái phát hiện té ngã (Fall Detection FSM) dựa trên ngưỡng va chạm xung động ($>2.5g$) kết hợp tư thế nằm bất động.
   - Cảnh báo công thái học: Nhắc nhở khi cúi lưng quá lâu (>15s) hoặc ngồi bất động quá thời gian khuyến nghị (>45s).

3. **Giao Diện Hiện Đại & Thiết Kế Thích Ứng (Light / Dark Theme)**:
   - **Mặc định nền trắng hiện đại** thanh lịch, phong cách phòng thí nghiệm y sinh (Lab Studio).
   - Hỗ trợ chuyển đổi nhanh sang chế độ **Nền Tối Cyberpunk (Dark Mode)** chỉ với 1 click.
   - Toàn bộ thẻ, thanh trượt, biểu đồ và văn bản tự động chuyển màu tương phản cao.

4. **Hỗ Trợ Đa Dạng Nguồn Dữ Liệu**:
   - 🎮 **Bộ Giả Lập Tích Hợp (Biomechanics Simulator)**: 5 chế độ mẫu có sẵn + các thanh trượt Pitch, Roll, Yaw, Ax, Ay, Az thủ công kèm tạo nhiễu ngẫu nhiên.
   - 📱 **Điện Thoại Di Động Làm Thiết Bị Đeo (DeviceMotion / DeviceOrientation)**: Tận dụng trực tiếp cảm biến con quay hồi chuyển trên smartphone qua WiFi nội bộ.
   - 🔌 **Cáp USB COM (Web Serial API)**: Cắm trực tiếp Arduino, ESP32, STM32 hoặc MPU6050 / BNO055 qua cổng COM trên Chrome/Edge.
   - 📡 **Web Bluetooth (BLE)**: Kết nối không dây với module Bluetooth UART.

5. **Đồ Thị & Chỉ Số Real-time Telemetry (Chart.js)**:
   - Biểu đồ gia tốc 3 trục $A_x, A_y, A_z$ và tổng vector $|A|$.
   - Biểu đồ góc nghiêng cơ thể (Pitch / Roll).
   - Biểu đồ tròn (Doughnut Chart) thống kê thời gian phân bổ từng tư thế.
   - Xuất dữ liệu cảm biến ra file CSV (`imu_posture_log.csv`).

---

## 📁 Cấu Trúc Mã Nguồn (Modular Architecture)

```
IMU/
├── assets/
│   └── postures/               # Bộ ảnh minh họa tư thế y sinh chuẩn
│       ├── standing.jpg
│       ├── walking.jpg
│       ├── sitting.jpg
│       ├── bending.jpg
│       ├── fall.jpg
│       └── lying.jpg
├── css/
│   └── style.css               # Design system & CSS custom properties (Light/Dark tokens)
├── js/
│   ├── constants.js            # Hằng số toàn cục, Enums tư thế & từ điển đa ngữ VI/EN
│   ├── sound-fx.js             # Bộ tổng hợp âm thanh Web Audio API (Click, Bước chân, Còi SOS)
│   ├── theme-manager.js        # Trình quản lý chế độ Sáng / Tối độc lập
│   ├── imu-engine.js           # Bộ xử lý tín hiệu EMA, đếm bước, nhận diện tư thế & phát hiện ngã
│   ├── hardware-connector.js   # Module kết nối đa kênh: Simulator, USB Serial, BLE, Mobile
│   ├── posture-visualizer.js   # Khung hiển thị ảnh minh họa tư thế + Hộp cảm biến 3D PIP (Three.js)
│   ├── telemetry-charts.js     # Trình quản lý biểu đồ viễn trắc gia tốc & góc nghiêng (Chart.js)
│   └── app.js                  # Bộ điều phối trung tâm (Controller)
├── arduino/
│   └── esp32_mpu6050_imu.ino   # Firmware Arduino/ESP32 nạp chip MPU6050 (50Hz CSV stream)
├── index.html                  # Giao diện chính Dashboard Responsive
├── package.json                # Cấu hình dự án & scripts chạy
├── server.js                   # Máy chủ HTTP tĩnh thuần (Node.js built-in, 0 npm install)
└── README.md                   # Tài liệu hướng dẫn
```

---

## 🚀 Hướng Dẫn Chạy Nhanh

Hệ thống chạy trên nền **Pure JavaScript + Node.js thuần**, **không cần cài đặt `npm install`**!

### Cách 1: Khởi động qua Node.js (Khuyên dùng)
Mở terminal tại thư mục dự án và chạy:
```bash
npm start
# hoặc
node server.js
```

Trình duyệt sẽ hiển thị:
- **Trên máy tính**: Mở [http://localhost:3000](http://localhost:3000)
- **Trên điện thoại (cùng mạng WiFi)**: Mở địa chỉ IP được hiển thị trong terminal (ví dụ: `http://192.168.1.xxx:3000`)

### Cách 2: Mở trực tiếp bằng Live Server
Bạn có thể mở trực tiếp file `index.html` bằng tiện ích **Live Server** của VS Code.

---

## 📱 Dùng Điện Thoại Di Động Làm Cảm Biến IMU
1. Mở trình duyệt trên điện thoại (Chrome trên Android hoặc Safari trên iOS), truy cập `http://<IP-máy-tính>:3000`.
2. Bấm nút **"Cảm biến ĐT"** trên giao diện web.
3. Cho phép quyền truy cập Motion & Orientation.
4. Đút điện thoại vào túi áo ngực hoặc túi quần, bước đi, đứng, ngồi hoặc cúi xuống để xem hệ thống phân tích và nhận diện tương ứng!

---

## 🔌 Kết Nối Thiết Bị Thật (ESP32 / Arduino + MPU6050)
1. Nạp file code có sẵn trong thư mục `arduino/esp32_mpu6050_imu.ino` vào bo mạch ESP32 / Arduino.
2. Nối chân I2C MPU6050:
   - `VCC` -> `3.3V`
   - `GND` -> `GND`
   - `SDA` -> `GPIO 21`
   - `SCL` -> `GPIO 22`
3. Cắm cáp USB vào máy tính, mở website trên Chrome / MS Edge, bấm **"Cáp USB COM"**, chọn cổng COM và bấm **Connect**!
