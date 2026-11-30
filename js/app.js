/**
 * Main Application Orchestrator for IMU Posture Recognition Demo Dashboard
 * Streamlined demo coordinator: manages signal processing, posture classification,
 * illustration visualization, audio feedback, demo preset interactions, and connection lifecycle.
 * Supported Languages: English (Default) & Korean (KO)
 * Theme: Fixed Light Mode
 */

document.addEventListener('DOMContentLoaded', () => {
  // 1. Core Services Initialization
  const sound = new SoundFX();
  const themeManager = new ThemeManager();
  themeManager.init();

  // App Language State (Default: English)
  let currentLang = 'en';
  window.currentLang = currentLang;

  // Components
  const imuEngine = new IMUEngine();
  const visualizer = new PostureVisualizer('posture-svg-stage', null, null);

  // Show Detail checkbox (default: unchecked -> clean human figure only)
  const checkPostureDetail = document.getElementById('check-posture-detail');
  if (checkPostureDetail) {
    let savedDetail = false;
    try {
      savedDetail = localStorage.getItem('imu_show_posture_detail') === 'true';
    } catch (e) {}
    checkPostureDetail.checked = savedDetail;
    visualizer.setShowDetail(savedDetail);

    checkPostureDetail.addEventListener('change', (e) => {
      const enabled = e.target.checked;
      sound.playClick();
      visualizer.setShowDetail(enabled);
      try {
        localStorage.setItem('imu_show_posture_detail', String(enabled));
      } catch (err) {}
    });
  }

  // Telemetry in-memory log for CSV export
  let dataLogHistory = [];
  const MAX_LOG_ROWS = 500;

  // Device Connection Lifecycle State & 2-Stage Grace Period (3-5s Loading before Disconnect)
  let isDeviceLive = false;
  let isDeviceReconnecting = false;
  let deviceWatchdogTimer = null;
  let disconnectGraceTimer = null;
  let unrecognizedLoadingTimer = null;
  const HEARTBEAT_TIMEOUT_MS = 4500;          // 4.5s without packet -> Enter Reconnecting Loading State (safe for 1–4s streams)
  const RECONNECT_GRACE_MS = 5500;            // 5.5s grace period (10s total) before officially declaring Disconnected
  const UNRECOGNIZED_LOADING_DELAY_MS = 10000; // 10s continuous unrecognized Action / RAW_FRAME before showing Loading overlay
  const DEVICE_EXPIRATION_TIMEOUT_MS = 2 * 60 * 1000; // 2 minutes (120,000 ms) inactivity -> purge from live menu
  const DEVICE_CLEANUP_INTERVAL_MS = 5 * 1000;        // Sweep every 5 seconds to refresh expired devices

  // Multi-Device Registry & Active Selection State
  let connectedDeviceIps = [];
  let activeServerDeviceIps = new Set(); // IPs currently holding an open TCP socket on Port 3000
  let selectedDeviceIp = null;
  const deviceDataStore = new Map(); // ip -> { packet, lastSeen }

  // Zero-Latency Action State Registry (per device IP)
  // Smooth 60fps skeletal interpolation in PostureVisualizer naturally absorbs transient glitches
  // without needing multi-frame debounce delay, delivering instant action response.
  const actionStabilityStore = new Map();    // ip -> { confirmedAction: string|null, lastTs: number }
  const lastValidActionStore = new Map();    // ip -> last recognized Action string (e.g. 'SA1')
  const unrecognizedActionStore = new Map(); // ip -> { startedAt: number, lastAction: string }
  let lastRenderedUiKey = null;              // Tracks last rendered UI state to avoid redundant DOM repaints
  let lastLiveDevPort = null;                // Avoids redundant DOM updates on high-rate streams

  // Socket Server Host Tracking & Header Indicator
  const initialHost = window.location.hostname || '127.0.0.1';
  let socketServerAddress = (initialHost === 'localhost' || initialHost === '127.0.0.1') ? '127.0.0.1:3000' : `${initialHost}:3000`;
  let isSocketServerConnected = false;

  function updateSocketHeaderUI() {
    const headerContainer = document.getElementById('connection-source-container');
    const headerDot = document.getElementById('connection-source-dot');
    const headerBadge = document.getElementById('connection-source-badge');
    const isLight = document.documentElement.classList.contains('light');

    if (headerBadge) {
      headerBadge.innerText = socketServerAddress;
    }

    if (isSocketServerConnected) {
      if (headerContainer) {
        headerContainer.className = isLight
          ? 'flex items-center gap-1.5 sm:gap-2 px-2.5 sm:px-3 py-1 rounded-full bg-cyan-500/10 border border-cyan-500/30 text-xs transition-all duration-300 shadow-xs'
          : 'flex items-center gap-1.5 sm:gap-2 px-2.5 sm:px-3 py-1 rounded-full bg-slate-900 border border-slate-800 text-xs transition-all duration-300 shadow-xs';
      }
      if (headerDot) {
        headerDot.className = 'w-2 h-2 rounded-full bg-emerald-500 beacon-dot';
      }
      if (headerBadge) {
        headerBadge.className = 'font-mono text-cyan-700 dark:text-cyan-300 font-bold text-xs truncate';
      }
    } else {
      if (headerContainer) {
        headerContainer.className = 'flex items-center gap-1.5 sm:gap-2 px-2.5 sm:px-3 py-1 rounded-full bg-red-500/10 border border-red-500/30 text-xs transition-all duration-300 shadow-xs';
      }
      if (headerDot) {
        headerDot.className = 'w-2 h-2 rounded-full bg-red-500 beacon-dot';
      }
      if (headerBadge) {
        headerBadge.className = 'font-mono text-red-500 font-bold text-xs truncate';
      }
    }
  }

  function updateDeviceListUI() {
    const isKo = (currentLang === 'ko');
    const select = document.getElementById('device-ip-select');
    const countBadge = document.getElementById('device-count-badge');
    const ipBox = document.getElementById('device-ip-box');
    const unit = isKo ? '대' : 'dev';

    if (countBadge) {
      countBadge.innerText = `${connectedDeviceIps.length} ${unit}`;
    }

    if (!select) return;

    // Case 1: No devices connected or all expired (>2m)
    if (connectedDeviceIps.length === 0) {
      select.innerHTML = `<option value="" disabled selected>${isKo ? '연결된 기기 없음' : 'No Devices'}</option>`;
      selectedDeviceIp = null;
      if (ipBox) {
        ipBox.classList.remove('connected', 'reconnecting');
        ipBox.classList.add('disconnected');
      }
      return;
    }

    // Default to first connected device if not selected or current selection disappeared
    if (!selectedDeviceIp || !connectedDeviceIps.includes(selectedDeviceIp)) {
      selectedDeviceIp = connectedDeviceIps[0];
    }

    // Populate options (clean IP address, no default label)
    let html = '';
    connectedDeviceIps.forEach((ip) => {
      const isSelected = (ip === selectedDeviceIp);
      html += `<option value="${ip}" ${isSelected ? 'selected' : ''}>${ip}</option>`;
    });
    select.innerHTML = html;
    select.value = selectedDeviceIp;
  }

  // Periodic Sweeper: Removes devices that have been inactive/disconnected for > 2 minutes (120 seconds)
  function cleanupExpiredDevices() {
    const now = Date.now();
    let listChanged = false;
    const remainingIps = [];

    connectedDeviceIps.forEach(ip => {
      const data = deviceDataStore.get(ip);
      const lastSeen = (data && data.lastSeen) ? data.lastSeen : 0;
      const inactiveDuration = now - lastSeen;

      if (inactiveDuration > DEVICE_EXPIRATION_TIMEOUT_MS) {
        console.warn(`🗑️ [Device Expired]: Device IP "${ip}" inactive for ${Math.round(inactiveDuration / 1000)}s (>2m). Cleared from live dropdown.`);
        deviceDataStore.delete(ip);
        actionStabilityStore.delete(ip);
        lastValidActionStore.delete(ip);
        unrecognizedActionStore.delete(ip);
        listChanged = true;
      } else {
        remainingIps.push(ip);
      }
    });

    if (listChanged) {
      connectedDeviceIps = remainingIps;
      console.log(`📋 [Live Devices Updated]: ${connectedDeviceIps.length} active device(s) remaining: [${connectedDeviceIps.join(', ')}]`);

      // If the currently selected device was expired and removed:
      if (!selectedDeviceIp || !connectedDeviceIps.includes(selectedDeviceIp)) {
        if (connectedDeviceIps.length > 0) {
          selectedDeviceIp = connectedDeviceIps[0];
          console.log(`🔄 [Auto-Switched Device]: Switched to live device IP: ${selectedDeviceIp}`);
          const cached = deviceDataStore.get(selectedDeviceIp);
          if (cached && cached.packet) {
            handleUURTDevicePacket(cached.packet, true);
          }
        } else {
          selectedDeviceIp = null;
          console.log(`⚠️ [No Live Devices]: All devices expired after 2 minutes. Resetting dashboard to Disconnected.`);
          setDisconnectedState();
        }
      }

      updateDeviceListUI();
    }
  }

  // Periodic background sweeper running every 5 seconds
  setInterval(cleanupExpiredDevices, DEVICE_CLEANUP_INTERVAL_MS);

  // Device selection change event listener
  const deviceSelectEl = document.getElementById('device-ip-select');
  if (deviceSelectEl) {
    deviceSelectEl.addEventListener('change', (e) => {
      const newIp = e.target.value;
      if (!newIp || newIp === selectedDeviceIp) return;
      console.log(`🔄 [Device Switch]: User selected device IP: ${newIp}`);
      clearTimeout(unrecognizedLoadingTimer);
      unrecognizedLoadingTimer = null;
      selectedDeviceIp = newIp;

      // Immediately render cached data of this device if available
      const cached = deviceDataStore.get(selectedDeviceIp);
      if (cached && cached.packet) {
        handleUURTDevicePacket(cached.packet, true);
      }
    });
  }

  // 2. Hardware Connector & Packet Processing Pipeline
  const connector = new HardwareConnector((packet) => {
    // 0. Server Info packet (Socket IP & Port)
    if (packet && packet.type === 'server_info') {
      if (packet.socketAddress) {
        socketServerAddress = packet.socketAddress;
      } else if (packet.socketIp) {
        socketServerAddress = `${packet.socketIp}:${packet.socketPort || 3000}`;
      }
      isSocketServerConnected = true;
      updateSocketHeaderUI();
      return;
    }

    // 1. Device list update from server
    if (packet && packet.type === 'device_list') {
      console.log('📋 [Device List from Server]:', packet.devices);
      if (Array.isArray(packet.devices)) {
        activeServerDeviceIps = new Set(packet.devices);
        packet.devices.forEach(ip => {
          if (!connectedDeviceIps.includes(ip)) {
            connectedDeviceIps.push(ip);
          }
          if (!deviceDataStore.has(ip)) {
            deviceDataStore.set(ip, { packet: null, lastSeen: Date.now() });
          }
        });
        // If current selection is empty, missing, OR offline while another TCP device is active -> auto-select active device
        if (
          !selectedDeviceIp ||
          !connectedDeviceIps.includes(selectedDeviceIp) ||
          (!isDeviceLive && !activeServerDeviceIps.has(selectedDeviceIp) && packet.devices.length > 0)
        ) {
          selectedDeviceIp = packet.devices.length > 0 ? packet.devices[0] : (connectedDeviceIps[0] || null);
        }
        updateDeviceListUI();
        if (!selectedDeviceIp) {
          setDisconnectedState();
        }
      }
      return;
    }

    // 2. Explicit disconnect notification from server
    if (packet && packet.type === 'device_disconnect') {
      console.warn('⚡ [Device Disconnected Event from Gateway]:', packet);
      const disconnectedIp = packet.deviceIp;
      if (disconnectedIp) {
        activeServerDeviceIps.delete(disconnectedIp);
      }
      // Note: We do NOT immediately purge the IP from connectedDeviceIps here!
      // The device remains in the dropdown for 2 minutes to allow reconnecting.
      // After 2 minutes of no packets, cleanupExpiredDevices() sweeps and removes it.
      if (!disconnectedIp || disconnectedIp === selectedDeviceIp) {
        clearTimeout(deviceWatchdogTimer);
        clearTimeout(disconnectGraceTimer);
        if (isDeviceLive) {
          // Note: setReconnectingState() arms disconnectGraceTimer internally (do NOT double-schedule!)
          setReconnectingState();
        } else {
          setDisconnectedState();
        }
      }
      return;
    }

    // 3. Telemetry packet from device
    if (packet.source === 'uurt_socket' || packet.type === 'device_telemetry') {
      handleUURTDevicePacket(packet);
      return;
    }

    // Process raw sensor data through kinematic filter and classification engine
    const result = imuEngine.update(packet);

    // Update Posture Illustration
    visualizer.setPosture(result.posture);

    // Update UI numerical telemetry values
    updateTelemetryUI(result);

    // Buffer packet for CSV export
    if (dataLogHistory.length < MAX_LOG_ROWS) {
      dataLogHistory.push({
        time: new Date().toLocaleTimeString(),
        posture: result.posture,
        confidence: result.confidence,
        ax: result.filtered.ax.toFixed(2),
        ay: result.filtered.ay.toFixed(2),
        az: result.filtered.az.toFixed(2),
        pitch: result.filtered.pitch.toFixed(1),
        roll: result.filtered.roll.toFixed(1)
      });
    }
  });

  // Valid Recognized Actions from IMU_Research.pptx (Slide 6 & Slide 7)
  const VALID_DEVICE_ACTIONS = [
    'SA1', 'SA2', 'SA3', 'SA4', 'SA5', 'SA6',
    'DA1', 'DA2', 'DA3', 'DA4', 'DA5', 'DA6',
    'LEAN_LEFT',
    'LEAN_RIGHT',
    'LEAN_BACK',
    'LEAN_BACK_LEFT',
    'LEAN_BACK_RIGHT'
  ];

  // Transitional / intermediate device actions that indicate posture is changing -> ignored on 2D visualizer
  const IGNORED_TRANSITION_ACTIONS = ['ADJUST'];

  // Helper to show/hide loading spinner overlay on top of posture image
  function setPostureLoadingOverlay(show, actionStr) {
    const overlay = document.getElementById('posture-loading-overlay');
    const actionTag = document.getElementById('posture-loading-action-tag');
    if (!overlay) return;
    if (show) {
      overlay.classList.remove('hidden');
      if (actionTag) actionTag.innerText = actionStr || '--';
    } else {
      overlay.classList.add('hidden');
    }
  }
  window.setPostureLoadingOverlay = setPostureLoadingOverlay;

  // Helper to show/hide standby overlay when device is not connected yet
  function setStandbyOverlay(show) {
    const overlay = document.getElementById('posture-standby-overlay');
    if (!overlay) return;
    if (show) {
      overlay.classList.remove('hidden');
    } else {
      overlay.classList.add('hidden');
    }
  }
  window.setStandbyOverlay = setStandbyOverlay;

  // ================= 2-STAGE RECONNECTING STATE (3-5s GRACE PERIOD WITH LOADING STATE) ================= //
  function setReconnectingState() {
    if (!isDeviceLive || isDeviceReconnecting) return;
    isDeviceReconnecting = true;
    lastRenderedUiKey = null;
    const isKo = (currentLang === 'ko');
    const loadingText = isKo ? '재연결 중...' : 'Reconnecting...';

    console.warn('⏳ [Connection Weak]: Entering 4s Reconnecting Grace Period...');

    // 1. Device Action Badge -> Amber Loading Pill with Ping Indicator
    const actionBadge = document.getElementById('device-action-badge');
    const actionDot = document.getElementById('device-action-dot');
    const actionVal = document.getElementById('device-action-val');

    if (actionBadge) {
      actionBadge.className = 'px-3 py-1 rounded-full font-mono text-xs sm:text-sm font-semibold bg-amber-500/15 text-amber-700 dark:text-amber-400 border border-amber-500/40 flex items-center gap-2 shadow-sm transition-all duration-300';
    }
    if (actionDot) {
      actionDot.className = 'w-2 h-2 sm:w-2.5 sm:h-2.5 rounded-full bg-amber-500 animate-ping';
    }
    if (actionVal) {
      actionVal.innerText = loadingText;
      actionVal.className = 'text-amber-700 dark:text-amber-400 font-bold font-mono';
    }

    // 2. UURT Bar -> Amber Pulse
    const uurtDot = document.getElementById('uurt-socket-dot');
    const uurtRadio = document.getElementById('uurt-radio-icon');
    const ipBox = document.getElementById('device-ip-box');

    if (uurtDot) {
      uurtDot.className = 'w-2.5 h-2.5 rounded-full bg-amber-500 beacon-dot shrink-0';
    }
    if (uurtRadio) {
      uurtRadio.className = 'w-4 h-4 text-amber-500 animate-pulse';
    }
    if (ipBox) {
      ipBox.classList.remove('connected', 'disconnected');
      ipBox.classList.add('reconnecting');
    }

    // 3. Posture Confidence Pill -> Signal Weak
    const confPill = document.getElementById('posture-confidence-pill');
    if (confPill) {
      confPill.className = 'text-[10px] sm:text-[11px] text-amber-600 dark:text-amber-400 font-mono font-semibold truncate';
      setValText('posture-confidence', isKo ? '신호 약함' : 'Signal Weak');
    }

    // Arm Grace Period Countdown: If 4s elapse with no packets, officially disconnect!
    clearTimeout(disconnectGraceTimer);
    disconnectGraceTimer = setTimeout(() => {
      console.warn('❌ [Grace Period Expired]: No response after 4s -> Officially Disconnected.');
      isDeviceReconnecting = false;
      setDisconnectedState();
    }, RECONNECT_GRACE_MS);
  }
  window.setReconnectingState = setReconnectingState;

  // ================= DEVICE DISCONNECTED STATE (ALL ICONS & LIVE EFFECTS TURN RED) ================= //
  function setDisconnectedState() {
    clearTimeout(deviceWatchdogTimer);
    clearTimeout(disconnectGraceTimer);
    clearTimeout(unrecognizedLoadingTimer);
    unrecognizedLoadingTimer = null;
    isDeviceLive = false;
    isDeviceReconnecting = false;
    lastRenderedUiKey = null;
    if (selectedDeviceIp) {
      actionStabilityStore.delete(selectedDeviceIp);
      lastValidActionStore.delete(selectedDeviceIp);
      unrecognizedActionStore.delete(selectedDeviceIp);
    } else {
      actionStabilityStore.clear();
      lastValidActionStore.clear();
      unrecognizedActionStore.clear();
    }
    const isKo = (currentLang === 'ko');

    // 1. Refresh Header Socket IP Indicator
    updateSocketHeaderUI();

    // 2. UURT Device Telemetry Bar -> Turn Red
    const uurtDot = document.getElementById('uurt-socket-dot');
    const uurtRadio = document.getElementById('uurt-radio-icon');
    const ipBox = document.getElementById('device-ip-box');

    if (uurtDot) {
      uurtDot.className = 'w-2.5 h-2.5 rounded-full bg-red-500 beacon-dot shrink-0';
    }
    if (uurtRadio) {
      uurtRadio.className = 'w-4 h-4 text-red-500 animate-pulse';
    }
    if (ipBox) {
      ipBox.classList.remove('connected', 'reconnecting');
      ipBox.classList.add('disconnected');
    }
    setValText('device-port-val', 'TCP :3000');

    // 3. Central Posture Recognition Result Header -> Turn Red
    const postureHeaderIcon = document.getElementById('posture-header-icon');
    const actionBadge = document.getElementById('device-action-badge');
    const actionDot = document.getElementById('device-action-dot');
    const actionVal = document.getElementById('device-action-val');

    if (postureHeaderIcon) {
      postureHeaderIcon.className = 'w-4 h-4 text-red-500';
    }
    if (actionBadge) {
      actionBadge.className = 'px-3 py-1 rounded-full font-mono text-xs sm:text-sm font-semibold bg-red-500/10 text-red-500 border border-red-500/30 flex items-center gap-2 shadow-sm transition-all duration-300';
    }
    if (actionDot) {
      actionDot.className = 'w-2 h-2 sm:w-2.5 sm:h-2.5 rounded-full bg-red-500 beacon-dot';
    }
    if (actionVal) {
      actionVal.innerText = isKo ? '연결 끊김' : 'Disconnected';
      actionVal.className = 'text-red-500 font-bold font-mono';
    }

    // 4. Current Posture Metric Card -> Turn Red / Idle
    const confPill = document.getElementById('posture-confidence-pill');
    if (confPill) {
      confPill.className = 'text-[10px] sm:text-[11px] text-red-400 font-mono font-semibold truncate';
    }

    setValText('current-posture-name', '--');
    setValText('posture-confidence', '--%');
    setValText('card-cps-val', '--');
    setValText('card-doserate-val', '--');
    setValText('card-neutron-val', '--');

    // 5. Standby Overlay -> Red Alert Themed
    const standbyIconBox = document.getElementById('standby-icon-box');
    const standbyPingRing = document.getElementById('standby-ping-ring');
    const standbyRadioIcon = document.getElementById('standby-radio-icon');
    const standbyStatusPill = document.getElementById('standby-status-pill');
    const standbyStatusDot = document.getElementById('standby-status-dot');
    const standbyStatusText = document.getElementById('standby-status-text');
    const standbyDescText = document.getElementById('standby-desc-text');

    if (standbyIconBox) standbyIconBox.className = 'w-16 h-16 rounded-2xl bg-slate-900/95 border border-red-500/50 flex items-center justify-center text-red-500 shadow-xl relative';
    if (standbyPingRing) standbyPingRing.className = 'w-14 h-14 rounded-full bg-red-500/20 animate-ping absolute';
    if (standbyRadioIcon) standbyRadioIcon.className = 'w-8 h-8 text-red-500 animate-pulse relative z-10';
    if (standbyStatusPill) standbyStatusPill.className = 'inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-slate-900/90 border border-red-500/40 text-red-400 text-xs font-semibold shadow-sm';
    if (standbyStatusDot) standbyStatusDot.className = 'w-2 h-2 rounded-full bg-red-500 animate-ping';
    if (standbyStatusText) standbyStatusText.innerText = isKo ? '기기 연결 끊김 (대기 중)' : 'Device Disconnected (Standby)';
    if (standbyDescText) standbyDescText.innerText = isKo ? '기기와의 연결이 끊어졌습니다. 포트 3000으로 기기를 다시 연결하거나 아래 시뮬레이터를 사용하세요.' : 'Device connection lost. Connect device to Port 3000 or use the simulator below.';

    setStandbyOverlay(true);
    setPostureLoadingOverlay(false);
    updateActivePresetButton('');

    if (window.lucide) lucide.createIcons();
  }
  window.setDisconnectedState = setDisconnectedState;
  window.setIdleState = setDisconnectedState; // backward compatibility

  // ================= DEVICE CONNECTED LIVE STATE (RESTORE GREEN/CYAN THEME) ================= //
  function setConnectedLiveState(actionStr, devIp, devPort, needsTransition = true) {
    const portLabel = devPort || 'TCP :3000';
    // Fast path: already live and not recovering -> skip redundant DOM & Lucide work for minimum latency
    if (!needsTransition && isDeviceLive) {
      if (portLabel !== lastLiveDevPort) {
        lastLiveDevPort = portLabel;
        setValText('device-port-val', portLabel);
      }
      return;
    }

    isDeviceLive = true;
    lastLiveDevPort = portLabel;

    // 1. Refresh Header Socket IP Indicator
    updateSocketHeaderUI();

    // 2. UURT Device Telemetry Bar -> Green / Cyan
    const uurtDot = document.getElementById('uurt-socket-dot');
    const uurtRadio = document.getElementById('uurt-radio-icon');
    const ipBox = document.getElementById('device-ip-box');

    if (uurtDot) {
      uurtDot.className = 'w-2.5 h-2.5 rounded-full bg-emerald-500 beacon-dot shrink-0';
    }
    if (uurtRadio) {
      uurtRadio.className = 'w-4 h-4 text-cyan-400 animate-pulse';
    }
    if (ipBox) {
      ipBox.classList.remove('disconnected', 'reconnecting');
      ipBox.classList.add('connected');
    }
    setValText('device-port-val', portLabel);

    // 3. Central Posture Result Header -> Cyan (only set placeholder text if not already rendered live)
    const postureHeaderIcon = document.getElementById('posture-header-icon');
    const actionBadge = document.getElementById('device-action-badge');
    const actionDot = document.getElementById('device-action-dot');
    const actionVal = document.getElementById('device-action-val');

    if (postureHeaderIcon) {
      postureHeaderIcon.className = 'w-4 h-4 text-cyan-500';
    }
    if (!lastRenderedUiKey) {
      if (actionBadge) {
        actionBadge.className = 'px-3 py-1 rounded-full font-mono text-xs sm:text-sm font-semibold bg-cyan-500/15 text-cyan-700 dark:text-cyan-400 border border-cyan-500/40 flex items-center gap-2 shadow-sm transition-all duration-300';
      }
      if (actionDot) {
        actionDot.className = 'w-2 h-2 sm:w-2.5 sm:h-2.5 rounded-full bg-cyan-500 beacon-dot';
      }
      if (actionVal) {
        actionVal.innerText = actionStr || '--';
        actionVal.className = 'text-cyan-700 dark:text-cyan-300 font-bold font-mono';
      }
    }

    const confPill = document.getElementById('posture-confidence-pill');
    if (confPill) {
      confPill.className = 'text-[10px] sm:text-[11px] text-cyan-400 font-mono font-semibold truncate';
    }

    setStandbyOverlay(false);
  }

  function firstDefined(...vals) {
    for (let i = 0; i < vals.length; i++) {
      if (vals[i] != null && vals[i] !== '') return vals[i];
    }
    return null;
  }

  /**
   * Zero-latency Action pass-through per device IP.
   * Immediately reflects every incoming Action on the very first packet so UI & 2D rig
   * begin transitioning with minimal possible latency.
   */
  function stabilizeDeviceAction(devIp, candidateAction) {
    if (!candidateAction) return null;
    actionStabilityStore.set(devIp, {
      confirmedAction: candidateAction,
      lastTs: Date.now()
    });
    return candidateAction;
  }

  function resolvePostureFromAction(act) {
    const a = String(act || '').toUpperCase().trim().replace(/[-\s]+/g, '_');
    if (a === 'ADJUST' || a === 'WALKING') return 'ADJUST';
    if (a === 'LEAN_LEFT' || a === 'LEAN_BACK_LEFT') return 'LEAN_LEFT';
    if (a === 'LEAN_RIGHT' || a === 'LEAN_BACK_RIGHT') return 'LEAN_RIGHT';
    if (a === 'LEAN_BACK') return 'LEAN_BACK';
    if (['SA1', 'SA2', 'DA1', 'DA4', 'STANDING'].includes(a)) return 'STANDING';
    if (['SA3', 'DA2', 'DA5', 'WAIST_BENT_45'].includes(a)) return 'WAIST_BENT_45';
    if (['SA4', 'WAIST_BENT_90'].includes(a)) return 'WAIST_BENT_90';
    if (['SA5', 'SA6', 'DA3', 'DA6', 'FULL_SQUAT'].includes(a)) return 'FULL_SQUAT';
    return 'STANDING';
  }

  function renderRecognizedPostureUI(actionUpper, pkt = null) {
    setPostureLoadingOverlay(false);

    const targetPosture = resolvePostureFromAction(actionUpper);

    if (visualizer) {
      visualizer.setPosture(targetPosture, false, actionUpper);
    }

    triggerPostureChangeUI(targetPosture, 99, actionUpper);

    const targetPitch = targetPosture === 'STANDING' ? 2.0 :
                        targetPosture === 'WAIST_BENT_45' ? 45.0 :
                        targetPosture === 'WAIST_BENT_90' ? 88.0 :
                        targetPosture === 'LEAN_BACK' ? -45.0 :
                        targetPosture === 'ADJUST' ? 5.0 : 20.0;
    const targetRoll = targetPosture === 'LEAN_LEFT' ? -35.0 :
                       targetPosture === 'LEAN_RIGHT' ? 35.0 : 0.0;

    if (imuEngine) {
      imuEngine.filtered.pitch = targetPitch;
      imuEngine.filtered.roll = targetRoll;
      imuEngine.currentPosture = targetPosture;
      imuEngine.confidence = 99;
    }

    const currentPitch = (pkt && pkt.pitch != null) ? Number(pkt.pitch) : targetPitch;
    const currentRoll = (pkt && pkt.roll != null) ? Number(pkt.roll) : targetRoll;

    setValText('val-pitch', currentPitch.toFixed(1) + '°');
    setValText('val-roll', currentRoll.toFixed(1) + '°');
    setValText('posture-confidence', '99%');
  }

  function renderUnrecognizedLoadingUI(actionUpper) {
    const isKo = (currentLang === 'ko');
    setPostureLoadingOverlay(true, actionUpper || '--');

    const cardName = document.getElementById('current-posture-name');
    if (cardName) cardName.innerText = isKo ? '자세 분석 중...' : 'Analyzing Posture...';

    const actionBadge = document.getElementById('device-action-badge');
    const actionDot = document.getElementById('device-action-dot');
    const actionVal = document.getElementById('device-action-val');

    if (actionBadge) {
      actionBadge.className = 'px-3 py-1 rounded-full font-mono text-xs sm:text-sm font-semibold bg-amber-500/15 text-amber-600 border border-amber-500/40 flex items-center gap-2 shadow-sm transition-all duration-300';
    }
    if (actionDot) {
      actionDot.className = 'w-2 h-2 sm:w-2.5 sm:h-2.5 rounded-full bg-amber-400 animate-ping';
    }
    if (actionVal) {
      actionVal.innerText = isKo ? `분석 중... (${actionUpper || '?'})` : `Analyzing... (${actionUpper || '?'})`;
      actionVal.className = 'text-amber-600 font-bold font-mono';
    }

    setValText('posture-confidence', '--%');
    updateActivePresetButton('');
  }

  // Handle live incoming packets from UURT Device
  function handleUURTDevicePacket(pkt, forceRender = false) {
    if (connector) {
      connector.stopSimulator();
    }

    const now = Date.now();
    const isKo = (currentLang === 'ko');
    const devIp = pkt.deviceIp || (pkt.source === 'simulator' ? (isKo ? '내부 시뮬레이터' : 'Internal Simulator') : '127.0.0.1');

    // Merge partial telemetry streams per device IP:
    // High-frequency IMU motion packets (10Hz) do NOT contain cps/doserate/neutron,
    // while UURT packets (1Hz) carry radiation metrics. Preserve last known values!
    const prevEntry = deviceDataStore.get(devIp) || {};
    const pktCps = firstDefined(pkt.cps, pkt.CPS);
    const pktDose = firstDefined(pkt.doserate, pkt.doseRate, pkt.dose);
    const pktNeutron = firstDefined(pkt.neutron, pkt.Neutron);
    const pktCalib = (Array.isArray(pkt.calib) && pkt.calib.length >= 3) ? pkt.calib : null;

    const mergedCps = pktCps != null ? String(pktCps).trim() : (prevEntry.cps != null ? prevEntry.cps : '0');
    const mergedDose = pktDose != null ? String(pktDose).trim() : (prevEntry.doserate != null ? prevEntry.doserate : '0.00');
    const mergedNeutron = pktNeutron != null ? String(pktNeutron).trim() : (prevEntry.neutron != null ? prevEntry.neutron : '0.00');
    const mergedCalib = pktCalib || prevEntry.calib || [0, 9.81, 0];

    // Detect transitional ADJUST action early so it never overwrites cached posture/action
    let incomingPktAction = '';
    if (pkt && typeof pkt === 'object') {
      const actKey = Object.keys(pkt).find(k => /^action$/i.test(k));
      if (actKey && pkt[actKey] != null) {
        incomingPktAction = String(pkt[actKey]).trim();
      } else if (pkt.posture && pkt.posture !== 'unknown') {
        incomingPktAction = String(pkt.posture).trim();
      }
    }
    const incomingActionUpper = incomingPktAction.toUpperCase().trim().replace(/[-\s]+/g, '_');
    const isIgnoredTransition = IGNORED_TRANSITION_ACTIONS.includes(incomingActionUpper);

    const mergedPacket = Object.assign({}, prevEntry.packet || {}, pkt, {
      cps: mergedCps,
      doserate: mergedDose,
      neutron: mergedNeutron,
      calib: mergedCalib,
      action: isIgnoredTransition
        ? ((prevEntry.packet && prevEntry.packet.action) || null)
        : (pkt.action || (prevEntry.packet && prevEntry.packet.action) || null),
      posture: isIgnoredTransition
        ? ((prevEntry.packet && prevEntry.packet.posture) || null)
        : (pkt.posture || (prevEntry.packet && prevEntry.packet.posture) || null)
    });

    // Always cache merged state per device IP
    deviceDataStore.set(devIp, {
      packet: mergedPacket,
      lastSeen: now,
      cps: mergedCps,
      doserate: mergedDose,
      neutron: mergedNeutron,
      calib: mergedCalib
    });

    // Auto-register IP if new
    if (!connectedDeviceIps.includes(devIp) && devIp !== 'Internal Simulator' && devIp !== '내부 시뮬레이터') {
      connectedDeviceIps.push(devIp);
      // Auto-select first connected device if none selected yet
      if (!selectedDeviceIp) {
        selectedDeviceIp = connectedDeviceIps[0];
      }
      updateDeviceListUI();
    }

    if (!selectedDeviceIp) {
      selectedDeviceIp = devIp;
      updateDeviceListUI();
    }

    // Always log raw packet in real-time terminal log viewer (using original pkt so missing fields show '--' instead of fake '0')
    appendSocketLog(pkt);

    // Extract Action from current packet (or fallback to previously merged action for radiation-only frames)
    let rawActionStr = isIgnoredTransition ? '' : incomingPktAction;
    if (!isIgnoredTransition && !rawActionStr && mergedPacket.action && mergedPacket.action !== 'RAW_FRAME') {
      rawActionStr = String(mergedPacket.action).trim();
    }

    const rawActionUpper = rawActionStr.toUpperCase().trim().replace(/[-\s]+/g, '_');
    const effectiveActionUpper = rawActionUpper
      ? stabilizeDeviceAction(devIp, rawActionUpper)
      : '';
    const isRecognized = VALID_DEVICE_ACTIONS.includes(effectiveActionUpper);

    // Track per-device valid action & 10-second unrecognized streak EVEN for background devices
    // Note: IGNORED_TRANSITION_ACTIONS (ADJUST) are skipped here — they neither change posture nor trigger loading
    if (!isIgnoredTransition && effectiveActionUpper) {
      if (isRecognized) {
        lastValidActionStore.set(devIp, effectiveActionUpper);
        unrecognizedActionStore.delete(devIp);
      } else {
        const existingStreak = unrecognizedActionStore.get(devIp);
        if (!existingStreak) {
          unrecognizedActionStore.set(devIp, { startedAt: now, lastAction: effectiveActionUpper });
        } else {
          existingStreak.lastAction = effectiveActionUpper;
        }
      }
    }

    // CRITICAL MULTI-DEVICE FILTER:
    // If the currently selected device is OFFLINE (!isDeviceLive) and a live packet arrives from another device,
    // automatically switch to that live device instead of staying stuck on Disconnected!
    if (!forceRender && devIp !== selectedDeviceIp) {
      if (!isDeviceLive) {
        console.log(`🔄 [Auto-Switch to Live Device]: Selected "${selectedDeviceIp}" is offline -> Switching to live "${devIp}"`);
        selectedDeviceIp = devIp;
        updateDeviceListUI();
      } else {
        return;
      }
    }

    // Track if UI is recovering from Reconnecting / Disconnected so we restore badge text cleanly
    const wasDeviceLive = isDeviceLive;
    const wasReconnecting = isDeviceReconnecting;

    // Cancel any pending disconnect countdown and clear reconnecting state!
    clearTimeout(disconnectGraceTimer);
    isDeviceReconnecting = false;

    // Reset heartbeat timer: if no packet arrives for HEARTBEAT_TIMEOUT_MS,
    // enter Reconnecting Loading State (grace window) instead of abruptly disconnecting!
    clearTimeout(deviceWatchdogTimer);
    deviceWatchdogTimer = setTimeout(() => {
      console.warn(`⚠️ [Heartbeat Timeout for ${selectedDeviceIp}]: No device packets for ${HEARTBEAT_TIMEOUT_MS / 1000}s -> Entering Reconnecting Loading State`);
      setReconnectingState();
    }, HEARTBEAT_TIMEOUT_MS);

    const devPort = pkt.devicePort ? `${pkt.deviceProtocol || 'TCP'} :${pkt.devicePort}` : (pkt.deviceProtocol ? `${pkt.deviceProtocol} :3000` : 'TCP :3000');
    const lastValidAction = lastValidActionStore.get(devIp) || null;
    const streak = unrecognizedActionStore.get(devIp) || null;

    // If packet is a transitional ADJUST action: keep live connection + update radiation metrics,
    // ignore completely on 2D visualizer (hold last valid posture, never trigger loading overlay).
    if (isIgnoredTransition) {
      const needsLiveTransition = !wasDeviceLive || wasReconnecting || forceRender;
      setConnectedLiveState(lastValidAction || 'LIVE', devIp, devPort, needsLiveTransition);
      setValText('card-cps-val', mergedCps);
      setValText('card-doserate-val', mergedDose);
      setValText('card-neutron-val', mergedNeutron);

      if (needsLiveTransition && lastValidAction) {
        lastRenderedUiKey = `${devIp}|VALID:${lastValidAction}|${currentLang}`;
        renderRecognizedPostureUI(lastValidAction, null);
      }
      return;
    }

    // Determine whether an unrecognized Action / RAW_FRAME should be suppressed (< 10s while a prior valid posture exists)
    const isSuppressedUnrecognized = Boolean(
      effectiveActionUpper &&
      !isRecognized &&
      lastValidAction &&
      streak &&
      (now - streak.startedAt) < UNRECOGNIZED_LOADING_DELAY_MS
    );

    // Restore live green / cyan state (only touches full DOM when transitioning from disconnected/reconnecting)
    const needsLiveTransition = !wasDeviceLive || wasReconnecting || forceRender;
    const badgeFallbackAction = isRecognized
      ? effectiveActionUpper
      : (isSuppressedUnrecognized ? lastValidAction : (effectiveActionUpper || (isDeviceLive ? 'LIVE' : '--')));
    setConnectedLiveState(badgeFallbackAction, devIp, devPort, needsLiveTransition);

    // Update Top Metric Cards immediately using merged values (no debounce on radiation readings)
    setValText('card-cps-val', mergedCps);
    setValText('card-doserate-val', mergedDose);
    setValText('card-neutron-val', mergedNeutron);

    // If packet had no action field at all and we have no prior action, keep current posture cleanly without error overlay
    if (!effectiveActionUpper) {
      return;
    }

    // Case A: Action is VALID (One of SA1..SA6, DA1..DA6, ADJUST, LEAN_*)
    if (isRecognized) {
      clearTimeout(unrecognizedLoadingTimer);
      unrecognizedLoadingTimer = null;

      const uiStateKey = `${devIp}|VALID:${effectiveActionUpper}|${currentLang}`;
      if (!forceRender && wasDeviceLive && !wasReconnecting && lastRenderedUiKey === uiStateKey) {
        return;
      }
      lastRenderedUiKey = uiStateKey;

      console.log(`⚡ [UI Posture Render for ${devIp}]: Confirmed Action = "${effectiveActionUpper}" (raw="${rawActionUpper}") | Recognized = true | CPS=${mergedCps} | Dose=${mergedDose}`);
      renderRecognizedPostureUI(effectiveActionUpper, pkt);
      return;
    }

    // Case B: Action is NOT recognized (unknown / RAW_FRAME)
    // Subcase B1: Device already had a valid posture & unrecognized streak < 10s -> Suppress loading overlay to prevent flicker!
    if (isSuppressedUnrecognized) {
      const remainingMs = Math.max(0, UNRECOGNIZED_LOADING_DELAY_MS - (now - streak.startedAt));

      // Schedule automatic transition to Loading Overlay if streak reaches 10s continuously while still live
      if (!unrecognizedLoadingTimer) {
        unrecognizedLoadingTimer = setTimeout(() => {
          unrecognizedLoadingTimer = null;
          if (!isDeviceLive || isDeviceReconnecting || devIp !== selectedDeviceIp) return;
          const activeStreak = unrecognizedActionStore.get(devIp);
          if (!activeStreak) return;
          if (Date.now() - activeStreak.startedAt >= UNRECOGNIZED_LOADING_DELAY_MS - 50) {
            const act = activeStreak.lastAction || '--';
            lastRenderedUiKey = `${devIp}|LOADING:${act}|${currentLang}`;
            console.warn(`⏳ [Unrecognized Action >= 10s]: "${act}" -> Showing loading overlay`);
            renderUnrecognizedLoadingUI(act);
          }
        }, remainingMs);
      }

      // Keep displaying the last valid posture cleanly (restore it if recovering from Reconnecting or device switch)
      const validUiKey = `${devIp}|VALID:${lastValidAction}|${currentLang}`;
      if (needsLiveTransition || lastRenderedUiKey !== validUiKey) {
        lastRenderedUiKey = validUiKey;
        renderRecognizedPostureUI(lastValidAction, null);
      }
      return;
    }

    // Subcase B2: Either first connection (no prior valid posture) OR unrecognized streak persisted >= 10s -> Show Loading Overlay
    clearTimeout(unrecognizedLoadingTimer);
    unrecognizedLoadingTimer = null;

    const loadingUiKey = `${devIp}|LOADING:${effectiveActionUpper}|${currentLang}`;
    if (!forceRender && wasDeviceLive && !wasReconnecting && lastRenderedUiKey === loadingUiKey) {
      return;
    }
    lastRenderedUiKey = loadingUiKey;

    console.warn(`⏳ [Unrecognized Action]: "${effectiveActionUpper}" (elapsed=${streak ? (now - streak.startedAt) : 0}ms) -> Showing loading overlay`);
    renderUnrecognizedLoadingUI(effectiveActionUpper);
  }

  // ================= SOCKET REAL-TIME LOG VIEWER (rAF-BATCHED FOR ZERO MAIN-THREAD LAG) ================= //
  let isLogAutoScroll = true;
  let isLogPaused = false;
  let socketLogCount = 0;
  let lastRawPacket = '';
  const MAX_LOG_LINES = 100;
  const pendingLogPackets = [];
  let logFlushRafId = null;

  // Cached hot-path DOM elements for zero-reflow high-rate streaming
  const cachedLogCountEl = document.getElementById('socket-log-count');
  const cachedLogTerminalEl = document.getElementById('socket-log-terminal');
  const cachedLogBodyEl = document.getElementById('socket-log-body');

  function flushSocketLogFrame() {
    logFlushRafId = null;
    if (cachedLogCountEl) {
      const unit = currentLang === 'ko' ? '개' : 'packets';
      cachedLogCountEl.textContent = `${socketLogCount} ${unit}`;
    }

    if (pendingLogPackets.length === 0) return;
    if (!cachedLogTerminalEl || !cachedLogBodyEl || cachedLogBodyEl.classList.contains('hidden')) {
      pendingLogPackets.length = 0;
      return;
    }

    const emptyPlaceholder = document.getElementById('socket-log-empty');
    if (emptyPlaceholder) emptyPlaceholder.remove();

    const frag = document.createDocumentFragment();
    for (let i = 0; i < pendingLogPackets.length; i++) {
      const { num, pkt } = pendingLogPackets[i];
      let calibPreview = 'None';
      if (Array.isArray(pkt.calib) && pkt.calib.length >= 3) {
        calibPreview = `[${pkt.calib[0]}, ${pkt.calib[1]}, ${pkt.calib[2]}]`;
      }

      const rawStr = pkt.raw || JSON.stringify(pkt);
      const rawPreview = rawStr.length > 36 ? rawStr.substring(0, 34) + '...' : rawStr;

      const row = document.createElement('div');
      row.className = 'flex flex-wrap items-center gap-2 py-1.5 px-2.5 rounded-lg bg-slate-900/80 hover:bg-slate-800 border border-slate-800 transition text-xs sm:text-sm font-mono';

      const actDisplay = pkt.action || pkt.posture || '--';
      const logCps = (pkt.cps != null && pkt.cps !== '') ? pkt.cps : '--';
      const logDose = (pkt.doserate != null && pkt.doserate !== '') ? pkt.doserate : '--';
      const logNeutron = (pkt.neutron != null && pkt.neutron !== '') ? pkt.neutron : '--';

      row.innerHTML = `
        <span class="text-cyan-400 font-bold shrink-0">#${String(num).padStart(3, '0')}</span>
        <span class="text-slate-400 text-xs shrink-0">${pkt.time || new Date().toLocaleTimeString()}</span>
        <span class="text-slate-600 shrink-0 select-none">|</span>
        <span class="text-emerald-400 shrink-0 font-sans text-xs sm:text-sm font-bold bg-emerald-500/10 px-2 py-0.5 rounded border border-emerald-500/20">Action: ${actDisplay}</span>
        <span class="text-slate-600 shrink-0 select-none">|</span>
        <span class="text-slate-300 shrink-0 font-sans text-xs sm:text-sm">CPS: <b class="${logCps === '--' ? 'text-slate-500' : 'text-amber-400'} font-mono text-sm font-bold">${logCps}</b></span>
        <span class="text-slate-300 shrink-0 font-sans text-xs sm:text-sm">Doserate: <b class="${logDose === '--' ? 'text-slate-500' : 'text-emerald-400'} font-mono text-sm font-bold">${logDose}</b></span>
        <span class="text-slate-300 shrink-0 font-sans text-xs sm:text-sm">Neutron: <b class="${logNeutron === '--' ? 'text-slate-500' : 'text-indigo-400'} font-mono text-sm font-bold">${logNeutron}</b></span>
        <span class="text-slate-600 shrink-0 select-none">|</span>
        <span class="text-slate-400 text-xs sm:text-sm font-mono shrink-0">Calib: <span class="text-cyan-300 font-semibold">${calibPreview}</span></span>
        <span class="text-slate-600 shrink-0 select-none">|</span>
        <span class="text-slate-400 text-xs sm:text-sm font-mono shrink-0 opacity-85" title="${(pkt.raw || '').replace(/"/g, '&quot;')}">${rawPreview}</span>
      `;
      frag.appendChild(row);
    }
    pendingLogPackets.length = 0;

    cachedLogTerminalEl.appendChild(frag);
    while (cachedLogTerminalEl.children.length > MAX_LOG_LINES) {
      cachedLogTerminalEl.removeChild(cachedLogTerminalEl.firstChild);
    }
    if (isLogAutoScroll) {
      cachedLogTerminalEl.scrollTop = cachedLogTerminalEl.scrollHeight;
    }
  }

  function appendSocketLog(pkt) {
    if (isLogPaused) return;

    socketLogCount++;
    lastRawPacket = pkt.raw || JSON.stringify(pkt);

    // Only enqueue DOM row creation if log panel is actually open
    if (cachedLogBodyEl && !cachedLogBodyEl.classList.contains('hidden')) {
      pendingLogPackets.push({ num: socketLogCount, pkt });
      if (pendingLogPackets.length > MAX_LOG_LINES) {
        pendingLogPackets.shift();
      }
    }

    // Batch DOM writes to next animation frame (prevents reflow stalls on 10–100Hz streams)
    if (!logFlushRafId) {
      logFlushRafId = requestAnimationFrame(flushSocketLogFrame);
    }
  }

  // Toggle Show / Hide Socket Log Panel
  const btnToggleShowLog = document.getElementById('btn-toggle-show-log');
  const logToggleBar = document.getElementById('socket-log-toggle-bar');
  const logBody = document.getElementById('socket-log-body');
  const btnToggleLabel = document.getElementById('btn-toggle-log-label');
  const btnToggleIcon = document.getElementById('btn-toggle-log-icon');

  function setSocketLogVisible(visible) {
    if (!logBody) return;
    const isKo = (currentLang === 'ko');
    if (visible) {
      logBody.classList.remove('hidden');
      if (btnToggleLabel) btnToggleLabel.innerText = isKo ? '로그 숨기기' : 'Hide Logs';
      if (btnToggleShowLog) {
        btnToggleShowLog.classList.remove('bg-cyan-600', 'hover:bg-cyan-500');
        btnToggleShowLog.classList.add('bg-slate-700', 'hover:bg-slate-600');
      }
      if (btnToggleIcon) {
        btnToggleIcon.setAttribute('data-lucide', 'eye-off');
      }
      const terminal = document.getElementById('socket-log-terminal');
      if (terminal && isLogAutoScroll) {
        terminal.scrollTop = terminal.scrollHeight;
      }
    } else {
      logBody.classList.add('hidden');
      if (btnToggleLabel) btnToggleLabel.innerText = isKo ? '로그 보기' : 'View Logs';
      if (btnToggleShowLog) {
        btnToggleShowLog.classList.add('bg-cyan-600', 'hover:bg-cyan-500');
        btnToggleShowLog.classList.remove('bg-slate-700', 'hover:bg-slate-600');
      }
      if (btnToggleIcon) {
        btnToggleIcon.setAttribute('data-lucide', 'eye');
      }
    }
    if (window.lucide) window.lucide.createIcons();
  }

  window.showSocketLog = function() {
    setSocketLogVisible(true);
    const logCard = document.getElementById('socket-log-card');
    if (logCard) {
      logCard.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };

  if (btnToggleShowLog) {
    btnToggleShowLog.addEventListener('click', (e) => {
      e.stopPropagation();
      const isCurrentlyHidden = logBody && logBody.classList.contains('hidden');
      setSocketLogVisible(isCurrentlyHidden);
    });
  }

  if (logToggleBar) {
    logToggleBar.addEventListener('click', () => {
      const isCurrentlyHidden = logBody && logBody.classList.contains('hidden');
      setSocketLogVisible(isCurrentlyHidden);
    });
  }

  // Setup Log Controls
  const checkAutoScroll = document.getElementById('check-log-autoscroll');
  if (checkAutoScroll) {
    checkAutoScroll.addEventListener('change', (e) => {
      isLogAutoScroll = e.target.checked;
    });
  }

  const btnPauseLog = document.getElementById('btn-toggle-log-pause');
  const btnPauseText = document.getElementById('btn-toggle-log-pause-text');
  if (btnPauseLog) {
    btnPauseLog.addEventListener('click', () => {
      isLogPaused = !isLogPaused;
      if (btnPauseText) {
        const isKo = (currentLang === 'ko');
        btnPauseText.innerText = isLogPaused ? (isKo ? '계속' : 'Resume') : (isKo ? '일시정지' : 'Pause');
      }
      btnPauseLog.classList.toggle('bg-amber-600/30', isLogPaused);
      btnPauseLog.classList.toggle('border-amber-500', isLogPaused);
    });
  }

  const btnClearLog = document.getElementById('btn-clear-socket-log');
  if (btnClearLog) {
    btnClearLog.addEventListener('click', () => {
      pendingLogPackets.length = 0;
      const terminal = document.getElementById('socket-log-terminal');
      if (terminal) {
        const isKo = (currentLang === 'ko');
        terminal.innerHTML = `
          <div id="socket-log-empty" class="text-slate-400 italic py-12 text-center select-none flex flex-col items-center justify-center gap-3">
            <i data-lucide="radio" class="w-8 h-8 text-cyan-500 animate-pulse"></i>
            <span class="text-sm font-semibold text-slate-300">${isKo ? '기기로부터 소켓 데이터 수신 대기 중...' : 'Waiting for socket data packets from device...'}</span>
            <span class="text-xs text-slate-400">TCP Port 3000 / WebSocket Gateway ws://localhost:3000/ws/imu</span>
          </div>
        `;
        if (window.lucide) window.lucide.createIcons();
      }
      socketLogCount = 0;
      const countEl = document.getElementById('socket-log-count');
      if (countEl) {
        const unit = currentLang === 'ko' ? '개' : 'packets';
        countEl.innerText = `0 ${unit}`;
      }
    });
  }

  const btnCopyLog = document.getElementById('btn-copy-last-log');
  const btnCopyLabel = document.getElementById('btn-copy-log-label');
  if (btnCopyLog) {
    btnCopyLog.addEventListener('click', () => {
      if (!lastRawPacket) {
        alert(currentLang === 'ko' ? '복사할 수신 패킷이 없습니다.' : 'No socket packets to copy yet.');
        return;
      }
      navigator.clipboard.writeText(lastRawPacket).then(() => {
        if (btnCopyLabel) {
          const original = btnCopyLabel.innerText;
          btnCopyLabel.innerText = currentLang === 'ko' ? '복사됨!' : 'Copied!';
          setTimeout(() => {
            btnCopyLabel.innerText = original;
          }, 1500);
        }
      });
    });
  }

  // ================= SIMULATOR PRESETS TOGGLE ================= //
  const btnToggleSim = document.getElementById('btn-toggle-sim');
  const simToggleBar = document.getElementById('sim-presets-toggle-bar');
  const simBody = document.getElementById('sim-presets-body');
  const simToggleLabel = document.getElementById('btn-toggle-sim-label');
  const simToggleIcon = document.getElementById('btn-toggle-sim-icon');

  function setSimulatorVisible(visible) {
    if (!simBody) return;
    const isKo = (currentLang === 'ko');
    if (visible) {
      simBody.classList.remove('hidden');
      if (simToggleLabel) simToggleLabel.innerText = isKo ? '시뮬레이터 숨기기' : 'Hide Simulator';
      if (simToggleIcon) simToggleIcon.classList.add('rotate-180');
    } else {
      simBody.classList.add('hidden');
      if (simToggleLabel) simToggleLabel.innerText = isKo ? '시뮬레이터 보기' : 'Show Simulator';
      if (simToggleIcon) simToggleIcon.classList.remove('rotate-180');
    }
    if (window.lucide) window.lucide.createIcons();
  }

  if (btnToggleSim) {
    btnToggleSim.addEventListener('click', (e) => {
      e.stopPropagation();
      const isCurrentlyHidden = simBody && simBody.classList.contains('hidden');
      setSimulatorVisible(isCurrentlyHidden);
    });
  }

  if (simToggleBar) {
    simToggleBar.addEventListener('click', () => {
      const isCurrentlyHidden = simBody && simBody.classList.contains('hidden');
      setSimulatorVisible(isCurrentlyHidden);
    });
  }

  // Socket Connection State Callbacks
  connector.onSocketStateChange = (isConnected, url) => {
    isSocketServerConnected = isConnected;
    if (url) {
      try {
        const parsed = new URL(url);
        if (parsed.hostname && parsed.hostname !== 'localhost' && parsed.hostname !== '127.0.0.1') {
          socketServerAddress = `${parsed.hostname}:${parsed.port || '3000'}`;
        }
      } catch (e) {}
    }
    updateSocketHeaderUI();
    if (!isConnected) {
      if (isDeviceLive) {
        setReconnectingState();
      } else {
        setDisconnectedState();
      }
    }
  };

  // Initialize in disconnected state (all icons & live effects red until connected)
  setDisconnectedState();

  // 3. Engine Event Callbacks
  imuEngine.onPostureChange = (newPosture, conf) => {
    triggerPostureChangeUI(newPosture, conf);
  };

  imuEngine.onStep = (count) => {
    sound.playStep();
    setValText('step-count-val', count.toLocaleString());
    setValText('calories-val', (count * 0.04).toFixed(1) + ' kcal');
  };

  imuEngine.onFallAlert = () => {
    sound.playFallAlarm();
    showFallModal();
  };

  // 4. Telemetry UI Updaters
  function updateTelemetryUI(res) {
    const f = res.filtered;

    setValText('val-ax', f.ax.toFixed(2));
    setValText('val-ay', f.ay.toFixed(2));
    setValText('val-az', f.az.toFixed(2));
    setValText('val-amag', f.magnitude.toFixed(2));

    setValText('val-gx', f.gx.toFixed(1));
    setValText('val-gy', f.gy.toFixed(1));
    setValText('val-gz', f.gz.toFixed(1));

    setValText('val-pitch', f.pitch.toFixed(1) + '°');
    setValText('val-roll', f.roll.toFixed(1) + '°');
    setValText('val-yaw', (f.yaw || 0).toFixed(1) + '°');

    setValText('posture-confidence', res.confidence + '%');

    const durSec = Math.round(res.durations[res.posture] || 0);
    const m = Math.floor(durSec / 60);
    const s = durSec % 60;
    setValText('posture-duration', `${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`);

    checkErgonomicHealth(res);
  }

  function setValText(id, text) {
    if (!setValText._cache) setValText._cache = new Map();
    const str = String(text);
    let el = setValText._cache.get(id);
    if (el === undefined) {
      el = document.getElementById(id) || null;
      setValText._cache.set(id, el);
    }
    if (el && el.textContent !== str) {
      el.textContent = str;
    }
  }

  function triggerPostureChangeUI(posture, conf, actionStr) {
    const configs = window.POSTURE_CONFIGS || {};
    const cfg = configs[posture] || configs.STANDING;
    const cardName = document.getElementById('current-posture-name');
    const isLight = document.documentElement.classList.contains('light');

    const baseText = currentLang === 'ko' ? (cfg.labelKo || cfg.labelEn) : cfg.labelEn;
    const fullText = actionStr ? `${baseText} (${actionStr})` : baseText;

    if (cardName) cardName.innerText = fullText;

    // Unified Device Action Badge (Merged from current-posture-badge + Device Action)
    const actionBadge = document.getElementById('device-action-badge');
    const actionDot = document.getElementById('device-action-dot');
    const actionVal = document.getElementById('device-action-val');

    if (actionVal) {
      actionVal.innerText = fullText;
    }

    if (actionBadge) {
      const badgeCls = isLight ? (cfg.badgeClassLight || 'bg-cyan-50 text-cyan-700 border-cyan-300') : (cfg.badgeClassDark || 'bg-cyan-500/20 text-cyan-400 border-cyan-500/40');
      actionBadge.className = `px-3 py-1 rounded-full font-mono text-xs sm:text-sm font-semibold flex items-center gap-2 shadow-sm border transition-all duration-300 ${badgeCls}`;
    }
    if (actionDot) {
      actionDot.className = `w-2 h-2 sm:w-2.5 sm:h-2.5 rounded-full ${cfg.dotColor || 'bg-cyan-500'} beacon-dot`;
    }

    const confPill = document.getElementById('posture-confidence-pill');
    if (confPill) {
      confPill.className = 'text-[10px] sm:text-[11px] text-cyan-400 font-mono font-semibold truncate';
      setValText('posture-confidence', (conf || 98) + '%');
    }

    updateActivePresetButton(posture.toLowerCase());
  }

  function updateActivePresetButton(name) {
    const target = (name || '').toLowerCase();
    document.querySelectorAll('.preset-btn').forEach(btn => {
      const isMatch = (btn.dataset.preset === target);
      btn.classList.toggle('active', isMatch);
    });
  }

  // 5. Preset Simulation & Auto-Demo Controller
  const PRESET_ORDER = ['standing', 'waist_bent_45', 'waist_bent_90', 'full_squat', 'lean_left', 'lean_right', 'lean_back'];
  let autoDemoTimer = null;

  window.selectPreset = function(preset) {
    if (sound) sound.playClick();
    clearTimeout(deviceWatchdogTimer); // Disarm watchdog in manual preset test mode
    clearTimeout(disconnectGraceTimer);
    clearTimeout(unrecognizedLoadingTimer);
    unrecognizedLoadingTimer = null;
    isDeviceReconnecting = false;
    lastRenderedUiKey = null;
    if (selectedDeviceIp) {
      unrecognizedActionStore.delete(selectedDeviceIp);
    }

    setStandbyOverlay(false);
    setPostureLoadingOverlay(false);

    const postureMap = {
      'standing': 'STANDING',
      'waist_bent_45': 'WAIST_BENT_45',
      'waist_bent_90': 'WAIST_BENT_90',
      'full_squat': 'FULL_SQUAT',
      'adjust': 'ADJUST',
      'lean_left': 'LEAN_LEFT',
      'lean_right': 'LEAN_RIGHT',
      'lean_back_left': 'LEAN_LEFT',
      'lean_back_right': 'LEAN_RIGHT',
      'lean_back': 'LEAN_BACK'
    };

    const actionMap = {
      'standing': 'SA1',
      'waist_bent_45': 'SA3',
      'waist_bent_90': 'SA4',
      'full_squat': 'SA5',
      'adjust': 'ADJUST',
      'lean_left': 'LEAN_LEFT',
      'lean_right': 'LEAN_RIGHT',
      'lean_back_left': 'LEAN_LEFT',
      'lean_back_right': 'LEAN_RIGHT',
      'lean_back': 'LEAN_BACK'
    };

    const posture = postureMap[preset] || 'STANDING';
    const mappedAction = actionMap[preset] || 'SA1';
    const isKo = (currentLang === 'ko');

    // 1. Smoothly animate 2D skeletal character to target posture immediately
    if (visualizer) {
      visualizer.setPosture(posture, false, mappedAction);
    }

    // 2. Set UI indicators to Active Blue/Cyan Mode
    updateSocketHeaderUI();

    const uurtDot = document.getElementById('uurt-socket-dot');
    const uurtRadio = document.getElementById('uurt-radio-icon');
    const ipBox = document.getElementById('device-ip-box');
    const postureHeaderIcon = document.getElementById('posture-header-icon');

    if (uurtDot) uurtDot.className = 'w-2.5 h-2.5 rounded-full bg-cyan-400 beacon-dot shrink-0';
    if (uurtRadio) uurtRadio.className = 'w-4 h-4 text-cyan-400 animate-pulse';
    if (ipBox) {
      ipBox.classList.remove('disconnected', 'reconnecting');
      ipBox.classList.add('connected');
    }
    if (postureHeaderIcon) postureHeaderIcon.className = 'w-4 h-4 text-cyan-500';

    triggerPostureChangeUI(posture, 98, mappedAction);
    updateActivePresetButton(preset);

    // 3. Pre-prime engine angle directly so there is no filter lag
    const targetPitch = preset === 'standing' ? 1.0 :
                        preset === 'waist_bent_45' ? 45.0 :
                        preset === 'waist_bent_90' ? 88.0 : (preset === 'lean_back' ? -45.0 : (preset === 'adjust' ? 5.0 : 20.0));
    const targetRoll = preset === 'lean_left' ? -35.0 :
                       preset === 'lean_right' ? 35.0 : 0.0;

    if (imuEngine) {
      imuEngine.filtered.pitch = targetPitch;
      imuEngine.filtered.roll = targetRoll;
      imuEngine.currentPosture = posture;
      imuEngine.confidence = 98;
    }

    // 4. Update simulator telemetry metrics (avoid firing raw 4-state tickSimulator which overwrites ADJUST/LEAN_*)
    if (connector) {
      connector.stopSimulator();
      connector.source = 'simulator';
      connector.simPreset = preset;
      const simCps = preset === 'adjust' ? '42' : (preset === 'full_squat' ? '28' : '15');
      const simDose = preset === 'adjust' ? '0.18' : (preset === 'full_squat' ? '0.12' : '0.08');
      const simNeutron = preset === 'adjust' ? '0.03' : (preset === 'full_squat' ? '0.01' : '0.00');
      setValText('card-cps-val', simCps);
      setValText('card-doserate-val', simDose);
      setValText('card-neutron-val', simNeutron);
      setValText('device-port-val', 'Simulator');
    }
  };

  window.cycleNextPreset = function() {
    const currentPreset = connector.simPreset || 'standing';
    const currentIdx = PRESET_ORDER.indexOf(currentPreset);
    const nextIdx = (currentIdx + 1) % PRESET_ORDER.length;
    window.selectPreset(PRESET_ORDER[nextIdx]);
  };

  window.toggleAutoDemo = function() {
    if (sound) sound.playClick();
    const btn = document.getElementById('btn-auto-demo');

    if (autoDemoTimer) {
      clearInterval(autoDemoTimer);
      autoDemoTimer = null;
      if (btn) {
        const text = currentLang === 'ko' ? '자동 변경' : 'Auto Demo';
        btn.innerHTML = `<i data-lucide="play" class="w-3.5 h-3.5 text-cyan-400"></i><span id="btn-auto-demo-label">${text}</span>`;
        btn.classList.remove('border-amber-500', 'bg-amber-500/20');
      }
    } else {
      window.cycleNextPreset();
      autoDemoTimer = setInterval(() => {
        window.cycleNextPreset();
      }, 2500);
      if (btn) {
        const text = currentLang === 'ko' ? '자동 실행 중...' : 'Auto Playing...';
        btn.innerHTML = `<i data-lucide="pause" class="w-3.5 h-3.5 text-amber-500 animate-pulse"></i><span id="btn-auto-demo-label" class="text-amber-500 font-bold">${text}</span>`;
        btn.classList.add('border-amber-500', 'bg-amber-500/20');
      }
    }
    if (window.lucide && typeof window.lucide.createIcons === 'function') {
      lucide.createIcons();
    }
  };

  // 6. Ergonomics Health Monitor
  let lastBendingAlertTime = 0;

  function checkErgonomicHealth(res) {
    const now = Date.now();
    const alertBox = document.getElementById('ergonomic-alert-box');
    const alertMsg = document.getElementById('ergonomic-alert-msg');
    if (!alertBox || !alertMsg) return;

    if (res.posture === 'WAIST_BENT_90' && (res.durations.WAIST_BENT_90 || 0) > 8) {
      if (now - lastBendingAlertTime > 10000) {
        alertMsg.innerText = currentLang === 'ko'
          ? '심각한 경고: 90도 굴곡 자세가 너무 깁니다 (>8초)! 척추에 최대 부하가 가해지니 바로 서 주십시오.'
          : 'High Alert: Severe stooping at 90° (>8s)! Extreme lumbar torque, please stand upright.';
        alertBox.classList.remove('hidden');
        lastBendingAlertTime = now;
      }
    } else if (res.posture === 'WAIST_BENT_45' && (res.durations.WAIST_BENT_45 || 0) > 15) {
      if (now - lastBendingAlertTime > 15000) {
        alertMsg.innerText = currentLang === 'ko'
          ? '자세 경고: 허리를 45도 숙인 상태가 지속되고 있습니다 (>15초). 요추 디스크를 보호하세요!'
          : 'Ergonomic Warning: Lumbar flexion 45° for too long (>15s). Keep spine aligned!';
        alertBox.classList.remove('hidden');
        lastBendingAlertTime = now;
      }
    } else if (res.posture === 'STANDING') {
      alertBox.classList.add('hidden');
    }
  }

  // 7. Fall Emergency Modal Dismiss
  document.getElementById('btn-dismiss-fall')?.addEventListener('click', () => {
    sound.playClick();
    document.getElementById('fall-modal')?.classList.add('hidden');
    imuEngine.resetFall();
    window.selectPreset('standing');
  });

  // 8. Preset Simulation Button Event Listeners
  document.querySelectorAll('.preset-btn').forEach(btn => {
    btn.addEventListener('click', (e) => {
      e.preventDefault();
      const preset = btn.dataset.preset;
      if (preset) {
        window.selectPreset(preset);
      }
    });
  });

  // 9. Language Switcher (EN <-> KO)
  const btnLang = document.getElementById('btn-toggle-lang');
  btnLang?.addEventListener('click', () => {
    sound.playClick();
    currentLang = currentLang === 'en' ? 'ko' : 'en';
    window.currentLang = currentLang;
    if (btnLang) {
      btnLang.innerText = currentLang === 'en' ? 'KO' : 'EN';
    }
    applyTranslations(currentLang);

    if (isDeviceLive) {
      lastRenderedUiKey = null;
      const overlayEl = document.getElementById('posture-loading-overlay');
      const isLoadingVisible = overlayEl && !overlayEl.classList.contains('hidden');
      const activeStreak = selectedDeviceIp && unrecognizedActionStore.get(selectedDeviceIp);
      if (isLoadingVisible && activeStreak) {
        renderUnrecognizedLoadingUI(activeStreak.lastAction);
      } else {
        const displayAct = (selectedDeviceIp && lastValidActionStore.get(selectedDeviceIp)) ||
                           (selectedDeviceIp && actionStabilityStore.get(selectedDeviceIp)?.confirmedAction);
        triggerPostureChangeUI(imuEngine.currentPosture || 'STANDING', imuEngine.confidence || 98, displayAct || undefined);
        visualizer.setPosture(imuEngine.currentPosture || 'STANDING', false, displayAct || undefined);
      }
      visualizer.setTheme(themeManager.theme);
    } else if (connector.simPreset && connector.source === 'simulator') {
      window.selectPreset(connector.simPreset);
      visualizer.setTheme(themeManager.theme);
    } else {
      setDisconnectedState();
      visualizer.setTheme(themeManager.theme);
    }

    const isSimHidden = simBody && simBody.classList.contains('hidden');
    setSimulatorVisible(!isSimHidden);

    const isLogHidden = logBody && logBody.classList.contains('hidden');
    setSocketLogVisible(!isLogHidden);
  });

  function applyTranslations(lang) {
    const dict = (window.TRANSLATIONS && window.TRANSLATIONS[lang]) ? window.TRANSLATIONS[lang] : {};
    document.querySelectorAll('[data-i18n]').forEach(el => {
      const key = el.dataset.i18n;
      if (dict[key]) {
        el.innerText = dict[key];
      }
    });

    const isKo = (lang === 'ko');

    // Update log packet count unit
    const countEl = document.getElementById('socket-log-count');
    if (countEl) {
      const unit = isKo ? '개' : 'packets';
      countEl.innerText = `${socketLogCount} ${unit}`;
    }

    // Update log pause text
    if (btnPauseText) {
      btnPauseText.innerText = isLogPaused ? (isKo ? '계속' : 'Resume') : (isKo ? '일시정지' : 'Pause');
    }

    // Update auto demo label if not running
    const autoDemoLabel = document.getElementById('btn-auto-demo-label');
    if (autoDemoLabel && !autoDemoTimer) {
      autoDemoLabel.innerText = isKo ? '자동 변경' : 'Auto Demo';
    }

    // Update Device Listbox options and count badge for current language
    updateDeviceListUI();
    updateSocketHeaderUI();
  }

  // Initial translation apply
  applyTranslations(currentLang);

  // Initialize Lucide icons on page ready
  if (window.lucide && typeof window.lucide.createIcons === 'function') {
    lucide.createIcons();
  }
});
