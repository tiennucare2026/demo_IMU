/**
 * ESP32 + MPU-6050 UURT Telemetry Client
 * Pushes posture and sensor data directly to Node.js Socket Gateway.
 *
 * Protocol:
 * UURT,length:{"cps":"%d", "doserate":"%2f", "neutron":"%2f", "calib":[%f,%f,%f], "spc":"%s", "timestamp":%lld, "Action": "%s"}
 *
 * Supports both on Port 3000:
 * 1. Raw TCP Socket (Port 3000) - Ultra fast & light
 * 2. WebSocket (Port 3000)
 */

#include <WiFi.h>
#include <WiFiClient.h>
#include <Wire.h>

// ================= WIFI CONFIG ================= //
const char* WIFI_SSID = "YOUR_WIFI_SSID";
const char* WIFI_PASS = "YOUR_WIFI_PASSWORD";

// Server IP (IP of computer running Node.js server)
const char* SERVER_HOST = "192.168.1.100"; 
const uint16_t SERVER_PORT = 3000; // Port 3000 (TCP / WebSocket Gateway)

WiFiClient tcpClient;

// Dummy radiological metrics (or read from Geiger counter pin)
int cps = 15;
float doserate = 0.12;
float neutron = 0.00;

void setup() {
  Serial.begin(115200);
  delay(1000);

  Serial.println("=====================================");
  Serial.println("ESP32 UURT Device Telemetry Starting");
  Serial.println("=====================================");

  // Connect WiFi
  WiFi.mode(WIFI_STA);
  WiFi.begin(WIFI_SSID, WIFI_PASS);
  Serial.print("Connecting to WiFi");
  while (WiFi.status() != WL_CONNECTED) {
    delay(500);
    Serial.print(".");
  }
  Serial.println("\nWiFi Connected! IP: " + WiFi.localIP().toString());
}

// Posture classification helper (or send based on pitch angle)
const char* determineAction(float pitch) {
  if (pitch >= 68.0) return "waist bent 90";
  if (pitch >= 32.0) return "waist bent 45";
  if (pitch >= 12.0) return "full squat";
  return "standing";
}

void loop() {
  // Ensure connection to TCP Server
  if (!tcpClient.connected()) {
    Serial.printf("Connecting to Server %s:%d ...\n", SERVER_HOST, SERVER_PORT);
    if (!tcpClient.connect(SERVER_HOST, SERVER_PORT)) {
      Serial.println("Connection failed, retrying in 3s...");
      delay(3000);
      return;
    }
    Serial.println("Connected to Socket Gateway!");
  }

  // Simulated IMU Pitch Angle (replace with real MPU-6050 reading)
  static int state = 0;
  const char* actions[4] = {"standing", "waist bent 45", "waist bent 90", "full squat"};
  const char* currentAction = actions[state % 4];
  state++;

  // Build JSON Payload
  char jsonBuffer[256];
  snprintf(jsonBuffer, sizeof(jsonBuffer),
    "{\"cps\":\"%d\", \"doserate\":\"%.2f\", \"neutron\":\"%.2f\", \"calib\":[0.00,9.81,0.00], \"spc\":\"0,1,0,0\", \"timestamp\":%llu, \"Action\": \"%s\"}",
    cps, doserate, neutron, (unsigned long long)millis(), currentAction
  );

  int len = strlen(jsonBuffer);

  // Send packet with UURT,length: prefix
  char packet[320];
  snprintf(packet, sizeof(packet), "UURT,%d:%s\n", len, jsonBuffer);

  tcpClient.print(packet);
  Serial.print("Sent: ");
  Serial.print(packet);

  delay(2500); // Send interval
}
