#!/usr/bin/env python3
"""
Test Simulator Script for UURT Device Telemetry (Python)
Simulates an embedded hardware device pushing data over TCP Socket or HTTP.

Protocol:
UURT,length:{"cps":"%d", "doserate":"%2f", "neutron":"%2f", "calib":[%f,%f,%f], "spc":"%s", "timestamp":%lld, "Action": "%s"}
"""

import socket
import time
import json
import sys

TCP_HOST = "127.0.0.1"
TCP_PORT = 3000

TEST_ACTIONS = [
    {"action": "standing", "cps": 12, "doserate": 0.08, "neutron": 0.00, "calib": [0.0, 9.81, 0.0]},
    {"action": "waist bent 45", "cps": 15, "doserate": 0.11, "neutron": 0.01, "calib": [0.0, 6.94, 6.94]},
    {"action": "waist bent 90", "cps": 18, "doserate": 0.15, "neutron": 0.00, "calib": [0.0, 0.0, 9.81]},
    {"action": "full squat", "cps": 22, "doserate": 0.19, "neutron": 0.02, "calib": [0.0, 8.2, 3.4]}
]

def make_uurt_packet(item):
    payload = {
        "cps": str(item["cps"]),
        "doserate": f"{item['doserate']:.2f}",
        "neutron": f"{item['neutron']:.2f}",
        "calib": item["calib"],
        "spc": "0,1,0,3,1,0",
        "timestamp": int(time.time() * 1000),
        "Action": item["action"]
    }
    json_str = json.dumps(payload)
    return f"UURT,{len(json_str)}:{json_str}\n"

def main():
    print(f"🔌 Đang kết nối tới TCP Socket {TCP_HOST}:{TCP_PORT} ...")
    try:
        s = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
        s.connect((TCP_HOST, TCP_PORT))
        print("✅ Kết nối thành công! Bắt đầu đẩy dữ liệu UURT mỗi 3 giây...")
        print("👉 Nhấn Ctrl+C để dừng.")

        idx = 0
        while True:
            item = TEST_ACTIONS[idx]
            packet = make_uurt_packet(item)
            s.sendall(packet.encode("utf-8"))
            print(f"🚀 [TCP Pushed] Action='{item['action']}' | CPS={item['cps']} | Doserate={item['doserate']}")
            idx = (idx + 1) % len(TEST_ACTIONS)
            time.sleep(3.0)

    except KeyboardInterrupt:
        print("\nĐã dừng kiểm thử.")
    except Exception as e:
        print(f"❌ Lỗi kết nối: {e}")
    finally:
        try:
            s.close()
        except:
            pass

if __name__ == "__main__":
    main()
