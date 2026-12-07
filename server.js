/**
 * IMU Human Posture Recognition System - Telemetry Gateway & Web Dashboard
 *
 * Dedicated Port Architecture:
 * - PORT 3000 (SOCKET GATEWAY):
 *     + WebSocket Gateway: ws://<IP>:3000/ws/imu
 *     + Raw TCP Socket: <IP>:3000 (Direct ESP32 / Arduino / SIMCom stream)
 *     + HTTP REST API: POST http://<IP>:3000/api/telemetry
 * - PORT 3001 (WEB DASHBOARD):
 *     + Web UI: http://localhost:3001
 *     + LiveReload SSE
 *
 * Protocol support:
 * UURT,length:{"cps":"%d", "doserate":"%2f", "neutron":"%2f", "calib":[%f,%f,%f], "spc":"%s", "timestamp":%lld, "Action": "%s"}
 */

const http = require('http');
const fs = require('fs');
const path = require('path');
const os = require('os');
const net = require('net');
const WebSocket = require('ws');

const SOCKET_PORT = parseInt(process.env.SOCKET_PORT, 10) || 3000; // Device Socket Port
const WEB_PORT = parseInt(process.env.WEB_PORT, 10) || 3001;       // Web UI Port
const HOST = process.env.HOST || '0.0.0.0';
const BASE_DIR = __dirname;
const DEBUG_SOCKET = process.env.DEBUG_SOCKET === '1'; // Off by default to avoid terminal I/O lag on high-rate streams

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.ino': 'text/plain; charset=utf-8',
  '.csv': 'text/csv; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8'
};

function getLocalIpAddresses() {
  const interfaces = os.networkInterfaces();
  const addresses = [];
  for (const name of Object.keys(interfaces)) {
    for (const net of interfaces[name]) {
      if (net.family === 'IPv4' && !net.internal) {
        addresses.push(net.address);
      }
    }
  }
  return addresses;
}

// ================= DEVICE TELEMETRY PARSER ================= //
/**
 * Robust parser for UURT packet structure:
 * UURT,length:{"cps":"%d", "doserate":"%2f", "neutron":"%2f", "calib":[%f,%f,%f], "spc":"%s", "timestamp":%lld, "Action": %s}
 */
function parseDevicePacket(rawData, clientMeta = {}) {
  if (!rawData) return null;
  let str = (typeof rawData === 'string' ? rawData : rawData.toString('utf8')).trim();
  if (!str) return null;

  const originalRaw = str;

  // Extract JSON payload from UURT,length:{...} or direct {...}
  let jsonStr = str;
  const uurtMatch = str.match(/UURT\s*,\s*\d+\s*:\s*([\s\S]+)/i) || str.match(/UURT\s*:\s*([\s\S]+)/i);
  if (uurtMatch) {
    jsonStr = uurtMatch[1].trim();
  } else {
    const firstBrace = str.indexOf('{');
    if (firstBrace !== -1) {
      jsonStr = str.substring(firstBrace);
    }
  }

  // Fast path: try direct JSON.parse first to avoid scanning large 32KB spectrum strings with regexes
  let parsed = null;
  const firstBraceIdx = jsonStr.indexOf('{');
  const lastBraceIdx = jsonStr.lastIndexOf('}');
  if (firstBraceIdx !== -1 && lastBraceIdx > firstBraceIdx) {
    try {
      parsed = JSON.parse(jsonStr.substring(firstBraceIdx, lastBraceIdx + 1));
    } catch (fastErr) {
      parsed = null;
    }
  }

  // Fallback: sanitize malformed JSON or extract fields via regex (also handles frames missing braces)
  if (!parsed || typeof parsed !== 'object') {
    let cleanJson = jsonStr
      .replace(/[“”]/g, '"')
      .replace(/,\s*,/g, ',')
      .replace(/,\s*}/g, '}')
      // Auto-fix unquoted Action if sent like "Action": standing or "Action": waist bent 45
      .replace(/"Action"\s*:\s*([a-zA-Z0-9_\s]+)(?=[,}])/gi, (m, val) => {
        const v = val.trim();
        if (v.startsWith('"') && v.endsWith('"')) return `"Action": ${v}`;
        return `"Action": "${v}"`;
      })
      .trim();

    const lastBrace = cleanJson.lastIndexOf('}');
    if (lastBrace !== -1) {
      cleanJson = cleanJson.substring(0, lastBrace + 1);
    }

    try {
      parsed = JSON.parse(cleanJson);
    } catch (e) {
      // Regex extraction fallback if JSON has unquoted strings or formatting issues
      parsed = {};
      const actionMatch = str.match(/"?Action"?\s*:\s*"?([^",}]+)"?/i);
      if (actionMatch) parsed.Action = actionMatch[1].trim();

      const cpsMatch = str.match(/"?(?:cps|count_?rate)"?\s*:\s*"?([^",}]+)"?/i);
      if (cpsMatch) parsed.cps = cpsMatch[1].trim();

      const doseMatch = str.match(/"?(?:doserate|dose_?rate|dose|dr)"?\s*:\s*"?([^",}]+)"?/i);
      if (doseMatch) parsed.doserate = doseMatch[1].trim();

      const neutronMatch = str.match(/"?(?:neutron[a-z_]*|nr)"?\s*:\s*"?([^",}]+)"?/i);
      if (neutronMatch) parsed.neutron = neutronMatch[1].trim();

      const tsMatch = str.match(/"?timestamp"?\s*:\s*(\d+)/i);
      if (tsMatch) parsed.timestamp = parseInt(tsMatch[1], 10);
    }
  }

  if (!parsed || typeof parsed !== 'object' || Object.keys(parsed).length === 0) {
    // Return raw fallback with full client metadata so multi-device IP routing stays intact
    return {
      type: 'device_telemetry',
      source: 'uurt_socket',
      deviceIp: clientMeta.ip || null,
      devicePort: clientMeta.port || null,
      deviceProtocol: clientMeta.protocol || 'TCP',
      cps: null,
      doserate: null,
      neutron: null,
      calib: null,
      spc: '',
      timestamp: Date.now(),
      action: 'RAW_FRAME',
      hasAction: false,
      posture: null,
      pitch: 1.0,
      roll: 0.0,
      raw: originalRaw
    };
  }

  // Normalize Action field into 4 core posture categories
  // Recognized subject actions:
  // - SA1 to SA6, DA1 to DA6 (IMU_Research.pptx Slide 6 & 7)
  // - ADJUST (Moving / gait)
  // - LEAN_BACK_LEFT (Leaning left)
  // - LEAN_BACK_RIGHT (Leaning right)
  // - LEAN_BACK (Leaning backwards)
  const VALID_DEVICE_ACTIONS = [
    'SA1', 'SA2', 'SA3', 'SA4', 'SA5', 'SA6',
    'DA1', 'DA2', 'DA3', 'DA4', 'DA5', 'DA6',
    'ADJUST',
    'LEAN_LEFT',
    'LEAN_RIGHT',
    'LEAN_BACK',
    'LEAN_BACK_LEFT',
    'LEAN_BACK_RIGHT'
  ];
  let rawAction = '';
  if (parsed && typeof parsed === 'object') {
    const actionKey = Object.keys(parsed).find(k => /^action$/i.test(k));
    if (actionKey && parsed[actionKey] != null) {
      rawAction = String(parsed[actionKey]).trim();
    }
  }
  const rawActionUpper = rawAction.toUpperCase().trim().replace(/[-\s]+/g, '_');
  const isRecognized = VALID_DEVICE_ACTIONS.includes(rawActionUpper);

  let postureKey = 'unknown';
  let targetPitch = 0.0;
  let targetRoll = 0.0;

  // Parse calibration / IMU 3-axis array only if explicitly provided in this frame
  let calib = null;
  if (Array.isArray(parsed.calib) && parsed.calib.length >= 3) {
    calib = parsed.calib.map(n => parseFloat(n) || 0);
  }

  if (isRecognized) {
    // 0. Transitional Action (ADJUST): indicates posture is changing -> do not map to a 2D posture
    if (rawActionUpper === 'ADJUST' || rawActionUpper === 'WALKING') {
      postureKey = null;
      targetPitch = 0.0;
      targetRoll = 0.0;
    }
    // 1. Lean Left (LEAN_LEFT)
    else if (rawActionUpper === 'LEAN_LEFT' || rawActionUpper === 'LEAN_BACK_LEFT') {
      postureKey = 'lean_left';
      targetPitch = 0.0;
      targetRoll = -30.0;
    }
    // 2. Lean Right (LEAN_RIGHT)
    else if (rawActionUpper === 'LEAN_RIGHT' || rawActionUpper === 'LEAN_BACK_RIGHT') {
      postureKey = 'lean_right';
      targetPitch = 0.0;
      targetRoll = 30.0;
    }
    // 3. Lean Back (Leaning backwards)
    else if (rawActionUpper === 'LEAN_BACK' || rawActionUpper === 'LEANBACK') {
      postureKey = 'lean_back';
      targetPitch = -45.0;
      targetRoll = 0.0;
    }
    // 4. Waist Bent 90°
    else if (rawActionUpper === 'SA4') {
      postureKey = 'waist_bent_90';
      targetPitch = 90.0;
      targetRoll = 0.0;
    }
    // 5. Waist Bent 45°
    else if (rawActionUpper === 'SA3' || rawActionUpper === 'DA2' || rawActionUpper === 'DA5') {
      postureKey = 'waist_bent_45';
      targetPitch = 45.0;
      targetRoll = 0.0;
    }
    // 6. Full Squat
    else if (rawActionUpper === 'SA5' || rawActionUpper === 'SA6' || rawActionUpper === 'DA3' || rawActionUpper === 'DA6') {
      postureKey = 'full_squat';
      targetPitch = 20.0;
      targetRoll = 0.0;
    }
    // 7. Standing Upright
    else if (rawActionUpper === 'SA1' || rawActionUpper === 'SA2' || rawActionUpper === 'DA1' || rawActionUpper === 'DA4') {
      postureKey = 'standing';
      targetPitch = 1.0;
      targetRoll = 0.0;
    }
  } else {
    // Action is outside recognized list -> Device cannot determine posture (Trigger Loading overlay)
    postureKey = 'unknown';
    targetPitch = 0.0;
    targetRoll = 0.0;
  }

  // Truncate huge spectrum string (>300 chars) in raw preview so WebSocket payloads stay snappy and lightweight
  let rawClean = originalRaw;
  if (rawClean.length > 350) {
    rawClean = rawClean.replace(/"spc"\s*:\s*"[^"]{60,}"/i, '"spc":"[SPECTRUM_1024_CHANNELS]"');
  }

  // Case-insensitive metric extraction helper
  function extractMetric(obj, ...patterns) {
    if (!obj || typeof obj !== 'object') return null;
    const keys = Object.keys(obj);
    for (const pat of patterns) {
      const found = keys.find(k => pat.test(k));
      if (found && obj[found] != null && obj[found] !== '') {
        return obj[found];
      }
    }
    return null;
  }

  const rawCps = extractMetric(parsed, /^cps$/i, /^count_?rate$/i);
  const rawDose = extractMetric(parsed, /^doserate$/i, /^dose_?rate$/i, /^dose$/i, /^dr$/i);
  const rawNeutron = extractMetric(parsed, /^neutron/i, /^nr$/i);

  return {
    type: 'device_telemetry',
    source: 'uurt_socket',
    deviceIp: clientMeta.ip || null,
    devicePort: clientMeta.port || null,
    deviceProtocol: clientMeta.protocol || 'TCP',
    cps: rawCps != null ? String(rawCps).trim() : null,
    doserate: rawDose != null ? String(rawDose).trim() : null,
    neutron: rawNeutron != null ? String(rawNeutron).trim() : null,
    calib: calib,
    spc: typeof parsed.spc === 'string' && parsed.spc.length > 200 ? parsed.spc.substring(0, 100) + '...' : (parsed.spc || ''),
    timestamp: parsed.timestamp || Date.now(),
    hasAction: Boolean(rawAction),
    action: rawAction || null,
    posture: rawAction ? postureKey : null, // 'standing' | 'waist_bent_45' | 'waist_bent_90' | 'full_squat' | 'adjust' | 'lean_left' | 'lean_right' | 'lean_back' | 'unknown' | null
    isRecognized: isRecognized,
    pitch: targetPitch,
    roll: targetRoll,
    raw: rawClean
  };
}

// ================= LIVE AUTO-RELOAD (SSE) ================= //
const liveReloadClients = new Set();
let reloadDebounceTimer = null;

try {
  fs.watch(BASE_DIR, { recursive: true }, (eventType, filename) => {
    if (!filename) return;
    if (
      filename.includes('.git') ||
      filename.includes('node_modules') ||
      filename.endsWith('.log') ||
      filename.endsWith('.tmp')
    ) {
      return;
    }

    const ext = path.extname(filename).toLowerCase();
    if (['.html', '.css', '.js', '.json', '.jpg', '.jpeg', '.png', '.svg'].includes(ext)) {
      clearTimeout(reloadDebounceTimer);
      reloadDebounceTimer = setTimeout(() => {
        for (const client of liveReloadClients) {
          try {
            client.write('data: reload\n\n');
          } catch (e) {
            liveReloadClients.delete(client);
          }
        }
      }, 150);
    }
  });
} catch (watchErr) {
  console.warn('LiveReload file watcher warning:', watchErr.message);
}

// ================= CENTRAL TELEMETRY BROADCAST ================= //
const wsClients = new Set();
const activeTcpSockets = new Map(); // socket -> clientIp
const lastTelemetryByIp = new Map(); // clientIp -> { packet, receivedAt }

function getConnectedDeviceIps() {
  const ips = [];
  for (const ip of activeTcpSockets.values()) {
    if (ip && !ips.includes(ip)) {
      ips.push(ip);
    }
  }
  return ips;
}

function broadcastDeviceList() {
  const devices = getConnectedDeviceIps();
  console.log(`📋 [Connected Devices Pool]: [${devices.join(', ')}] (Total: ${devices.length})`);
  const json = JSON.stringify({
    type: 'device_list',
    devices: devices,
    count: devices.length,
    timestamp: Date.now()
  });
  for (const client of wsClients) {
    if (client.readyState === WebSocket.OPEN) {
      try { client.send(json); } catch (e) {}
    }
  }
}

function broadcastTelemetry(packet) {
  if (packet && packet.type === 'device_telemetry' && packet.deviceIp) {
    lastTelemetryByIp.set(packet.deviceIp, { packet, receivedAt: Date.now() });
  } else if (packet && packet.type === 'device_disconnect' && packet.deviceIp) {
    lastTelemetryByIp.delete(packet.deviceIp);
  }
  const json = JSON.stringify(packet);
  let recipientCount = 0;
  for (const client of wsClients) {
    if (client.readyState === WebSocket.OPEN) {
      try {
        client.send(json);
        recipientCount++;
      } catch (err) {
        wsClients.delete(client);
      }
    }
  }
  if (DEBUG_SOCKET) {
    const cpsLog = packet.cps != null ? packet.cps : '--';
    const doseLog = packet.doserate != null ? packet.doserate : '--';
    const neutronLog = packet.neutron != null ? packet.neutron : '--';
    if (packet.isRecognized) {
      console.log(`📡 [Socket 3000 Broadcast] Action: "${packet.action}" (${packet.posture}) | CPS: ${cpsLog} | Dose: ${doseLog} | Neutron: ${neutronLog} (${recipientCount} web)`);
    } else if (packet.hasAction) {
      console.log(`📡 [Socket 3000 Broadcast] Unrecognized: "${packet.action}" | CPS: ${cpsLog} | Dose: ${doseLog} | Neutron: ${neutronLog} (${recipientCount} web)`);
    } else {
      console.log(`📡 [Socket 3000 Broadcast] Radiation Only | CPS: ${cpsLog} | Dose: ${doseLog} | Neutron: ${neutronLog} (${recipientCount} web)`);
    }
  }
}

// ================= HTTP REQUEST HANDLER (SHARED BY PORT 3000 & 3001) ================= //
function handleHttpRequest(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, HEAD, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
  res.setHeader('Pragma', 'no-cache');
  res.setHeader('Expires', '0');

  if (req.method === 'OPTIONS') {
    res.writeHead(204);
    res.end();
    return;
  }

  // SSE LiveReload
  if (req.url === '/livereload-sse') {
    res.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      'Connection': 'keep-alive',
      'Access-Control-Allow-Origin': '*'
    });
    res.write('retry: 1500\n\n');
    liveReloadClients.add(res);
    req.on('close', () => liveReloadClients.delete(res));
    return;
  }

  // REST API: GET /api/devices (List currently connected device IPs)
  if (req.url === '/api/devices' && (req.method === 'GET' || req.method === 'HEAD')) {
    const devices = getConnectedDeviceIps();
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
    if (req.method === 'HEAD') {
      res.end();
      return;
    }
    res.end(JSON.stringify({ devices: devices, count: devices.length, time: Date.now() }));
    return;
  }

  // REST API: POST /api/telemetry (HTTP Device Push Fallback)
  if (req.url === '/api/telemetry' && req.method === 'POST') {
    let body = '';
    req.on('data', chunk => { body += chunk; });
    req.on('end', () => {
      const clientIp = (req.socket.remoteAddress || '').replace(/^::ffff:/, '').trim() || '127.0.0.1';
      const packet = parseDevicePacket(body, { ip: clientIp, port: req.socket.remotePort, protocol: 'HTTP POST' });
      if (packet) {
        broadcastTelemetry(packet);
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ status: 'ok', posture: packet.posture, action: packet.action }));
      } else {
        res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ status: 'error', message: 'Invalid UURT packet' }));
      }
    });
    return;
  }

  // Static File Serving
  let safePath = path.normalize(decodeURI(req.url.split('?')[0])).replace(/^(\.\.[\/\\])+/, '');
  if (safePath === '/' || safePath === '\\') {
    safePath = '/index.html';
  }

  const filePath = path.join(BASE_DIR, safePath);

  fs.stat(filePath, (err, stats) => {
    if (err || !stats.isFile()) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('404 Not Found: ' + req.url);
      return;
    }

    const ext = path.extname(filePath).toLowerCase();
    const contentType = MIME_TYPES[ext] || 'application/octet-stream';

    res.writeHead(200, {
      'Content-Type': contentType,
      'Content-Length': stats.size
    });

    if (req.method === 'HEAD') {
      res.end();
      return;
    }

    const stream = fs.createReadStream(filePath);
    stream.on('error', () => {
      if (!res.headersSent) {
        res.writeHead(500, { 'Content-Type': 'text/plain' });
        res.end('500 Internal Server Error');
      }
    });
    stream.pipe(res);
  });
}

// ================= WEBSOCKET HANDLER ATTACHMENT ================= //
function attachWebSocketServer(httpServer) {
  const wss = new WebSocket.Server({ server: httpServer, perMessageDeflate: false });

  wss.on('connection', (ws, req) => {
    // Disable Nagle's algorithm on WebSocket TCP socket for instant zero-buffering telemetry push
    if (req.socket && typeof req.socket.setNoDelay === 'function') {
      req.socket.setNoDelay(true);
    }
    wsClients.add(ws);
    const clientIp = req.socket.remoteAddress;

    const localIps = getLocalIpAddresses();
    const primaryIp = localIps[0] || '127.0.0.1';
    ws.send(JSON.stringify({
      type: 'server_info',
      message: 'Connected to UURT IMU Telemetry Gateway on Port 3000',
      socketIp: primaryIp,
      socketPort: 3000,
      socketAddress: `${primaryIp}:3000`,
      time: Date.now()
    }));

    // Send currently connected devices pool to freshly connected web client
    const currentDevices = getConnectedDeviceIps();
    ws.send(JSON.stringify({
      type: 'device_list',
      devices: currentDevices,
      count: currentDevices.length,
      timestamp: Date.now()
    }));

    // Replay latest recent telemetry for active devices so F5 / fresh browser tabs go LIVE immediately
    const now = Date.now();
    for (const [devIp, entry] of lastTelemetryByIp.entries()) {
      const isFresh = (now - entry.receivedAt) < 15000;
      if (entry && entry.packet && (currentDevices.includes(devIp) || isFresh)) {
        try { ws.send(JSON.stringify(entry.packet)); } catch (e) {}
      }
    }

    ws.on('message', (message) => {
      const rawStr = message.toString();
      // Handle lightweight WebSocket control messages (e.g. ping) without broadcasting as telemetry
      if (rawStr.length < 64 && rawStr.includes('"ping"')) {
        try {
          const cmd = JSON.parse(rawStr);
          if (cmd && cmd.type === 'ping') {
            ws.send(JSON.stringify({ type: 'pong', time: Date.now() }));
            return;
          }
        } catch (e) {}
      }
      const clientIp = (req.socket.remoteAddress || '').replace(/^::ffff:/, '').trim() || '127.0.0.1';
      const packet = parseDevicePacket(rawStr, { ip: clientIp, port: req.socket.remotePort, protocol: 'WebSocket' });
      if (packet) {
        broadcastTelemetry(packet);
      }
    });

    ws.on('close', () => {
      wsClients.delete(ws);
    });

    ws.on('error', () => {
      wsClients.delete(ws);
    });
  });

  return wss;
}

// ================= 1. PORT 3000: DEDICATED SOCKET GATEWAY (TCP + WEBSOCKET + HTTP) ================= //
// Internal HTTP server for Port 3000 WebSocket
const httpOn3000 = http.createServer(handleHttpRequest);
attachWebSocketServer(httpOn3000);

// Protocol Multiplexer on Port 3000:
// If device connects via WebSocket or HTTP (GET / POST) -> routed to httpOn3000
// If device connects via raw TCP (ESP32/SIMCom/C++ stream) -> routed to raw TCP parser
const socketGateway3000 = net.createServer((socket) => {
  socket.setNoDelay(true);
  socket.setKeepAlive(true, 10000);
  const clientAddr = `${socket.remoteAddress}:${socket.remotePort}`;

  // Guard against socket errors occurring before the first chunk arrives
  const earlyErrorHandler = (err) => {
    if (DEBUG_SOCKET) console.warn(`Early TCP socket error (${clientAddr}):`, err.message);
  };
  socket.on('error', earlyErrorHandler);

  socket.once('data', (firstChunk) => {
    socket.removeListener('error', earlyErrorHandler);
    const header = firstChunk.toString('utf8');

    // Check if client is initiating an HTTP or WebSocket handshake
    if (
      header.startsWith('GET ') ||
      header.startsWith('POST ') ||
      header.startsWith('HEAD ') ||
      header.startsWith('OPTIONS ')
    ) {
      // Re-queue chunk and transfer socket to internal HTTP / WS server
      socket.unshift(firstChunk);
      httpOn3000.emit('connection', socket);
      return;
    }

    // Otherwise, this is a raw TCP device stream (e.g. ESP32 client.print("UURT,..."))
    const clientIp = (socket.remoteAddress || '').replace(/^::ffff:/, '').trim() || '127.0.0.1';
    console.log(`⚡ [TCP Device Connected Directly on Port ${SOCKET_PORT}]: ${clientAddr} (IP: ${clientIp})`);
    activeTcpSockets.set(socket, clientIp);
    broadcastDeviceList();
    
    let buffer = '';

    function handleIncomingChunk(chunk) {
      const chunkStr = chunk.toString('utf8');
      if (DEBUG_SOCKET) {
        const snippet = chunkStr.replace(/[\r\n]+/g, ' ').substring(0, 100).trim();
        console.log(`📥 [TCP Data from ${clientAddr}]: ${chunk.length} bytes -> "${snippet}..."`);
      }

      buffer += chunkStr;

      // Clean leading garbage before UURT or JSON brace if present
      const validStart = buffer.search(/(UURT|\{)/i);
      if (validStart > 0) {
        buffer = buffer.substring(validStart);
      }

      // Extract all complete packets from buffer
      while (buffer.length > 0) {
        // Strategy 1: Check for newline delimiter (\n or \r)
        const nlIdx = buffer.search(/[\r\n]/);
        if (nlIdx !== -1) {
          const frame = buffer.substring(0, nlIdx).trim();
          buffer = buffer.substring(nlIdx + 1).replace(/^[\r\n]+/, '');
          if (frame) {
            processSingleFrame(frame);
          }
          continue;
        }

        // Strategy 2: Check for balanced JSON braces { ... }
        const firstBrace = buffer.indexOf('{');
        if (firstBrace !== -1) {
          let depth = 0;
          let matchEnd = -1;
          for (let i = firstBrace; i < buffer.length; i++) {
            if (buffer[i] === '{') depth++;
            else if (buffer[i] === '}') {
              depth--;
              if (depth === 0) {
                matchEnd = i;
                break;
              }
            }
          }
          if (matchEnd !== -1) {
            // Include UURT,len: header if present before firstBrace
            const uurtIdx = buffer.lastIndexOf('UURT', firstBrace);
            const frameStart = uurtIdx !== -1 ? uurtIdx : firstBrace;
            const frame = buffer.substring(frameStart, matchEnd + 1).trim();
            buffer = buffer.substring(matchEnd + 1);
            if (frame) {
              processSingleFrame(frame);
            }
            continue;
          }
        }

        // Wait for more chunks to finish frame
        break;
      }

      // Safety limit buffer to 1MB (supports large 32KB spectrum frames)
      if (buffer.length > 1048576) {
        buffer = '';
      }
    }

    function processSingleFrame(frameStr) {
      if (DEBUG_SOCKET) {
        const preview = frameStr.substring(0, 80).replace(/[\r\n]+/g, ' ');
        console.log(`📦 [Processing Frame from ${clientAddr}]: ${frameStr.length} bytes -> "${preview}..."`);
      }
      const clientIp = (socket.remoteAddress || '').replace(/^::ffff:/, '').trim() || '127.0.0.1';
      const packet = parseDevicePacket(frameStr, { ip: clientIp, port: socket.remotePort, protocol: 'Raw TCP' });
      if (packet) {
        broadcastTelemetry(packet);
        try { socket.write('+OK\r\n'); } catch (e) {}
      } else if (DEBUG_SOCKET) {
        console.warn(`⚠️ [Unable to parse frame from ${clientAddr}]`);
      }
    }

    // Process the first chunk immediately
    handleIncomingChunk(firstChunk);

    socket.on('data', (chunk) => {
      handleIncomingChunk(chunk);
    });

    let disconnectHandled = false;
    function handleTcpDisconnect(err) {
      if (disconnectHandled) return;
      disconnectHandled = true;
      if (err) {
        console.warn(`TCP socket error (${clientAddr}):`, err.message);
      } else {
        console.log(`⚡ [TCP Device Disconnected from Port ${SOCKET_PORT}]: ${clientAddr}`);
      }
      activeTcpSockets.delete(socket);
      const stillConnected = getConnectedDeviceIps().includes(clientIp);
      broadcastDeviceList();
      // Only notify dashboard of disconnect when NO other active TCP socket remains for this IP
      if (!stillConnected) {
        broadcastTelemetry({
          type: 'device_disconnect',
          source: 'uurt_socket',
          deviceIp: clientIp,
          timestamp: Date.now()
        });
      } else if (DEBUG_SOCKET) {
        console.log(`ℹ️ [Secondary socket closed from ${clientIp}] another socket is still open -> keeping LIVE`);
      }
    }

    socket.on('close', () => handleTcpDisconnect(null));
    socket.on('error', (err) => handleTcpDisconnect(err));
  });
});

socketGateway3000.listen(SOCKET_PORT, HOST, () => {
  console.log(`🔌 [SOCKET GATEWAY]: Port ${SOCKET_PORT} (Supports both WebSocket ws://:${SOCKET_PORT} and Raw TCP Socket:${SOCKET_PORT})`);
});

// ================= 2. PORT 3001: WEB DASHBOARD SERVER ================= //
const webServer3001 = http.createServer(handleHttpRequest);
attachWebSocketServer(webServer3001);

webServer3001.listen(WEB_PORT, HOST, () => {
  const localIps = getLocalIpAddresses();
  console.log(`=======================================================`);
  console.log(`🚀 IMU Human Posture Recognition & UURT Gateway`);
  console.log(`=======================================================`);
  console.log(`👉 Web Dashboard:     http://localhost:${WEB_PORT} (or http://localhost:${SOCKET_PORT})`);
  if (localIps.length > 0) {
    console.log(`📱 LAN Mobile:        http://${localIps[0]}:${WEB_PORT}`);
  }
  console.log(`-------------------------------------------------------`);
  console.log(`🔌 DEVICE TELEMETRY ENDPOINTS (PORT ${SOCKET_PORT}):`);
  console.log(`   + WebSocket:       ws://${localIps[0] || 'localhost'}:${SOCKET_PORT}/ws/imu`);
  console.log(`   + Raw TCP Socket:  ${localIps[0] || 'localhost'}:${SOCKET_PORT}`);
  console.log(`   + HTTP REST API:   POST http://${localIps[0] || 'localhost'}:${SOCKET_PORT}/api/telemetry`);
  console.log(`⚡ Auto-Reload:       Active (SSE)`);
  console.log(`=======================================================`);
});

// Graceful process shutdown
function shutdown() {
  console.log('\nShutting down servers...');
  for (const client of liveReloadClients) {
    try { client.end(); } catch (e) {}
  }
  for (const client of wsClients) {
    try { client.close(); } catch (e) {}
  }
  socketGateway3000.close();
  webServer3001.close();
  httpOn3000.close();
  process.exit(0);
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
