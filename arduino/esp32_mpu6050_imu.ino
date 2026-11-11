/*
 * ESP32 / Arduino + MPU6050 IMU Posture Tracker Firmware
 * Outputs CSV format compatible with the Web Dashboard over USB Serial or BLE:
 * Format: ax,ay,az,gx,gy,gz,pitch,roll,yaw
 * 
 * Hardware Connections (I2C):
 *   ESP32      MPU6050
 *   3V3   ---> VCC
 *   GND   ---> GND
 *   GPIO21 (SDA) ---> SDA
 *   GPIO22 (SCL) ---> SCL
 */

#include <Wire.h>
#include <Adafruit_MPU6050.h>
#include <Adafruit_Sensor.h>

Adafruit_MPU6050 mpu;

unsigned long lastTime = 0;
const unsigned long sampleInterval = 20; // 50 Hz (every 20ms)

void setup() {
  Serial.begin(115200);
  while (!Serial) delay(10);

  Wire.begin(21, 22); // ESP32 default SDA=21, SCL=22

  if (!mpu.begin()) {
    Serial.println("MPU6050 không tìm thấy, kiểm tra dây cắm I2C!");
    while (1) delay(500);
  }

  // Cấu hình dải đo
  mpu.setAccelerometerRange(MPU6050_RANGE_8_G);
  mpu.setGyroRange(MPU6050_RANGE_500_DEG);
  mpu.setFilterBandwidth(MPU6050_BAND_21_HZ);

  delay(100);
}

void loop() {
  unsigned long now = millis();
  if (now - lastTime >= sampleInterval) {
    lastTime = now;

    sensors_event_t a, g, temp;
    mpu.getEvent(&a, &g, &temp);

    // Gia tốc (m/s^2)
    float ax = a.acceleration.x;
    float ay = a.acceleration.y;
    float az = a.acceleration.z;

    // Vận tốc góc (chuyển rad/s sang deg/s)
    float gx = g.gyro.x * 57.2957795;
    float gy = g.gyro.y * 57.2957795;
    float gz = g.gyro.z * 57.2957795;

    // Tính góc nghiêng sơ bộ (Pitch & Roll từ gia tốc)
    float pitch = atan2(az, sqrt(ax * ax + ay * ay)) * 57.2957795;
    float roll  = atan2(ax, sqrt(ay * ay + az * az)) * 57.2957795;
    float yaw   = 0.0; // Yaw cần la bàn hoặc tích phân gyro

    // Gửi CSV qua Serial: ax,ay,az,gx,gy,gz,pitch,roll,yaw
    Serial.printf("%.2f,%.2f,%.2f,%.2f,%.2f,%.2f,%.2f,%.2f,%.2f\n", 
                  ax, ay, az, gx, gy, gz, pitch, roll, yaw);
  }
}
