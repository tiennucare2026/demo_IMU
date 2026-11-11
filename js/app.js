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
  const visualizer = new PostureVisualizer('posture-illustration-img', null, null);

  // Telemetry in-memory log for CSV export
  let dataLogHistory = [];
  const MAX_LOG_ROWS = 500;

  // Device Connection Lifecycle State
  let isDeviceLive = false;
  let deviceWatchdogTimer = null;
  const DEVICE_TIMEOUT_MS = 6000; // 6s timeout if real device stops streaming

  // 2. Hardware Connector & Packet Processing Pipeline
  const connector = new HardwareConnector((packet) => {
    // Check for explicit disconnect notification from server
    if (packet && packet.type === 'device_disconnect') {
      console.warn('⚡ [Device Disconnected Event from Gateway]:', packet);
      clearTimeout(deviceWatchdogTimer);
      isDeviceLive = false;
      setDisconnectedState();
      return;
    }

    // Check if incoming packet is from UURT Device Socket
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

  // 12 Valid Recognized Actions from IMU_Research.pptx (Slide 6 & Slide 7)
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

  // ================= DEVICE DISCONNECTED STATE (ALL ICONS & LIVE EFFECTS TURN RED) ================= //
  function setDisconnectedState() {
    isDeviceLive = false;
    const isKo = (currentLang === 'ko');

    // 1. Header Live Indicator -> Turn Red
    const headerContainer = document.getElementById('connection-source-container');
    const headerDot = document.getElementById('connection-source-dot');
    const headerBadge = document.getElementById('connection-source-badge');
    if (headerContainer) {
      headerContainer.className = 'hidden sm:flex items-center gap-2 px-3 py-1 rounded-full bg-red-500/10 border border-red-500/30 text-xs transition-all duration-300';
    }
    if (headerDot) {
      headerDot.className = 'w-2 h-2 rounded-full bg-red-500 beacon-dot';
    }
    if (headerBadge) {
      headerBadge.innerText = isKo ? '기기 연결 끊김' : 'Disconnected';
      headerBadge.className = 'font-mono text-red-500 font-bold';
    }

    // 2. UURT Device Telemetry Bar -> Turn Red
    const uurtDot = document.getElementById('uurt-socket-dot');
    const uurtRadio = document.getElementById('uurt-radio-icon');
    const uurtStatus = document.getElementById('uurt-connection-status');
    const ipBox = document.getElementById('device-ip-box');
    const ipIcon = document.getElementById('device-ip-icon');
    const ipVal = document.getElementById('device-ip-val');

    if (uurtDot) {
      uurtDot.className = 'w-2.5 h-2.5 rounded-full bg-red-500 beacon-dot shrink-0';
    }
    if (uurtRadio) {
      uurtRadio.className = 'w-4 h-4 text-red-500 animate-pulse';
    }
    if (uurtStatus) {
      uurtStatus.innerText = isKo ? '연결 끊김 (포트 3000)' : 'Disconnected (Port 3000)';
      uurtStatus.className = 'px-3 py-1 rounded-full text-xs font-mono font-bold bg-red-500/15 text-red-600 border border-red-500/40 shadow-sm transition-colors duration-300 animate-pulse';
    }
    if (ipBox) {
      ipBox.className = 'flex items-center gap-2 px-3 py-1.5 rounded-xl bg-red-500/10 border border-red-500/30 shadow-inner transition-colors duration-300';
    }
    if (ipIcon) {
      ipIcon.className = 'w-4 h-4 text-red-500 shrink-0';
    }
    if (ipVal) {
      ipVal.innerText = isKo ? '연결 끊김' : 'Disconnected';
      ipVal.className = 'font-mono text-red-500 font-bold text-xs sm:text-sm tracking-wide';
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
      actionBadge.className = 'px-2.5 py-0.5 rounded-full font-mono text-xs font-semibold bg-red-500/10 text-red-500 border border-red-500/30 flex items-center gap-1.5 shadow-sm transition-all duration-300';
    }
    if (actionDot) {
      actionDot.className = 'w-2 h-2 rounded-full bg-red-500 beacon-dot';
    }
    if (actionVal) {
      actionVal.innerText = '--';
      actionVal.className = 'text-red-500 font-bold font-mono';
    }

    // 4. Current Posture Badges & Metric Cards -> Turn Red / Idle
    const postureBadge = document.getElementById('current-posture-badge');
    const postureDot = document.getElementById('current-posture-dot');
    const postureBadgeLabel = document.getElementById('current-posture-badge-label');
    const confPill = document.getElementById('posture-confidence-pill');

    if (postureBadge) {
      postureBadge.className = 'inline-flex items-center gap-1.5 sm:gap-2 px-2.5 sm:px-3.5 py-1 sm:py-1.5 rounded-full border text-xs sm:text-sm font-semibold bg-red-500/10 text-red-500 border-red-500/30 backdrop-blur-md shadow-md transition-all duration-300';
    }
    if (postureDot) {
      postureDot.className = 'w-2 h-2 sm:w-2.5 sm:h-2.5 rounded-full bg-red-500 beacon-dot';
    }
    if (postureBadgeLabel) {
      postureBadgeLabel.innerText = isKo ? '연결 끊김' : 'Disconnected';
    }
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
  function setConnectedLiveState(actionStr, devIp, devPort) {
    isDeviceLive = true;
    const isKo = (currentLang === 'ko');

    // 1. Header Live Indicator -> Green
    const headerContainer = document.getElementById('connection-source-container');
    const headerDot = document.getElementById('connection-source-dot');
    const headerBadge = document.getElementById('connection-source-badge');
    if (headerContainer) {
      headerContainer.className = 'hidden sm:flex items-center gap-2 px-3 py-1 rounded-full bg-slate-900 border border-slate-800 text-xs transition-all duration-300';
    }
    if (headerDot) {
      headerDot.className = 'w-2 h-2 rounded-full bg-emerald-400 beacon-dot';
    }
    if (headerBadge) {
      headerBadge.innerText = `Device Live (${actionStr || 'SA1'})`;
      headerBadge.className = 'font-mono text-emerald-400 font-bold';
    }

    // 2. UURT Device Telemetry Bar -> Green / Cyan
    const uurtDot = document.getElementById('uurt-socket-dot');
    const uurtRadio = document.getElementById('uurt-radio-icon');
    const uurtStatus = document.getElementById('uurt-connection-status');
    const ipBox = document.getElementById('device-ip-box');
    const ipIcon = document.getElementById('device-ip-icon');
    const ipVal = document.getElementById('device-ip-val');

    if (uurtDot) {
      uurtDot.className = 'w-2.5 h-2.5 rounded-full bg-emerald-500 beacon-dot shrink-0';
    }
    if (uurtRadio) {
      uurtRadio.className = 'w-4 h-4 text-cyan-400 animate-pulse';
    }
    if (uurtStatus) {
      uurtStatus.innerText = isKo ? `실시간 수신 중 (${actionStr})` : `Live Data (${actionStr})`;
      uurtStatus.className = 'px-3 py-1 rounded-full text-xs font-mono font-bold bg-emerald-600 text-white shadow-sm transition-colors duration-300';
    }
    if (ipBox) {
      ipBox.className = 'flex items-center gap-2 px-3 py-1.5 rounded-xl bg-slate-900/90 border border-slate-700/80 shadow-inner transition-colors duration-300';
    }
    if (ipIcon) {
      ipIcon.className = 'w-4 h-4 text-cyan-400 shrink-0';
    }
    if (ipVal) {
      ipVal.innerText = devIp || '127.0.0.1';
      ipVal.className = 'font-mono text-cyan-300 font-bold text-xs sm:text-sm tracking-wide';
    }
    setValText('device-port-val', devPort || 'TCP :3000');

    // 3. Central Posture Result Header -> Cyan
    const postureHeaderIcon = document.getElementById('posture-header-icon');
    const actionBadge = document.getElementById('device-action-badge');
    const actionDot = document.getElementById('device-action-dot');
    const actionVal = document.getElementById('device-action-val');

    if (postureHeaderIcon) {
      postureHeaderIcon.className = 'w-4 h-4 text-cyan-500';
    }
    if (actionBadge) {
      actionBadge.className = 'px-2.5 py-0.5 rounded-full font-mono text-xs font-bold bg-cyan-500/20 text-cyan-400 border border-cyan-500/40 flex items-center gap-1.5 shadow-sm transition-all duration-300';
    }
    if (actionDot) {
      actionDot.className = 'w-2 h-2 rounded-full bg-cyan-400 beacon-dot';
    }
    if (actionVal) {
      actionVal.innerText = actionStr || '--';
      actionVal.className = 'text-cyan-300 font-bold font-mono';
    }

    const confPill = document.getElementById('posture-confidence-pill');
    if (confPill) {
      confPill.className = 'text-[10px] sm:text-[11px] text-cyan-400 font-mono font-semibold truncate';
    }

    setStandbyOverlay(false);
    if (window.lucide) lucide.createIcons();
  }

  // Handle live incoming packets from UURT Device
  function handleUURTDevicePacket(pkt) {
    if (connector) {
      connector.stopSimulator();
    }

    // Arm watchdog timer: if no packet arrives for 6s, switch to Disconnected State
    clearTimeout(deviceWatchdogTimer);
    deviceWatchdogTimer = setTimeout(() => {
      console.warn('⚠️ [Heartbeat Timeout]: No device packets for 6s -> Transitioning to Disconnected State');
      setDisconnectedState();
    }, DEVICE_TIMEOUT_MS);

    let rawActionStr = '';
    if (pkt && typeof pkt === 'object') {
      const actKey = Object.keys(pkt).find(k => /^action$/i.test(k));
      if (actKey && pkt[actKey] != null) {
        rawActionStr = String(pkt[actKey]).trim();
      } else if (pkt.posture) {
        rawActionStr = String(pkt.posture).trim();
      }
    }
    const rawActionUpper = rawActionStr.toUpperCase().trim().replace(/[-\s]+/g, '_');
    const isRecognized = VALID_DEVICE_ACTIONS.includes(rawActionUpper);
    const isKo = (currentLang === 'ko');

    console.log(`⚡ [handleUURTDevicePacket]: Action = "${rawActionStr}" | Recognized = ${isRecognized}`);

    const devIp = pkt.deviceIp || (pkt.source === 'simulator' ? (isKo ? '내부 시뮬레이터' : 'Internal Simulator') : '127.0.0.1');
    const devPort = pkt.devicePort ? `${pkt.deviceProtocol || 'TCP'} :${pkt.devicePort}` : (pkt.deviceProtocol ? `${pkt.deviceProtocol} :3000` : 'TCP :3000');

    // Restore live green / cyan state
    setConnectedLiveState(isRecognized ? rawActionUpper : (rawActionStr || '?'), devIp, devPort);

    // Update Top Metric Cards (CPS, Doserate, Neutron)
    const cpsVal = (pkt.cps != null && pkt.cps !== '') ? String(pkt.cps) : '0';
    const doserateVal = (pkt.doserate != null && pkt.doserate !== '') ? String(pkt.doserate) : '0.00';
    const neutronVal = (pkt.neutron != null && pkt.neutron !== '') ? String(pkt.neutron) : '0.00';

    setValText('card-cps-val', cpsVal);
    setValText('card-doserate-val', doserateVal);
    setValText('card-neutron-val', neutronVal);

    // Case A: Action is VALID (One of SA1..SA6, DA1..DA6, ADJUST, LEAN_*)
    if (isRecognized) {
      setPostureLoadingOverlay(false);

      function resolvePosture(act) {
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

      const targetPosture = resolvePosture(rawActionUpper);

      if (visualizer) {
        visualizer.setPosture(targetPosture);
      }

      triggerPostureChangeUI(targetPosture, 99, rawActionUpper);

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

      const currentPitch = (pkt.pitch != null) ? Number(pkt.pitch) : targetPitch;
      const currentRoll = (pkt.roll != null) ? Number(pkt.roll) : targetRoll;

      setValText('val-pitch', currentPitch.toFixed(1) + '°');
      setValText('val-roll', currentRoll.toFixed(1) + '°');
      setValText('posture-confidence', '99%');
    }
    // Case B: Action is NOT recognized -> Show Loading Overlay over image
    else {
      console.warn(`⏳ [Unrecognized Action]: "${rawActionStr}" -> Showing loading overlay`);
      setPostureLoadingOverlay(true, rawActionStr || '--');

      const badge = document.getElementById('current-posture-badge');
      const badgeLabel = document.getElementById('current-posture-badge-label');
      const cardName = document.getElementById('current-posture-name');
      const dot = document.getElementById('current-posture-dot');

      if (cardName) cardName.innerText = isKo ? '자세 분석 중...' : 'Analyzing Posture...';
      if (badgeLabel) badgeLabel.innerText = isKo ? `분석 중... (${rawActionStr || '?'})` : `Analyzing... (${rawActionStr || '?'})`;

      if (badge) {
        badge.className = 'inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full border text-sm font-semibold transition-all duration-300 bg-amber-500/20 text-amber-300 border-amber-500/50 shadow-md';
      }
      if (dot) {
        dot.className = 'w-2.5 h-2.5 rounded-full bg-amber-400 animate-ping';
      }

      setValText('posture-confidence', '--%');
      updateActivePresetButton('');
    }

    // Append to Real-Time Socket Log Viewer on UI
    appendSocketLog(pkt);
  }

  // ================= SOCKET REAL-TIME LOG VIEWER ================= //
  let isLogAutoScroll = true;
  let isLogPaused = false;
  let socketLogCount = 0;
  let lastRawPacket = '';
  const MAX_LOG_LINES = 100;

  function appendSocketLog(pkt) {
    if (isLogPaused) return;

    socketLogCount++;
    const countEl = document.getElementById('socket-log-count');
    if (countEl) {
      const unit = currentLang === 'ko' ? '개' : 'packets';
      countEl.innerText = `${socketLogCount} ${unit}`;
    }

    const terminal = document.getElementById('socket-log-terminal');
    if (!terminal) return;

    const emptyPlaceholder = document.getElementById('socket-log-empty');
    if (emptyPlaceholder) {
      emptyPlaceholder.remove();
    }

    lastRawPacket = pkt.raw || JSON.stringify(pkt);

    let calibPreview = 'None';
    if (Array.isArray(pkt.calib) && pkt.calib.length >= 3) {
      calibPreview = `[${pkt.calib[0]}, ${pkt.calib[1]}, ${pkt.calib[2]}]`;
    }

    const rawStr = pkt.raw || JSON.stringify(pkt);
    const rawPreview = rawStr.length > 36 ? rawStr.substring(0, 34) + '...' : rawStr;

    const row = document.createElement('div');
    row.className = 'flex flex-wrap items-center gap-2 py-1.5 px-2.5 rounded-lg bg-slate-900/80 hover:bg-slate-800 border border-slate-800 transition text-xs sm:text-sm font-mono';

    const actDisplay = pkt.action || pkt.posture || 'UNKNOWN';

    row.innerHTML = `
      <span class="text-cyan-400 font-bold shrink-0">#${String(socketLogCount).padStart(3, '0')}</span>
      <span class="text-slate-400 text-xs shrink-0">${pkt.time || new Date().toLocaleTimeString()}</span>
      <span class="text-slate-600 shrink-0 select-none">|</span>
      <span class="text-emerald-400 shrink-0 font-sans text-xs sm:text-sm font-bold bg-emerald-500/10 px-2 py-0.5 rounded border border-emerald-500/20">Action: ${actDisplay}</span>
      <span class="text-slate-600 shrink-0 select-none">|</span>
      <span class="text-slate-300 shrink-0 font-sans text-xs sm:text-sm">CPS: <b class="text-amber-400 font-mono text-sm font-bold">${pkt.cps || '0'}</b></span>
      <span class="text-slate-300 shrink-0 font-sans text-xs sm:text-sm">Doserate: <b class="text-emerald-400 font-mono text-sm font-bold">${pkt.doserate || '0.00'}</b></span>
      <span class="text-slate-300 shrink-0 font-sans text-xs sm:text-sm">Neutron: <b class="text-indigo-400 font-mono text-sm font-bold">${pkt.neutron || '0.00'}</b></span>
      <span class="text-slate-600 shrink-0 select-none">|</span>
      <span class="text-slate-400 text-xs sm:text-sm font-mono shrink-0">Calib: <span class="text-cyan-300 font-semibold">${calibPreview}</span></span>
      <span class="text-slate-600 shrink-0 select-none">|</span>
      <span class="text-slate-400 text-xs sm:text-sm font-mono shrink-0 opacity-85" title="${(pkt.raw || '').replace(/"/g, '&quot;')}">${rawPreview}</span>
    `;

    terminal.appendChild(row);

    while (terminal.children.length > MAX_LOG_LINES) {
      terminal.removeChild(terminal.firstChild);
    }

    if (isLogAutoScroll) {
      terminal.scrollTop = terminal.scrollHeight;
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
    if (!isConnected) {
      setDisconnectedState();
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
    const el = document.getElementById(id);
    if (el) el.innerText = text;
  }

  function triggerPostureChangeUI(posture, conf, actionStr) {
    const configs = window.POSTURE_CONFIGS || {};
    const cfg = configs[posture] || configs.STANDING;
    const badge = document.getElementById('current-posture-badge');
    const badgeLabel = document.getElementById('current-posture-badge-label');
    const cardName = document.getElementById('current-posture-name');
    const dot = document.getElementById('current-posture-dot');
    const isLight = document.documentElement.classList.contains('light');

    const baseText = currentLang === 'ko' ? (cfg.labelKo || cfg.labelEn) : cfg.labelEn;
    const fullText = actionStr ? `${baseText} (${actionStr})` : baseText;

    if (cardName) cardName.innerText = fullText;
    if (badgeLabel) badgeLabel.innerText = fullText;

    setValText('device-action-val', actionStr || posture);

    const actionBadge = document.getElementById('device-action-badge');
    const actionDot = document.getElementById('device-action-dot');
    if (actionBadge) {
      actionBadge.className = 'px-2.5 py-0.5 rounded-full font-mono text-xs font-bold bg-cyan-500/20 text-cyan-400 border border-cyan-500/40 flex items-center gap-1.5 shadow-sm transition-all duration-300';
    }
    if (actionDot) {
      actionDot.className = 'w-2 h-2 rounded-full bg-cyan-400 beacon-dot';
    }

    const confPill = document.getElementById('posture-confidence-pill');
    if (confPill) {
      confPill.className = 'text-[10px] sm:text-[11px] text-cyan-400 font-mono font-semibold truncate';
      setValText('posture-confidence', (conf || 98) + '%');
    }

    if (badge) {
      const badgeCls = isLight ? (cfg.badgeClassLight || '') : (cfg.badgeClassDark || '');
      badge.className = `inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full border text-sm font-semibold transition-all duration-300 ${badgeCls}`;
    }
    if (dot) {
      dot.className = `w-2.5 h-2.5 rounded-full ${cfg.dotColor || 'bg-cyan-500'} beacon-dot`;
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
  const PRESET_ORDER = ['standing', 'waist_bent_45', 'waist_bent_90', 'full_squat', 'adjust', 'lean_left', 'lean_right', 'lean_back'];
  let autoDemoTimer = null;

  window.selectPreset = function(preset) {
    if (sound) sound.playClick();
    clearTimeout(deviceWatchdogTimer); // Disarm watchdog in manual preset test mode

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

    // 1. Instantly swap visualizer posture with zero latency
    if (visualizer) {
      visualizer.setPosture(posture, true);
    }

    // 2. Set UI indicators to Active Blue/Cyan Mode
    const headerContainer = document.getElementById('connection-source-container');
    const headerDot = document.getElementById('connection-source-dot');
    const headerBadge = document.getElementById('connection-source-badge');
    if (headerContainer) headerContainer.className = 'hidden sm:flex items-center gap-2 px-3 py-1 rounded-full bg-slate-900 border border-slate-800 text-xs transition-all duration-300';
    if (headerDot) headerDot.className = 'w-2 h-2 rounded-full bg-cyan-400 beacon-dot';
    if (headerBadge) {
      headerBadge.innerText = isKo ? '시뮬레이터 (Preset)' : 'Simulator (Preset)';
      headerBadge.className = 'font-mono text-cyan-400 font-bold';
    }

    const uurtDot = document.getElementById('uurt-socket-dot');
    const uurtRadio = document.getElementById('uurt-radio-icon');
    const uurtStatus = document.getElementById('uurt-connection-status');
    const ipBox = document.getElementById('device-ip-box');
    const ipIcon = document.getElementById('device-ip-icon');
    const ipVal = document.getElementById('device-ip-val');
    const postureHeaderIcon = document.getElementById('posture-header-icon');

    if (uurtDot) uurtDot.className = 'w-2.5 h-2.5 rounded-full bg-cyan-400 beacon-dot shrink-0';
    if (uurtRadio) uurtRadio.className = 'w-4 h-4 text-cyan-400 animate-pulse';
    if (uurtStatus) {
      uurtStatus.innerText = isKo ? `시뮬레이터 (${mappedAction})` : `Simulator (${mappedAction})`;
      uurtStatus.className = 'px-3 py-1 rounded-full text-xs font-mono font-bold bg-cyan-600 text-white shadow-sm transition-colors duration-300';
    }
    if (ipBox) ipBox.className = 'flex items-center gap-2 px-3 py-1.5 rounded-xl bg-slate-900/90 border border-slate-700/80 shadow-inner transition-colors duration-300';
    if (ipIcon) ipIcon.className = 'w-4 h-4 text-cyan-400 shrink-0';
    if (ipVal) {
      ipVal.innerText = isKo ? '내부 시뮬레이터' : 'Internal Simulator';
      ipVal.className = 'font-mono text-cyan-300 font-bold text-xs sm:text-sm tracking-wide';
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

    // 4. Update simulator telemetry metrics
    if (connector) {
      connector.setSimPreset(preset);
      const simCps = preset === 'adjust' ? '42' : (preset === 'full_squat' ? '28' : '15');
      const simDose = preset === 'adjust' ? '0.18' : (preset === 'full_squat' ? '0.12' : '0.08');
      setValText('card-cps-val', simCps);
      setValText('card-doserate-val', simDose);
      setValText('card-neutron-val', '0.00');
      setValText('device-port-val', 'Simulator');
    }

    if (window.lucide) lucide.createIcons();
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
      triggerPostureChangeUI(imuEngine.currentPosture || 'STANDING', imuEngine.confidence || 98);
      visualizer.setPosture(imuEngine.currentPosture || 'STANDING', true);
    } else if (connector.simPreset && connector.source === 'simulator') {
      window.selectPreset(connector.simPreset);
    } else {
      setDisconnectedState();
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
  }

  // Initial translation apply
  applyTranslations(currentLang);

  // Initialize Lucide icons on page ready
  if (window.lucide && typeof window.lucide.createIcons === 'function') {
    lucide.createIcons();
  }
});
