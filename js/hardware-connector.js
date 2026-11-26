/**
 * Hardware Connector for IMU Devices
 * Handles:
 * 1. Built-in Biomechanical Simulator (Walking, Standing, Sitting, Bending, Fall)
 * 2. Web Serial (USB / COM Port for Arduino & ESP32)
 * 3. Web Bluetooth (BLE for ESP32, micro:bit, Nordic UART)
 * 4. Smartphone Native IMU (DeviceMotionEvent & DeviceOrientationEvent)
 */

class HardwareConnector {
  constructor(onDataReceived) {
    this.onDataReceived = onDataReceived; // Callback when fresh packet arrives

    // Current connection source
    this.source = 'simulator'; // 'simulator', 'socket', 'serial', 'bluetooth', 'phone'

    // WebSocket Client properties (Auto-connect to server for real hardware push)
    this.ws = null;
    this.wsConnected = false;
    this.wsReconnectTimer = null;
    this.onSocketStateChange = null;

    // Simulator State
    this.simPreset = 'standing'; // 'standing', 'waist_bent_45', 'waist_bent_90', 'full_squat'
    this.simTimer = null;
    this.simTime = 0;
    this.simNoise = true;
    this.simFallPhase = 0; // for animated fall simulation

    // Manual slider overrides
    this.manualOverride = false;
    this.manualData = {
      ax: 0, ay: 9.81, az: 0,
      gx: 0, gy: 0, gz: 0,
      pitch: 0, roll: 0, yaw: 0
    };

    // Web Serial properties
    this.serialPort = null;
    this.serialReader = null;
    this.serialBuffer = '';

    // Web Bluetooth properties
    this.bleDevice = null;
    this.bleServer = null;
    this.bleCharacteristic = null;

    // Phone Sensors
    this.phoneActive = false;
    this.phoneRaw = {
      ax: 0, ay: 9.81, az: 0,
      gx: 0, gy: 0, gz: 0,
      pitch: 0, roll: 0, yaw: 0
    };
    this.boundDeviceMotion = this.handleDeviceMotion.bind(this);
    this.boundDeviceOrientation = this.handleDeviceOrientation.bind(this);

    // Auto-connect WebSocket on initialization if in browser
    if (typeof window !== 'undefined') {
      setTimeout(() => this.initWebSocket(), 100);
    }
  }

  // ================= WEBSOCKET INGESTION (UURT DEVICE GATEWAY) ================= //

  initWebSocket(customUrl) {
    if (typeof window === 'undefined' || !window.WebSocket) return;

    if (this.ws) {
      try { this.ws.close(); } catch (e) {}
      this.ws = null;
    }

    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    // Connect to matching host and port of the loaded dashboard (supports both :3000 and :3001)
    const defaultUrl = `${protocol}//${window.location.host}/ws/imu`;
    const targetUrl = customUrl || defaultUrl;

    console.log('🔌 [WebSocket Connecting]:', targetUrl);

    try {
      this.ws = new WebSocket(targetUrl);

      this.ws.onopen = () => {
        this.wsConnected = true;
        if (this.onSocketStateChange) this.onSocketStateChange(true, targetUrl);
      };

      this.ws.onmessage = (event) => {
        this.handleWebSocketMessage(event.data);
      };

      this.ws.onclose = () => {
        this.wsConnected = false;
        if (this.onSocketStateChange) this.onSocketStateChange(false, targetUrl);

        clearTimeout(this.wsReconnectTimer);
        this.wsReconnectTimer = setTimeout(() => {
          this.initWebSocket(targetUrl);
        }, 2500);
      };

      this.ws.onerror = () => {
        this.wsConnected = false;
      };
    } catch (e) {
      console.warn('WebSocket init exception:', e.message);
    }
  }

  handleWebSocketMessage(raw) {
    if (!raw) return;

    let packet = null;

    try {
      const obj = typeof raw === 'string' ? JSON.parse(raw) : raw;
      if (obj.type === 'pong') return;
      if (obj.type === 'server_info') {
        if (this.onDataReceived) this.onDataReceived(obj);
        return;
      }
      packet = obj;
    } catch (e) {
      packet = this.parseRawUURTPacket(raw);
    }

    if (!packet) return;

    // Only stop simulator when real device telemetry arrives (not control events like device_list)
    if (packet.type === 'device_telemetry' || packet.source === 'uurt_socket') {
      this.stopSimulator();
      this.source = 'socket';
    }

    if (this.onDataReceived) {
      this.onDataReceived(packet);
    }
  }

  parseRawUURTPacket(str) {
    if (!str || typeof str !== 'string') return null;
    let s = str.trim();

    const uurtMatch = s.match(/UURT\s*,\s*\d+\s*:\s*([\s\S]+)/i) || s.match(/UURT\s*:\s*([\s\S]+)/i);
    if (uurtMatch) s = uurtMatch[1].trim();
    else {
      const brace = s.indexOf('{');
      if (brace !== -1) s = s.substring(brace);
    }

    s = s.replace(/[“”]/g, '"').replace(/,\s*,/g, ',').replace(/,\s*}/g, '}');
    const lastBrace = s.lastIndexOf('}');
    if (lastBrace !== -1) s = s.substring(0, lastBrace + 1);

    let parsed = null;
    try {
      parsed = JSON.parse(s);
    } catch (e) {
      parsed = {};
      const actionMatch = str.match(/"?Action"?\s*:\s*"?([^",}]+)"?/i);
      if (actionMatch) parsed.Action = actionMatch[1].trim();
      const cpsMatch = str.match(/"?(?:cps|count_?rate)"?\s*:\s*"?([^",}]+)"?/i);
      if (cpsMatch) parsed.cps = cpsMatch[1].trim();
      const doseMatch = str.match(/"?(?:doserate|dose_?rate|dose|dr)"?\s*:\s*"?([^",}]+)"?/i);
      if (doseMatch) parsed.doserate = doseMatch[1].trim();
      const neutronMatch = str.match(/"?(?:neutron[a-z_]*|nr)"?\s*:\s*"?([^",}]+)"?/i);
      if (neutronMatch) parsed.neutron = neutronMatch[1].trim();
    }

    // Helper for case-insensitive metric extraction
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

    let rawAction = '';
    const actKey = Object.keys(parsed).find(k => /^action$/i.test(k));
    if (actKey && parsed[actKey] != null) rawAction = String(parsed[actKey]).trim();
    const rawActionUpper = rawAction.toUpperCase().trim().replace(/[-\s]+/g, '_');

    let postureKey = 'unknown';
    let targetPitch = 0.0;
    let targetRoll = 0.0;

    if (rawActionUpper === 'ADJUST' || rawActionUpper === 'WALKING') {
      postureKey = 'adjust';
      targetPitch = 5.0;
    } else if (rawActionUpper === 'LEAN_BACK_LEFT' || rawActionUpper === 'LEAN_LEFT') {
      postureKey = 'lean_back_left';
      targetRoll = -30.0;
    } else if (rawActionUpper === 'LEAN_BACK_RIGHT' || rawActionUpper === 'LEAN_RIGHT') {
      postureKey = 'lean_back_right';
      targetRoll = 30.0;
    } else if (rawActionUpper === 'LEAN_BACK' || rawActionUpper === 'LEANBACK') {
      postureKey = 'lean_back';
      targetPitch = -45.0;
    } else if (rawActionUpper === 'SA4' || rawActionUpper.includes('90')) {
      postureKey = 'waist_bent_90';
      targetPitch = 90.0;
    } else if (rawActionUpper === 'SA3' || rawActionUpper === 'DA2' || rawActionUpper === 'DA5' || rawActionUpper.includes('45')) {
      postureKey = 'waist_bent_45';
      targetPitch = 45.0;
    } else if (rawActionUpper === 'SA5' || rawActionUpper === 'SA6' || rawActionUpper === 'DA3' || rawActionUpper === 'DA6' || rawActionUpper.includes('SQUAT')) {
      postureKey = 'full_squat';
      targetPitch = 20.0;
    } else if (rawActionUpper === 'SA1' || rawActionUpper === 'SA2' || rawActionUpper === 'DA1' || rawActionUpper === 'DA4' || rawActionUpper.includes('STAND')) {
      postureKey = 'standing';
      targetPitch = 1.0;
    }

    return {
      type: 'device_telemetry',
      source: 'uurt_socket',
      cps: rawCps != null ? String(rawCps).trim() : null,
      doserate: rawDose != null ? String(rawDose).trim() : null,
      neutron: rawNeutron != null ? String(rawNeutron).trim() : null,
      calib: Array.isArray(parsed.calib) && parsed.calib.length >= 3 ? parsed.calib : null,
      spc: parsed.spc || '',
      timestamp: parsed.timestamp || Date.now(),
      hasAction: Boolean(rawAction),
      action: rawAction || null,
      posture: rawAction ? postureKey : null,
      pitch: targetPitch,
      roll: targetRoll,
      raw: str
    };
  }

  // ================= SIMULATOR ================= //

  startSimulator(preset = 'standing') {
    this.source = 'simulator';
    this.simPreset = preset;
    this.simTime = 0;
    this.simFallPhase = 0;

    if (this.simTimer) clearInterval(this.simTimer);

    // 50 Hz simulation loop (every 20ms)
    this.simTimer = setInterval(() => {
      this.tickSimulator();
    }, 20);
  }

  stopSimulator() {
    this.source = 'socket';
    if (this.simTimer) {
      clearInterval(this.simTimer);
      this.simTimer = null;
    }
  }

  setSimPreset(preset) {
    this.simPreset = preset;
    this.manualOverride = false;
    this.simTime = 0;
    if (preset === 'fall') {
      this.simFallPhase = 1; // start fall sequence
    }
    // Instantly tick simulator to reflect preset without waiting 20ms
    this.tickSimulator();
  }

  setManualData(field, val) {
    this.manualOverride = true;
    this.manualData[field] = parseFloat(val);
  }

  tickSimulator() {
    this.simTime += 0.02; // dt = 20ms
    const t = this.simTime;
    const noise = this.simNoise ? (Math.random() - 0.5) * 0.15 : 0;
    const gNoise = this.simNoise ? (Math.random() - 0.5) * 1.5 : 0;

    if (this.manualOverride) {
      if (this.onDataReceived) {
        this.onDataReceived({
          ax: this.manualData.ax + noise,
          ay: this.manualData.ay + noise,
          az: this.manualData.az + noise,
          gx: this.manualData.gx + gNoise,
          gy: this.manualData.gy + gNoise,
          gz: this.manualData.gz + gNoise,
          pitch: this.manualData.pitch,
          roll: this.manualData.roll,
          yaw: this.manualData.yaw
        });
      }
      return;
    }

    let ax = 0, ay = 9.81, az = 0;
    let gx = 0, gy = 0, gz = 0;
    let pitch = 0, roll = 0, yaw = 0;

    switch (this.simPreset) {
      case 'standing': {
        // Natural upright standing posture
        ay = 9.81 + 0.05 * Math.sin(0.3 * t) + noise * 0.2;
        ax = 0.04 * Math.sin(0.2 * t) + noise * 0.2;
        az = 0.03 * Math.cos(0.2 * t) + noise * 0.2;
        pitch = 1.0 + 0.5 * Math.sin(0.25 * t);
        roll = 0.4 * Math.cos(0.2 * t);
        yaw = 0;
        gx = gNoise * 0.2;
        gy = gNoise * 0.2;
        gz = gNoise * 0.2;
        break;
      }

      case 'waist_bent_45': {
        // Waist bent 45 degrees forward (moderate stooping)
        const bendAngle = 45.0;
        const rad = (bendAngle * Math.PI) / 180;
        ay = 9.81 * Math.cos(rad) + noise * 0.15;
        az = 9.81 * Math.sin(rad) + noise * 0.15;
        ax = noise * 0.1;
        pitch = bendAngle + 0.5 * Math.sin(0.3 * t);
        roll = 0.8 * Math.cos(0.2 * t);
        yaw = 0;
        gx = gNoise * 0.2;
        gy = gNoise * 0.2;
        gz = gNoise * 0.2;
        break;
      }

      case 'waist_bent_90': {
        // Waist bent 90 degrees forward (deep stooping, torso parallel to floor)
        const bendAngle = 88.0;
        const rad = (bendAngle * Math.PI) / 180;
        ay = 9.81 * Math.cos(rad) + noise * 0.15;
        az = 9.81 * Math.sin(rad) + noise * 0.15;
        ax = noise * 0.1;
        pitch = bendAngle + 0.4 * Math.sin(0.25 * t);
        roll = 0.5 * Math.cos(0.2 * t);
        yaw = 0;
        gx = gNoise * 0.2;
        gy = gNoise * 0.2;
        gz = gNoise * 0.2;
        break;
      }

      case 'full_squat': {
        // Full squat position (deep functional knee and hip flexion)
        const squatPitch = 20.0;
        const rad = (squatPitch * Math.PI) / 180;
        ay = 9.81 * Math.cos(rad) + noise * 0.2;
        az = 9.81 * Math.sin(rad) + noise * 0.2;
        ax = noise * 0.1;
        pitch = squatPitch + 0.6 * Math.sin(0.35 * t);
        roll = 0.6 * Math.cos(0.25 * t);
        yaw = 0;
        gx = gNoise * 0.2;
        gy = gNoise * 0.2;
        gz = gNoise * 0.2;
        break;
      }

      default: {
        ay = 9.81;
        az = 0;
        ax = 0;
        pitch = 0;
        roll = 0;
        yaw = 0;
        break;
      }
    }

    if (this.onDataReceived) {
      this.onDataReceived({ ax, ay, az, gx, gy, gz, pitch, roll, yaw });
    }
  }

  // ================= WEB SERIAL (USB / COM) ================= //

  async connectSerial(baudRate = 115200) {
    if (!('serial' in navigator)) {
      throw new Error('Web Serial API is not supported on this browser! Please use Google Chrome or MS Edge.');
    }

    if (this.simTimer) clearInterval(this.simTimer);
    this.source = 'serial';

    this.serialPort = await navigator.serial.requestPort();
    await this.serialPort.open({ baudRate: parseInt(baudRate, 10) });

    const textDecoder = new TextDecoderStream();
    this.serialPort.readable.pipeTo(textDecoder.writable);
    this.serialReader = textDecoder.readable.getReader();

    this.readSerialLoop();
    return true;
  }

  async readSerialLoop() {
    try {
      while (true) {
        const { value, done } = await this.serialReader.read();
        if (done) break;
        if (value) {
          this.serialBuffer += value;
          const lines = this.serialBuffer.split('\n');
          this.serialBuffer = lines.pop(); // keep last incomplete line

          for (const line of lines) {
            const clean = line.trim();
            if (clean) this.parseHardwareLine(clean);
          }
        }
      }
    } catch (err) {
      console.warn('Serial reader disconnected or error:', err);
    }
  }

  async disconnectSerial() {
    try {
      if (this.serialReader) {
        await this.serialReader.cancel();
        this.serialReader.releaseLock();
      }
      if (this.serialPort) {
        await this.serialPort.close();
      }
    } catch (e) {
      console.error(e);
    }
    this.serialPort = null;
    this.serialReader = null;
    this.startSimulator('standing');
  }

  // ================= WEB BLUETOOTH (BLE) ================= //

  async connectBluetooth() {
    if (!('bluetooth' in navigator)) {
      throw new Error('Web Bluetooth is not supported on this browser! Please use Google Chrome or MS Edge.');
    }

    if (this.simTimer) clearInterval(this.simTimer);
    this.source = 'bluetooth';

    // Standard Nordic UART Service UUID & custom IMU services
    const UART_SERVICE_UUID = '6e400001-b5a3-f393-e0a9-e50e24dcca9e';
    const UART_TX_UUID = '6e400003-b5a3-f393-e0a9-e50e24dcca9e';

    this.bleDevice = await navigator.bluetooth.requestDevice({
      acceptAllDevices: true,
      optionalServices: [UART_SERVICE_UUID, 'battery_service', 'device_information']
    });

    this.bleServer = await this.bleDevice.gatt.connect();
    const service = await this.bleServer.getPrimaryService(UART_SERVICE_UUID);
    this.bleCharacteristic = await service.getCharacteristic(UART_TX_UUID);

    await this.bleCharacteristic.startNotifications();
    const decoder = new TextDecoder();
    let bleBuffer = '';

    this.bleCharacteristic.addEventListener('characteristicvaluechanged', (event) => {
      const val = decoder.decode(event.target.value);
      bleBuffer += val;
      const lines = bleBuffer.split('\n');
      bleBuffer = lines.pop();
      for (const line of lines) {
        const clean = line.trim();
        if (clean) this.parseHardwareLine(clean);
      }
    });

    this.bleDevice.addEventListener('gattserverdisconnected', () => {
      console.warn('BLE Device disconnected');
      this.startSimulator('standing');
    });

    return this.bleDevice.name || 'BLE Device';
  }

  async disconnectBluetooth() {
    if (this.bleDevice && this.bleDevice.gatt.connected) {
      this.bleDevice.gatt.disconnect();
    }
    this.bleDevice = null;
    this.startSimulator('standing');
  }

  // ================= PHONE SENSORS ================= //

  async enablePhoneSensors() {
    if (this.simTimer) clearInterval(this.simTimer);
    this.source = 'phone';

    // iOS 13+ permission request
    if (typeof DeviceMotionEvent !== 'undefined' && typeof DeviceMotionEvent.requestPermission === 'function') {
      const response = await DeviceMotionEvent.requestPermission();
      if (response !== 'granted') {
        throw new Error('Motion sensor permission was denied.');
      }
    }
    if (typeof DeviceOrientationEvent !== 'undefined' && typeof DeviceOrientationEvent.requestPermission === 'function') {
      await DeviceOrientationEvent.requestPermission();
    }

    window.addEventListener('devicemotion', this.boundDeviceMotion);
    window.addEventListener('deviceorientation', this.boundDeviceOrientation);
    this.phoneActive = true;
    return true;
  }

  disablePhoneSensors() {
    window.removeEventListener('devicemotion', this.boundDeviceMotion);
    window.removeEventListener('deviceorientation', this.boundDeviceOrientation);
    this.phoneActive = false;
    this.startSimulator('standing');
  }

  handleDeviceMotion(event) {
    if (this.source !== 'phone') return;
    const acc = event.accelerationIncludingGravity || event.acceleration;
    const rot = event.rotationRate;

    if (acc) {
      // In mobile coordinate system: x=right, y=up, z=out of screen
      this.phoneRaw.ax = acc.x || 0;
      this.phoneRaw.ay = acc.y || 9.81;
      this.phoneRaw.az = acc.z || 0;
    }

    if (rot) {
      this.phoneRaw.gx = rot.alpha || 0; // z
      this.phoneRaw.gy = rot.beta || 0;  // x
      this.phoneRaw.gz = rot.gamma || 0; // y
    }

    if (this.onDataReceived) {
      this.onDataReceived({ ...this.phoneRaw });
    }
  }

  handleDeviceOrientation(event) {
    if (this.source !== 'phone') return;
    // Beta = Pitch [-180, 180]
    // Gamma = Roll [-90, 90]
    // Alpha = Yaw [0, 360]
    if (event.beta !== null) this.phoneRaw.pitch = event.beta;
    if (event.gamma !== null) this.phoneRaw.roll = event.gamma;
    if (event.alpha !== null) this.phoneRaw.yaw = event.alpha;
  }

  // ================= PARSER FOR SERIAL / BLE ================= //

  parseHardwareLine(line) {
    // Supports JSON: {"ax":1.2, "ay":9.8, "az":0.2, "gx":..., "pitch":...}
    if (line.startsWith('{') && line.endsWith('}')) {
      try {
        const obj = JSON.parse(line);
        if (this.onDataReceived) this.onDataReceived(obj);
        return;
      } catch (e) {}
    }

    // Supports CSV format:
    // Format A (6 values): ax, ay, az, gx, gy, gz
    // Format B (9 values): ax, ay, az, gx, gy, gz, pitch, roll, yaw
    // Format C (3 values): pitch, roll, yaw
    const parts = line.split(/[,\s]+/).map(v => parseFloat(v));
    if (parts.length >= 6) {
      const data = {
        ax: parts[0],
        ay: parts[1],
        az: parts[2],
        gx: parts[3],
        gy: parts[4],
        gz: parts[5]
      };
      if (parts.length >= 9) {
        data.pitch = parts[6];
        data.roll = parts[7];
        data.yaw = parts[8];
      }
      if (this.onDataReceived) this.onDataReceived(data);
    } else if (parts.length === 3) {
      if (this.onDataReceived) {
        this.onDataReceived({
          pitch: parts[0],
          roll: parts[1],
          yaw: parts[2]
        });
      }
    }
  }
}

// Export for browser
if (typeof window !== 'undefined') {
  window.HardwareConnector = HardwareConnector;
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = HardwareConnector;
}
