/**
 * Test Simulator Script for UURT Device Telemetry
 * Simulates an embedded hardware device pushing data over TCP Socket or WebSocket.
 *
 * Protocol:
 * UURT,length:{"cps":"%d", "doserate":"%2f", "neutron":"%2f", "calib":[%f,%f,%f], "spc":"%s", "timestamp":%lld, "Action": "%s"}
 *
 * Usage:
 *   node scripts/test_device_push.js
 *   node scripts/test_device_push.js --mode ws (cho WebSocket)
 *   node scripts/test_device_push.js --mode tcp (mặc định cho Raw TCP)
 */

const net = require('net');
const WebSocket = require('ws');

const TCP_PORT = parseInt(process.env.TCP_PORT, 10) || 3000;
const WS_PORT = parseInt(process.env.WS_PORT, 10) || 3000;
const targetArg = process.argv.slice(2).find(arg => !arg.startsWith('--'));
const HOST = process.env.HOST || targetArg || '127.0.0.1';

const useWs = process.argv.includes('--mode') && process.argv[process.argv.indexOf('--mode') + 1] === 'ws';

const TEST_ACTIONS = [
  { action: 'SA1', desc: 'Standing (Đứng thẳng)', cps: 12, doserate: 0.08, neutron: 0.00, calib: [0.0, 9.81, 0.0] },
  { action: 'ADJUST', desc: 'Moving / Adjusting (Đang di chuyển)', cps: 25, doserate: 0.14, neutron: 0.01, calib: [0.1, 9.75, 1.2] },
  { action: 'LEAN_LEFT', desc: 'Leaning Left (Nghiêng bên trái)', cps: 22, doserate: 0.11, neutron: 0.00, calib: [-4.9, 8.49, 0.0] },
  { action: 'LEAN_RIGHT', desc: 'Leaning Right (Nghiêng bên phải)', cps: 24, doserate: 0.12, neutron: 0.00, calib: [4.9, 8.49, 0.0] },
  { action: 'LEAN_BACK', desc: 'Leaning Back (Ngã về phía sau)', cps: 31, doserate: 0.16, neutron: 0.01, calib: [0.0, 6.94, -6.94] },
  { action: 'SA3', desc: 'Waist bent 45° (Cúi lưng 45°)', cps: 44, doserate: 0.0994, neutron: 0.00, calib: [0.000345, 2.584245, -8.20701] },
  { action: 'SA4', desc: 'Waist bent 90° (Cúi gập 90°)', cps: 28, doserate: 0.15, neutron: 0.00, calib: [0.0, 0.1, 9.81] },
  { action: 'SA5', desc: 'Full Squat (Ngồi xổm)', cps: 35, doserate: 0.18, neutron: 0.01, calib: [0.0, 8.2, 3.4] },
  { action: 'UNKNOWN_STATE', desc: 'Chưa xác định (Bật icon Loading trên ảnh)', cps: 19, doserate: 0.10, neutron: 0.00, calib: [0.0, 5.0, 8.0] }
];

let actionIdx = 0;

function createUURTPacket(item) {
  const payload = {
    cps: String(item.cps),
    doserate: item.doserate.toFixed(2),
    neutron: item.neutron.toFixed(2),
    calib: item.calib,
    spc: '0,1,0,3,1,0',
    timestamp: Date.now(),
    Action: item.action
  };

  const jsonStr = JSON.stringify(payload);
  const length = jsonStr.length;
  // Format: UURT,length:{...}\n
  return `UURT,${length}:${jsonStr}`;
}

if (useWs) {
  console.log(`🔌 [Test Device] Đang kết nối WebSocket: ws://${HOST}:${WS_PORT}/ws/imu ...`);
  const ws = new WebSocket(`ws://${HOST}:${WS_PORT}/ws/imu`);

  ws.on('open', () => {
    console.log(`✅ [Test Device] WebSocket kết nối thành công! Bắt đầu đẩy dữ liệu định kỳ mỗi 3s...`);
    setInterval(() => {
      const item = TEST_ACTIONS[actionIdx];
      const packet = createUURTPacket(item);
      ws.send(packet);
      console.log(`🚀 [Device WS Push] Action="${item.action}" | CPS=${item.cps} | Dose=${item.doserate}`);
      actionIdx = (actionIdx + 1) % TEST_ACTIONS.length;
    }, 3000);
  });

  ws.on('error', (err) => console.error('WebSocket Error:', err.message));
} else {
  console.log(`🔌 [Test Device] Đang kết nối Raw TCP Socket: ${HOST}:${TCP_PORT} ...`);
  const client = new net.Socket();

  client.connect(TCP_PORT, HOST, () => {
    console.log(`✅ [Test Device] TCP Socket kết nối thành công! Bắt đầu đẩy dữ liệu định kỳ mỗi 3s...`);
    setInterval(() => {
      const item = TEST_ACTIONS[actionIdx];
      const packet = createUURTPacket(item) + '\n';
      client.write(packet);
      console.log(`🚀 [Device TCP Push] Action="${item.action}" | CPS=${item.cps} | Dose=${item.doserate}`);
      actionIdx = (actionIdx + 1) % TEST_ACTIONS.length;
    }, 3000);
  });

  client.on('data', (data) => {
    // Server response (e.g. +OK)
  });

  client.on('error', (err) => console.error('TCP Socket Error:', err.message));
}
