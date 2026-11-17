# 📖 HƯỚNG DẪN SỬ DỤNG HỆ THỐNG GIÁM SÁT TƯ THẾ IMU & SOCKET GATEWAY
*(IMU Real-time Human Posture Recognition & Telemetry System)*

---

## 📌 MỤC LỤC
1. [Giới Thiệu Tổng Quan](#1-giới-thiệu-tổng-quan)
2. [Kiến Trúc Mạng & Cổng Kết Nối](#2-kiến-trúc-mạng--cổng-kết-nối)
3. [Định Dạng Gói Tin Dữ Liệu Socket (UURT Protocol)](#3-định-dạng-gói-tin-dữ-liệu-socket-uurt-protocol)
4. [Bảng Phân Loại 12 Mã Tư Thế Chuẩn (Biomechanics Actions)](#4-bảng-phân-loại-12-mã-tư-thế-chuẩn-biomechanics-actions)
5. [Tính Năng Đa Thiết Bị (Multi-Device Management)](#5-tính-năng-đa-thiết-bị-multi-device-management)
6. [Cơ Chế Đệm 2 Giai Đoạn Khi Mạng Yếu (Graceful Reconnecting)](#6-cơ-chế-đệm-2-giai-đoạn-khi-mạng-yếu-graceful-reconnecting)
7. [Hướng Dẫn Thao Tác Trên Giao Diện Web Dashboard](#7-hướng-dẫn-thao-tác-trên-giao-diện-web-dashboard)
8. [Hướng Dẫn Khởi Động & Kiểm Thử Phần Cứng](#8-hướng-dẫn-khởi-động--kiểm-thử-phần-cứng)

---

## 1. GIỚI THIỆU TỔNG QUAN

Hệ thống **IMU Posture Recognition Dashboard** là nền tảng thu thập dữ liệu viễn trắc (Telemetry) và nhận diện tư thế người làm việc theo thời gian thực dựa trên cảm biến quán tính IMU đeo trên người.

Hệ thống được thiết kế theo tiêu chuẩn công nghiệp và y sinh:
- **Thời gian thực (Real-time)**: Xử lý dòng dữ liệu liên tục với độ trễ dưới 20ms.
- **Minh họa trực quan**: Sử dụng bộ hình ảnh minh họa cơ sinh học phân giải cao, thể hiện rõ trục cột sống và góc nghiêng cơ thể.
- **Độ tin cậy cao**: Tự động lọc nhiễu, cơ chế đệm chống ngắt kết nối ảo khi sóng Wi-Fi yếu, cảnh báo đỏ khi mất tín hiệu.
- **Giao diện chuẩn quốc tế**: Nền sáng hiện đại (Light Mode), hỗ trợ song ngữ **Tiếng Anh (EN - Mặc định)** và **Tiếng Hàn (KO)**.

---

## 2. KIẾN TRÚC MẠNG & CỔNG KẾT NỐI

Hệ thống phân tách rõ ràng giữa cổng tiếp nhận phần cứng và cổng phục vụ người dùng:

```
+-------------------------------------------------------------------------+
|                          MÁY CHỦ (SERVER.JS)                            |
+-------------------------------------------------------------------------+
       |                                                    |
       v                                                    v
[CỔNG 3000: SOCKET GATEWAY]                         [CỔNG 3001: WEB DASHBOARD]
- Raw TCP Socket (C++, ESP32, SIMCom)                - HTTP Web Server
- WebSocket (ws://<IP>:3000/ws/imu)                 - Giao diện Dashboard HTML/JS
- REST API POST (/api/telemetry)                    - LiveReload đồng bộ giao diện
- REST API GET (/api/devices)
       ^
       | Bắn dữ liệu lên
+---------------------------------------+
| THIẾT BỊ ĐO ĐEO TRÊN NGƯỜI (DEVICE)   |
| (ESP32, Cảm biến IMU, MPU6050...)     |
+---------------------------------------+
```

### Chi tiết cổng:
| Cổng | Giao thức | Địa chỉ truy cập | Mục đích sử dụng |
| :--- | :--- | :--- | :--- |
| **3000** | **Raw TCP Socket** | `<IP_Server>:3000` | Thiết bị nhúng kết nối TCP bắn chuỗi gói tin thô |
| **3000** | **WebSocket** | `ws://<IP_Server>:3000/ws/imu` | Kết nối WebSocket nhận dữ liệu hai chiều |
| **3000** | **HTTP POST** | `http://<IP_Server>:3000/api/telemetry` | Thiết bị đẩy dữ liệu qua HTTP fallback |
| **3000** | **HTTP GET** | `http://<IP_Server>:3000/api/devices` | Lấy danh sách IP các thiết bị đang kết nối |
| **3001** | **HTTP Web** | `http://localhost:3001` hoặc `http://<IP_Server>:3001` | Màn hình Web Dashboard theo dõi trên máy tính/điện thoại |

---

## 3. ĐỊNH DẠNG GÓI TIN DỮ LIỆU SOCKET (UURT PROTOCOL)

Thiết bị phần cứng truyền dữ liệu lên Cổng 3000 theo khuôn dạng chuẩn UURT:

### 3.1. Cấu trúc gói tin:
```text
UURT,<độ_dài_JSON>:{"cps":"%d", "doserate":"%f", "neutron":"%f", "calib":[%f,%f,%f], "spc":"%s", "timestamp":%lld, "Action": "%s"}
```

*Lưu ý: Header `UURT,<độ_dài>:` là tùy chọn. Server tự động nhận diện cả gói tin có header lẫn chuỗi JSON thuần `{...}`.*

### 3.2. Bảng giải thích các trường:
| Trường | Kiểu dữ liệu | Ví dụ | Ý nghĩa |
| :--- | :--- | :--- | :--- |
| `Action` | `String` | `"SA1"`, `"SA3"` | **Mã hành động / tư thế của thiết bị** (Xem bảng mục 4) |
| `cps` | `String / Number` | `"48"` | Số xung đếm bức xạ trên giây (Count Per Second) |
| `doserate` | `String / Number` | `"0.0885"` | Suất liều bức xạ thời gian thực ($\mu Sv/h$) |
| `neutron` | `String / Number` | `"0.0000"` | Suất liều nơ-tron đo được |
| `calib` | `Array [3]` | `[0.0, 9.81, 0.0]` | Gia tốc 3 trục $A_x, A_y, A_z$ ($m/s^2$) |
| `spc` | `String` | `"0,0,0,1,0..."` | Chuỗi 1024 kênh phổ năng lượng (tự động nén log) |
| `timestamp` | `Integer` | `1794373603308` | Thời gian gửi gói tin (Unix Millisecond) |

### 3.3. Ví dụ gói tin mẫu hoàn chỉnh:
```json
UURT,5287:{"cps":"48", "acqTime":"1.00", "doserate":"0.088227", "neutron":"0.000000", "calib":[0.00, 9.81, 0.00], "spc":"0,0,0,0,0,0", "timestamp":1794373603308, "Action": "SA1"}
```

---

## 4. BẢNG PHÂN LOẠI 12 MÃ TƯ THẾ CHUẨN (BIOMECHANICS ACTIONS)

Dựa trên tài liệu nghiên cứu y sinh học lao động (`IMU_Research.pptx`), hệ thống tự động phân tích và quy đổi các mã `Action` thành 6 nhóm hình ảnh tư thế chính:

| STT | Mã Action nhận diện | Tên tiếng Anh (EN) | Tên tiếng Hàn (KO) | Tư thế quy đổi | Hình ảnh minh họa |
| :-: | :--- | :--- | :--- | :--- | :--- |
| **1** | `SA1`, `SA2`, `DA1`, `DA4`, `STANDING` | Standing | 서 있는 상태 | **Đứng thẳng** | Cột sống thẳng tự nhiên, trọng tâm ổn định |
| **2** | `SA3`, `DA2`, `DA5`, `WAIST_BENT_45` | Waist Bent 45° | 허리 45도 구부림 | **Cúi lưng 45°** | Gập lưng góc vừa, tăng áp lực thắt lưng |
| **3** | `SA4`, `WAIST_BENT_90` | Waist Bent 90° | 허리 90도 구부림 | **Cúi gập 90°** | Thắt lưng gập sâu, áp lực đĩa đệm tối đa |
| **4** | `SA5`, `SA6`, `DA3`, `DA6`, `FULL_SQUAT` | Full Squat | 완전히 앉기 (스쿼트) | **Ngồi xổm / Quỳ** | Hạ thấp trọng tâm, gập sâu khớp gối |
| **5** | `ADJUST`, `WALKING` | Adjusting / Moving | 자세 조정 / 이동 중 | **Đang di chuyển** | Cơ thể đang bước đi hoặc chuyển đổi tư thế |
| **6** | `LEAN_LEFT`, `LEAN_BACK_LEFT` | Leaning Left | 왼쪽으로 기울임 | **Nghiêng trái** | Trọng tâm lệch trái, uốn cong cột sống trái |
| **7** | `LEAN_RIGHT`, `LEAN_BACK_RIGHT` | Leaning Right | 오른쪽으로 기울임 | **Nghiêng phải** | Trọng tâm lệch phải, uốn cong cột sống phải |
| **8** | `LEAN_BACK` | Leaning Back | 뒤로 기울임 | **Ngả người sau** | Trọng tâm ngả ra sau |

---

## 5. TÍNH NĂNG ĐA THIẾT BỊ (MULTI-DEVICE MANAGEMENT)

Hệ thống hỗ trợ nhiều thiết bị cùng kết nối vào socket server đồng thời với cơ chế tự động dọn dẹp thiết bị offline:

1. **Tự động nhận diện IP**: Khi thiết bị bắt đầu gửi gói tin, máy chủ tự nhận diện địa chỉ IP nguồn và thêm vào danh sách quản lý.
2. **Chọn thiết bị đầu tiên làm mặc định**: Khi hệ thống khởi chạy, thiết bị nào kết nối trước sẽ tự động được chọn mặc định.
3. **Thanh Dropdown ListBox `Device IP`**:
   - Nằm trên thanh **DEVICE SOCKET (UURT)**.
   - Bấm vào để xem danh sách toàn bộ các IP thiết bị đang live.
   - Badge bên cạnh hiển thị số lượng thiết bị đang kết nối (ví dụ: `1 dev` hoặc `2 dev`).
4. **Tự động làm mới danh sách sau 2 phút mất kết nối (Auto-Purge 2 Minutes)**:
   - Nếu một thiết bị bị ngắt kết nối (mất tín hiệu) quá **2 phút (120 giây)**, hệ thống sẽ tự động dọn dẹp và xóa IP đó khỏi danh sách `#device-ip-select`.
   - Mục đích: Đảm bảo danh sách chỉ luôn chứa các thiết bị thực sự **LIVE**.
   - Trường hợp không còn thiết bị nào (0 device): Ô chọn tự động hiển thị thông báo **`No Devices`** (Tiếng Hàn: `연결된 기기 없음`), badge về `0 dev`, và Dashboard chuyển về trạng thái Standby.
   - Khi thiết bị truyền lại dữ liệu: Hệ thống tự động thêm lại vào danh sách ngay lập tức mà không cần F5.
5. **Lọc dữ liệu độc lập theo thiết bị**:
   - Khi bạn chọn IP nào, màn hình chỉ nhận và cập nhật dữ liệu của thiết bị đó (Tư thế, CPS, Doserate, Neutron, Action).
   - Dữ liệu của các thiết bị khác vẫn được ghi nhận đầy đủ vào mục **Nhật ký Socket (Logs)** mà không làm đè dữ liệu lên màn hình chính.

---

## 6. CƠ CHẾ ĐỆM 2 GIAI ĐOẠN KHI MẠNG YẾU (GRACEFUL RECONNECTING)

Nhằm tránh hiện tượng mạng Wi-Fi chập chờn gây báo ngắt kết nối ảo liên tục:

```
[BÌNH THƯỜNG: LIVE XANH] 
          |
          v (Mất gói tin quá 2.5s)
[GIAI ĐOẠN 1: ĐỆM TÍN HIỆU 3-5s (LOADING VÀNG)]
  - Badge Device Action: "Reconnecting..." (Màu vàng, beacon ping)
  - Badge Socket: "Waiting signal..."
  - Giữ nguyên thông số & ảnh trên màn hình, không bị chớp tắt
          |
          +---> (Có tín hiệu lại trong 4s) ----> [PHỤC HỒI NGAY LẬP TỨC: LIVE XANH]
          |
          +---> (Sau 4s hoàn toàn im lặng) ---> [GIAI ĐOẠN 2: BÁO NGẮT KẾT NỐI: MÀU ĐỎ]
                                                   - Tất cả icon & thông số chuyển ĐỎ
                                                   - Hiện màn hình chờ Standby
```

---

## 7. HƯỚNG DẪN THAO TÁC TRÊN GIAO DIỆN WEB DASHBOARD

### 7.1. Khu vực Header
- **Logo & Tiêu đề**: Tên hệ thống giám sát tư thế IMU.
- **Socket IP Badge**: Hiển thị chính xác địa chỉ IP và Cổng của máy chủ Socket (ví dụ: `Socket IP: 172.30.1.41:3000`). Chấm đèn xanh thể hiện kết nối WebSocket tới server ổn định; chấm đỏ báo mất mạng.
- **Nút chuyển đổi ngôn ngữ (EN / KO)**: Bấm nút `KO` để chuyển toàn bộ giao diện sang Tiếng Hàn; bấm `EN` để trở về Tiếng Anh mặc định.

### 7.2. Thanh DEVICE SOCKET (UURT)
- **Trạng thái kết nối**: Hiển thị trạng thái thu nhận dữ liệu (`Live Data`, `Reconnecting`, `Disconnected`).
- **Device IP Selector**: Ô ListBox chọn thiết bị cần giám sát.
- **Protocol**: Hiển thị giao thức kết nối (`TCP :3000`).
- **Nút "View Log"**: Bấm vào để cuộn nhanh xuống phần xem nhật ký gói tin.

### 7.3. Thẻ Chỉ Số Đo Lường (Top Metrics)
- **Current Posture**: Tên tư thế nhận diện hiện tại kèm thanh độ tin cậy (`Confidence: 99%`).
- **CPS**: Số xung bức xạ ghi nhận / giây.
- **Doserate**: Suất liều bức xạ ($\mu Sv/h$).
- **Neutron**: Suất liều hạt nơ-tron.

### 7.4. Khung Minh Họa Tư Thế Trung Tâm (Posture Frame)
- **Thanh tiêu đề**: Chứa huy hiệu **Device Action** gộp chung mã hành động và tên tư thế (ví dụ: `Device Action: Standing (SA1)`).
- **Khung ảnh minh họa**: Hiển thị ảnh vẽ y sinh rõ nét, đổi ảnh tức thì không có độ trễ.
- **Màn hình chờ (Standby Overlay)**: Tự động hiển thị khi thiết bị ngắt kết nối.
- **Màn hình phân tích (Analyzing Overlay)**: Hiển thị vòng xoay loading khi thiết bị gửi mã hành động chưa xác định.

### 7.5. Bảng Giả Lập Tư Thế (Simulator - Mặc định ẩn)
- Bấm thanh **"Device Posture Simulator"** để mở ra.
- Cho phép bấm các nút tư thế mẫu (`Standing`, `Waist Bent 45°`, `Waist Bent 90°`, `Full Squat`, `Adjust`, `Lean Left`, `Lean Right`, `Lean Back`) để kiểm tra giao diện mà không cần thiết bị thật.
- Nút **Auto Demo**: Tự động chuyển đổi tuần tự các tư thế mỗi 2.5 giây.

### 7.6. Nhật Ký Dữ Liệu Socket (Real-Time Logs - Mặc định ẩn)
- Bấm thanh **"REAL-TIME SOCKET TELEMETRY LOGS"** hoặc nút **View Log** trên thanh UURT để mở.
- **Màn hình đen Terminal**: Hiển thị toàn bộ dữ liệu thô gửi lên từ cổng 3000 kèm timestamp và IP thiết bị.
- Hỗ trợ các nút chức năng: **Auto-scroll** (Tự cuộn xuống dòng mới), **Pause / Resume** (Tạm dừng đọc log), **Copy Raw** (Sao chép gói tin gần nhất), **Clear Logs** (Xóa sạch màn hình log).

---

## 8. HƯỚNG DẪN KHỞI ĐỘNG & KIỂM THỬ PHẦN CỨNG

### 8.1. Khởi động Máy chủ:
Yêu cầu máy tính đã cài đặt **Node.js** (phiên bản 16 trở lên):
```bash
# Mở thư mục dự án
cd D:\TienNV\web\demo\IMU

# Khởi động server
node server.js
```

Sau khi chạy, Terminal sẽ thông báo:
```text
=======================================================
🚀 IMU Human Posture Recognition & UURT Gateway
=======================================================
👉 Web Dashboard:     http://localhost:3001 (hoặc http://localhost:3000)
📱 LAN Mobile:        http://172.30.1.41:3001
-------------------------------------------------------
🔌 THIẾT BỊ ĐẨY VÀO CỔNG 3000:
   + WebSocket:       ws://172.30.1.41:3000/ws/imu
   + Raw TCP Socket:  172.30.1.41:3000
   + HTTP REST API:   POST http://172.30.1.41:3000/api/telemetry
=======================================================
```

### 8.2. Mở Dashboard:
- **Trên máy tính**: Mở trình duyệt Chrome/Edge truy cập `http://localhost:3001`.
- **Trên máy tính bảng / điện thoại trong cùng mạng LAN**: Truy cập `http://172.30.1.41:3001`.

### 8.3. Kiểm thử nhanh bằng lệnh gửi dữ liệu mẫu:

#### Cách 1: Gửi qua TCP Socket (Mô phỏng thiết bị thật)
Tạo file test hoặc chạy lệnh PowerShell:
```powershell
$client = New-Object System.Net.Sockets.TcpClient("127.0.0.1", 3000)
$stream = $client.GetStream()
$writer = New-Object System.IO.StreamWriter($stream)
$writer.WriteLine('UURT,120:{"cps":"55", "doserate":"0.095", "neutron":"0.00", "Action":"SA3", "calib":[0.0, 7.0, 7.0]}')
$writer.Flush()
$client.Close()
```

#### Cách 2: Gửi qua lệnh cURL (HTTP REST)
```bash
curl -X POST http://localhost:3000/api/telemetry \
     -H "Content-Type: application/json" \
     -d '{"cps":"52", "doserate":"0.089", "neutron":"0.00", "Action":"SA4"}'
```

#### Cách 3: Kiểm tra danh sách thiết bị đang online
```bash
curl http://localhost:3000/api/devices
# Kết quả trả về: {"devices":["172.30.1.53"],"count":1,"time":1794373603308}
```

---
*Tài liệu được cập nhật tự động đồng bộ theo mã nguồn dự án IMU Dashboard.*
