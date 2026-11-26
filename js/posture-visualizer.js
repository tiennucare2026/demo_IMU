/**
 * PostureVisualizer — Real-time 60fps 2D SVG Skeletal Animation Engine
 * Renders an articulated NuCare safety worker character with smooth damped
 * joint interpolation, grounded kinematics, live biomechanical angle arcs,
 * and automatic Side/Front view transitions.
 *
 * Zero external dependencies — works 100% offline over LAN.
 */

class PostureVisualizer {
  constructor(containerId = 'posture-svg-stage', tagId = null, descId = null) {
    this.containerId = containerId;
    this.tagId = tagId;
    this.descId = descId;

    this.posture = 'STANDING';
    this.actionCode = 'SA1';
    this.theme = 'light';
    this.activeView = 'side'; // 'side' | 'front'
    this.showDetail = false;  // Default: clean human figure only (hide angles & grid overlays)

    // Animation loop state
    this.rafId = null;
    this.lastFrameTs = 0;
    this.elapsedTime = 0;
    this.walkPhase = 0;
    this.turnPhase = 0;

    // Live sensor override angles (optional micro-tracking)
    this.liveSensorPitch = null;
    this.liveSensorRoll = null;

    // Side-view articulated joint state (degrees & SVG px)
    // Angles: 0° = straight down for limbs, 0° = straight up for torso/head; positive = forward/clockwise
    this.sideCurrent = this._createDefaultSidePose();
    this.sideTarget = this._createDefaultSidePose();
    this.sideFacingScale = 1; // +1 facing right, smoothly oscillates on 180° turn actions

    // Front-view articulated joint state
    this.frontCurrent = this._createDefaultFrontPose();
    this.frontTarget = this._createDefaultFrontPose();

    // Cached DOM refs
    this.containerEl = document.getElementById(containerId) || document.getElementById('posture-illustration-img')?.parentElement;
    this.tagEl = tagId ? document.getElementById(tagId) : null;
    this.descEl = descId ? document.getElementById(descId) : null;
    this.els = {};

    // Build SVG stage & start 60fps loop
    if (this.containerEl) {
      this._buildSvgStage();
      this._applyTargetForAction('STANDING', 'SA1', true);
      this._startLoop();
    }

    window.addEventListener('themechange', (e) => {
      this.setTheme(e.detail.theme);
    });
  }

  // ================= SKELETON CONSTANTS & DEFAULT POSES ================= //

  static get GEOM() {
    return {
      FLOOR_Y: 386,
      CENTER_X: 280,
      ANKLE_H: 18,
      L_SHIN: 66,
      L_THIGH: 68,
      L_TORSO: 82,
      L_UPPER_ARM: 46,
      L_FOREARM: 40
    };
  }

  static get ACCENT_COLORS() {
    return {
      STANDING:      { hex: '#10b981', soft: 'rgba(16, 185, 129, 0.16)', warn: false },
      WAIST_BENT_45: { hex: '#f59e0b', soft: 'rgba(245, 158, 11, 0.18)', warn: true },
      WAIST_BENT_90: { hex: '#ef4444', soft: 'rgba(239, 68, 68, 0.22)', warn: true },
      FULL_SQUAT:    { hex: '#06b6d4', soft: 'rgba(6, 182, 212, 0.16)', warn: false },
      ADJUST:        { hex: '#6366f1', soft: 'rgba(99, 102, 241, 0.16)', warn: false },
      LEAN_LEFT:     { hex: '#a855f7', soft: 'rgba(168, 85, 247, 0.18)', warn: true },
      LEAN_RIGHT:    { hex: '#ec4899', soft: 'rgba(236, 72, 153, 0.18)', warn: true },
      LEAN_BACK:     { hex: '#f43f5e', soft: 'rgba(244, 63, 94, 0.22)', warn: true }
    };
  }

  _createDefaultSidePose() {
    return {
      hipX: 280,
      hipY: 234,
      torsoAngle: 0,
      headAngle: 0,
      fThigh: 2,
      fShin: -2,
      fFoot: 0,
      bThigh: -2,
      bShin: 2,
      bFoot: 0,
      fUpperArm: 4,
      fForearm: -6,
      bUpperArm: -4,
      bForearm: -4
    };
  }

  _createDefaultFrontPose() {
    return {
      hipShiftX: 0,
      hipDropY: 0,
      torsoTilt: 0,
      headTilt: 0,
      lUpperArm: 8,
      lForearm: -4,
      rUpperArm: -8,
      rForearm: 4
    };
  }

  /**
   * Computes grounded side-view leg & hip kinematics so both feet remain planted on FLOOR_Y.
   * shinTiltDeg > 0 pushes knees forward (right); thighBackDeg > 0 pushes hips back (left).
   */
  _computeGroundedSidePose({
    footX = 280,
    shinTiltDeg = 2,
    thighBackDeg = 2,
    torsoAngle = 0,
    headAngle = 0,
    fUpperArm = 4,
    fForearm = -6,
    bUpperArm = -4,
    bForearm = -4,
    stanceSplit = 6
  }) {
    const G = PostureVisualizer.GEOM;
    const rad = Math.PI / 180;
    const shinR = shinTiltDeg * rad;
    const thighR = thighBackDeg * rad;

    const ankleY = G.FLOOR_Y - G.ANKLE_H;
    const kneeX = footX + G.L_SHIN * Math.sin(shinR);
    const kneeY = ankleY - G.L_SHIN * Math.cos(shinR);
    const hipX = kneeX - G.L_THIGH * Math.sin(thighR);
    const hipY = kneeY - G.L_THIGH * Math.cos(thighR);

    // SVG rotate() is clockwise (+). For a limb drawn downward (0 -> +L along +Y):
    // Rotating by angle 'a' moves the bottom tip to (-L*sin(a), +L*cos(a)).
    // Thigh goes from hip -> knee: dx = +L_THIGH*sin(thighBackDeg), so rotate = -thighBackDeg!
    // Shin goes from knee -> ankle: dx = -L_SHIN*sin(shinTiltDeg), so world angle = +shinTiltDeg!
    // Relative shin rotation inside thigh group = shinTiltDeg - (-thighBackDeg) = shinTiltDeg + thighBackDeg!
    const fThigh = -thighBackDeg;
    const fShin = shinTiltDeg + thighBackDeg;
    const fFoot = -shinTiltDeg; // keeps boot sole flat on floor

    // Slight depth offset for back leg
    const bThigh = fThigh + (stanceSplit * 0.35);
    const bShin = fShin - (stanceSplit * 0.35);
    const bFoot = -shinTiltDeg;

    return {
      hipX,
      hipY,
      torsoAngle,
      headAngle,
      fThigh,
      fShin,
      fFoot,
      bThigh,
      bShin,
      bFoot,
      fUpperArm,
      fForearm,
      bUpperArm,
      bForearm
    };
  }

  // ================= POSE DEFINITIONS FOR ALL SUPPORTED ACTIONS ================= //

  _getTargetPose(postureKey, actionCode) {
    const act = (actionCode || postureKey || 'STANDING').toUpperCase().replace(/[-\s]+/g, '_');

    // Front-view lateral tilt actions
    if (postureKey === 'LEAN_LEFT' || act === 'LEAN_LEFT' || act === 'LEAN_BACK_LEFT') {
      return {
        view: 'front',
        mode: 'static',
        front: {
          hipShiftX: -6,
          hipDropY: 3,
          torsoTilt: -30,
          headTilt: -6,
          lUpperArm: 34,
          lForearm: -4,
          rUpperArm: 22,
          rForearm: 6
        }
      };
    }

    if (postureKey === 'LEAN_RIGHT' || act === 'LEAN_RIGHT' || act === 'LEAN_BACK_RIGHT') {
      return {
        view: 'front',
        mode: 'static',
        front: {
          hipShiftX: 6,
          hipDropY: 3,
          torsoTilt: 30,
          headTilt: 6,
          lUpperArm: -22,
          lForearm: -6,
          rUpperArm: -34,
          rForearm: 4
        }
      };
    }

    // Side-view actions
    if (postureKey === 'ADJUST' || act === 'ADJUST' || act === 'WALKING') {
      return {
        view: 'side',
        mode: 'walk',
        side: this._computeGroundedSidePose({
          footX: 280,
          shinTiltDeg: 4,
          thighBackDeg: 6,
          torsoAngle: 8,
          headAngle: -4,
          fUpperArm: 14,
          fForearm: -22,
          bUpperArm: -14,
          bForearm: -18
        })
      };
    }

    if (postureKey === 'WAIST_BENT_90' || act === 'SA4') {
      return {
        view: 'side',
        mode: 'static',
        side: this._computeGroundedSidePose({
          footX: 274,
          shinTiltDeg: 3,
          thighBackDeg: 18,
          torsoAngle: 88,
          headAngle: -38,
          // Arms hang vertically down with gravity (world angle ~ 2° -> local = -torsoAngle + 2)
          fUpperArm: -84,
          fForearm: -6,
          bUpperArm: -90,
          bForearm: -4
        })
      };
    }

    if (postureKey === 'WAIST_BENT_45' || act === 'SA3' || act === 'DA2' || act === 'DA5') {
      return {
        view: 'side',
        mode: 'static',
        side: this._computeGroundedSidePose({
          footX: 276,
          shinTiltDeg: 5,
          thighBackDeg: 13,
          torsoAngle: 45,
          headAngle: -20,
          // Arms hang naturally straight down
          fUpperArm: -41,
          fForearm: -8,
          bUpperArm: -47,
          bForearm: -6
        })
      };
    }

    if (postureKey === 'FULL_SQUAT' || act === 'SA5' || act === 'SA6' || act === 'DA3' || act === 'DA6') {
      const armsRaised = (act === 'SA6');
      const isTurn = (act === 'DA6');
      return {
        view: 'side',
        mode: isTurn ? 'turn' : 'static',
        side: this._computeGroundedSidePose({
          footX: 284,
          shinTiltDeg: 32,
          thighBackDeg: 78,
          torsoAngle: 22,
          headAngle: -14,
          fUpperArm: armsRaised ? -136 : -36,
          fForearm: armsRaised ? -18 : -16,
          bUpperArm: armsRaised ? -128 : -44,
          bForearm: armsRaised ? -14 : -14
        })
      };
    }

    if (postureKey === 'LEAN_BACK' || act === 'LEAN_BACK') {
      return {
        view: 'side',
        mode: 'static',
        side: this._computeGroundedSidePose({
          footX: 284,
          shinTiltDeg: 9,
          thighBackDeg: -6,
          torsoAngle: -36,
          headAngle: 20,
          // Arms swing forward to counterbalance backward lean
          fUpperArm: -16,
          fForearm: -26,
          bUpperArm: -8,
          bForearm: -22
        })
      };
    }

    // Default: STANDING (SA1, SA2, DA1, DA4)
    const armsRaised = (act === 'SA2');
    const isTurn = (act === 'DA1');
    return {
      view: 'side',
      mode: isTurn ? 'turn' : 'static',
      side: this._computeGroundedSidePose({
        footX: 280,
        shinTiltDeg: 2,
        thighBackDeg: 2,
        torsoAngle: 0,
        headAngle: 0,
        fUpperArm: armsRaised ? -132 : 4,
        fForearm: armsRaised ? -14 : -8,
        bUpperArm: armsRaised ? -124 : -4,
        bForearm: armsRaised ? -12 : -6
      })
    };
  }

  // ================= SVG STAGE CONSTRUCTION ================= //

  _buildSvgStage() {
    this.containerEl.innerHTML = `
      <div id="pv-stage-wrapper" class="posture-stage-wrapper pv-hide-details relative w-full h-full flex items-center justify-center select-none overflow-hidden">
        <!-- Corner View Mode Pill -->
        <div id="pv-view-pill" class="pv-detail-el absolute top-3 left-3 z-10 inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-slate-100/90 border border-slate-200 text-[10px] sm:text-[11px] font-mono font-bold text-slate-600 shadow-xs backdrop-blur-xs">
          <span id="pv-view-dot" class="w-1.5 h-1.5 rounded-full bg-emerald-500"></span>
          <span id="pv-view-label">SIDE VIEW</span>
        </div>

        <!-- Corner Live Angle Pill -->
        <div id="pv-angle-pill" class="pv-detail-el absolute top-3 right-3 z-10 inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-slate-100/90 border border-slate-200 text-[10px] sm:text-[11px] font-mono font-bold text-slate-700 shadow-xs backdrop-blur-xs">
          <span class="text-slate-400">SPINE</span>
          <span id="pv-angle-val" class="text-emerald-600">0°</span>
        </div>

        <svg id="posture-worker-svg" viewBox="0 0 560 440" class="w-full h-full max-h-full max-w-full" preserveAspectRatio="xMidYMid meet" role="img" aria-label="Animated Posture Visualization">
          <defs>
            <!-- Subtle Engineering Grid -->
            <pattern id="pv-grid" width="28" height="28" patternUnits="userSpaceOnUse">
              <path d="M 28 0 L 0 0 0 28" fill="none" stroke="#e2e8f0" stroke-width="0.7" opacity="0.65"/>
            </pattern>
            <!-- Floor Fade Gradient -->
            <linearGradient id="pv-floor-grad" x1="0" y1="0" x2="1" y2="0">
              <stop offset="0%" stop-color="#cbd5e1" stop-opacity="0"/>
              <stop offset="20%" stop-color="#94a3b8" stop-opacity="0.7"/>
              <stop offset="80%" stop-color="#94a3b8" stop-opacity="0.7"/>
              <stop offset="100%" stop-color="#cbd5e1" stop-opacity="0"/>
            </linearGradient>
            <!-- Hard Hat Gradient -->
            <linearGradient id="pv-helmet-grad" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stop-color="#fde047"/>
              <stop offset="55%" stop-color="#facc15"/>
              <stop offset="100%" stop-color="#eab308"/>
            </linearGradient>
            <!-- Jacket Fabric Gradient -->
            <linearGradient id="pv-jacket-grad" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stop-color="#e2e8f0"/>
              <stop offset="100%" stop-color="#cbd5e1"/>
            </linearGradient>
            <!-- Back Limb Darker Shade (Depth) -->
            <linearGradient id="pv-back-limb" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stop-color="#cbd5e1"/>
              <stop offset="100%" stop-color="#94a3b8"/>
            </linearGradient>
            <!-- Lumbar Glow Filter -->
            <filter id="pv-glow" x="-50%" y="-50%" width="200%" height="200%">
              <feGaussianBlur stdDeviation="4" result="blur"/>
              <feMerge>
                <feMergeNode in="blur"/>
                <feMergeNode in="SourceGraphic"/>
              </feMerge>
            </filter>
          </defs>

          <!-- Background Grid (Detail Mode) -->
          <rect class="pv-detail-el" x="0" y="0" width="560" height="386" fill="url(#pv-grid)" opacity="0.55"/>

          <!-- Ground Floor Line & Ticks (Detail Mode) -->
          <line class="pv-detail-el" x1="36" y1="386" x2="524" y2="386" stroke="url(#pv-floor-grad)" stroke-width="2.5" stroke-linecap="round"/>
          <g id="pv-floor-ticks" class="pv-detail-el" opacity="0.45" stroke="#94a3b8" stroke-width="1.5" stroke-linecap="round">
            <line x1="120" y1="392" x2="136" y2="392"/>
            <line x1="185" y1="392" x2="201" y2="392"/>
            <line x1="250" y1="392" x2="266" y2="392"/>
            <line x1="315" y1="392" x2="331" y2="392"/>
            <line x1="380" y1="392" x2="396" y2="392"/>
            <line x1="445" y1="392" x2="461" y2="392"/>
          </g>

          <!-- Dynamic Floor Shadow -->
          <ellipse id="pv-shadow" cx="280" cy="389" rx="54" ry="8" fill="#0f172a" opacity="0.12"/>

          <!-- Biomechanical Protractor / Angle Overlay (Detail Mode) -->
          <g id="pv-protractor" class="pv-detail-el">
            <!-- Vertical Reference Axis -->
            <line id="pv-ref-line" x1="280" y1="234" x2="280" y2="110" stroke="#94a3b8" stroke-width="1.5" stroke-dasharray="5 5"/>
            <!-- Current Spine Vector Line -->
            <line id="pv-spine-line" x1="280" y1="234" x2="280" y2="130" stroke="#10b981" stroke-width="2" stroke-dasharray="4 3" opacity="0.75"/>
            <!-- Swept Angle Sector + Arc -->
            <path id="pv-angle-sector" d="" fill="rgba(16,185,129,0.14)"/>
            <path id="pv-angle-arc" d="" fill="none" stroke="#10b981" stroke-width="2.5" stroke-linecap="round"/>
            <!-- Floating Angle Badge -->
            <g id="pv-arc-badge" transform="translate(320, 165)">
              <rect x="-24" y="-12" width="48" height="22" rx="11" fill="#ffffff" stroke="#10b981" stroke-width="1.8"/>
              <text id="pv-arc-text" x="0" y="3" text-anchor="middle" font-family="JetBrains Mono, monospace" font-size="11.5" font-weight="700" fill="#059669">0°</text>
            </g>
            <!-- Motion / Turn Indicator (shown for ADJUST & DA1/DA6) -->
            <g id="pv-motion-indicator" opacity="0">
              <path id="pv-motion-wave-1" d="M 190 210 Q 175 225 190 240" fill="none" stroke="#6366f1" stroke-width="2.2" stroke-linecap="round"/>
              <path id="pv-motion-wave-2" d="M 176 202 Q 158 225 176 248" fill="none" stroke="#6366f1" stroke-width="1.8" stroke-linecap="round" opacity="0.6"/>
            </g>
            <!-- 180 Turn Indicator (shown for DA1/DA6) -->
            <g id="pv-turn-indicator" opacity="0" transform="translate(280, 76)">
              <path d="M -32 8 A 34 12 0 1 1 32 8" fill="none" stroke="#0891b2" stroke-width="2.2" stroke-linecap="round" stroke-dasharray="5 3"/>
              <polygon points="34,11 26,3 24,13" fill="#0891b2"/>
              <text x="0" y="-6" text-anchor="middle" font-family="JetBrains Mono, monospace" font-size="10.5" font-weight="700" fill="#0891b2">180° TURN</text>
            </g>
          </g>

          <!-- ==================== SIDE-VIEW WORKER RIG ==================== -->
          <g id="pv-rig-side" class="pv-rig pv-rig-visible">
            <g id="pv-side-flip" transform="translate(280, 0) scale(1, 1) translate(-280, 0)">
              <g id="pv-side-hip" transform="translate(280, 234)">

                <!-- 1. BACK ARM (behind torso) -->
                <g id="pv-s-torso-backarm-anchor" transform="rotate(0)">
                  <g id="pv-s-b-upperarm" transform="translate(0, -72) rotate(-4)">
                    <rect x="-8" y="-4" width="16" height="48" rx="8" fill="url(#pv-back-limb)" stroke="#334155" stroke-width="1.8"/>
                    <rect x="-2" y="2" width="4" height="38" rx="2" fill="#2563eb" opacity="0.65"/>
                    <g id="pv-s-b-forearm" transform="translate(0, 42) rotate(-4)">
                      <rect x="-7" y="-4" width="14" height="34" rx="7" fill="url(#pv-back-limb)" stroke="#334155" stroke-width="1.8"/>
                      <rect x="-7.5" y="23" width="15" height="6" rx="2.5" fill="#1d4ed8" stroke="#1e293b" stroke-width="1.2"/>
                      <!-- Tan Work Glove -->
                      <path d="M -6.5 29 L 6.5 29 L 8 40 C 8 44 4 46 0 46 C -4 46 -7.5 44 -7.5 39 Z" fill="#d9a05b" stroke="#334155" stroke-width="1.6"/>
                    </g>
                  </g>
                </g>

                <!-- 2. BACK LEG (behind front leg) -->
                <g id="pv-s-b-thigh" transform="translate(-3, 2) rotate(-2)">
                  <rect x="-12" y="-6" width="24" height="72" rx="11" fill="url(#pv-back-limb)" stroke="#334155" stroke-width="1.8"/>
                  <!-- Knee Pad -->
                  <rect x="2" y="50" width="10" height="18" rx="4" fill="#475569" opacity="0.85"/>
                  <g id="pv-s-b-shin" transform="translate(0, 66) rotate(2)">
                    <rect x="-10.5" y="-5" width="21" height="70" rx="9" fill="url(#pv-back-limb)" stroke="#334155" stroke-width="1.8"/>
                    <!-- Neon Reflective Safety Bands -->
                    <rect x="-10" y="34" width="20" height="4.5" fill="#a3e635" stroke="#334155" stroke-width="0.9"/>
                    <rect x="-10" y="42" width="20" height="4.5" fill="#a3e635" stroke="#334155" stroke-width="0.9"/>
                    <!-- Boot -->
                    <g id="pv-s-b-foot" transform="translate(0, 64) rotate(0)">
                      <path d="M -11 -2 L 10 -2 L 15 6 L 26 9 C 29 10 30 14 27 17 L -12 17 C -14 17 -15 14 -14 10 Z" fill="#334155" stroke="#0f172a" stroke-width="1.8"/>
                      <line x1="-13" y1="15" x2="27" y2="15" stroke="#ea580c" stroke-width="2" stroke-linecap="round"/>
                    </g>
                  </g>
                </g>

                <!-- 3. FRONT LEG -->
                <g id="pv-s-f-thigh" transform="translate(2, 2) rotate(2)">
                  <rect x="-13" y="-7" width="26" height="74" rx="12" fill="url(#pv-jacket-grad)" stroke="#1e293b" stroke-width="2"/>
                  <!-- Cargo Pocket -->
                  <rect x="-10" y="18" width="16" height="20" rx="3" fill="#cbd5e1" stroke="#334155" stroke-width="1.4"/>
                  <rect x="-10" y="18" width="16" height="5" rx="1.5" fill="#2563eb"/>
                  <!-- Knee Pad -->
                  <path d="M 2 50 L 12 52 L 12 67 L 1 68 Z" fill="#475569" stroke="#1e293b" stroke-width="1.2"/>
                  <g id="pv-s-f-shin" transform="translate(0, 66) rotate(-2)">
                    <rect x="-11" y="-5" width="22" height="70" rx="9" fill="url(#pv-jacket-grad)" stroke="#1e293b" stroke-width="2"/>
                    <!-- Neon Reflective Safety Bands -->
                    <rect x="-10.5" y="34" width="21" height="5" fill="#bef264" stroke="#334155" stroke-width="1"/>
                    <rect x="-10.5" y="42" width="21" height="5" fill="#bef264" stroke="#334155" stroke-width="1"/>
                    <!-- Safety Boot -->
                    <g id="pv-s-f-foot" transform="translate(0, 64) rotate(0)">
                      <path d="M -11 -2 L 11 -2 L 16 6 L 28 9 C 31 10 32 14 29 17 L -13 17 C -15 17 -16 14 -15 10 Z" fill="#1e293b" stroke="#0f172a" stroke-width="2"/>
                      <line x1="-14" y1="15" x2="29" y2="15" stroke="#f97316" stroke-width="2.2" stroke-linecap="round"/>
                      <line x1="8" y1="3" x2="15" y2="6" stroke="#64748b" stroke-width="1.4" stroke-linecap="round"/>
                    </g>
                  </g>
                </g>

                <!-- 4. TORSO + CHEST IMU + HEAD + FRONT ARM -->
                <g id="pv-s-torso" transform="rotate(0)">
                  <!-- Jacket Body -->
                  <path d="M -17 4 C -20 -18 -20 -58 -16 -78 C -14 -85 12 -85 16 -76 C 21 -56 20 -16 17 4 Z" fill="url(#pv-jacket-grad)" stroke="#1e293b" stroke-width="2"/>
                  <!-- Blue Waistband & Collar -->
                  <rect x="-18" y="-5" width="36" height="9" rx="3" fill="#2563eb" stroke="#1e293b" stroke-width="1.6"/>
                  <path d="M -11 -80 L 12 -79 L 10 -89 L -9 -90 Z" fill="#2563eb" stroke="#1e293b" stroke-width="1.6"/>
                  <!-- Blue Side Stripe & Chest Pocket -->
                  <path d="M 11 -75 L 15 -75 L 16 -5 L 12 -5 Z" fill="#2563eb" opacity="0.85"/>
                  <rect x="2" y="-62" width="11" height="14" rx="2" fill="#f1f5f9" stroke="#334155" stroke-width="1.3"/>
                  <line x1="2" y1="-57" x2="13" y2="-57" stroke="#2563eb" stroke-width="2"/>
                  <!-- Clipped Chest IMU / Radiation Dosimeter Unit -->
                  <g transform="translate(15, -62)">
                    <rect x="0" y="-12" width="2.8" height="14" rx="1.2" fill="#1e293b"/>
                    <rect x="-2" y="0" width="9" height="18" rx="2.5" fill="#1e293b" stroke="#0f172a" stroke-width="1.2"/>
                    <circle id="pv-s-imu-led" cx="3" cy="5" r="2" fill="#10b981"/>
                  </g>

                  <!-- Lumbar Ergonomic Spine Stress Glow (Detail Mode) -->
                  <g class="pv-detail-el">
                    <circle id="pv-s-lumbar-glow" cx="0" cy="-6" r="10" fill="#10b981" opacity="0.28" filter="url(#pv-glow)"/>
                    <circle id="pv-s-lumbar-dot" cx="0" cy="-6" r="4" fill="#10b981" stroke="#ffffff" stroke-width="1.5"/>
                  </g>

                  <!-- HEAD + YELLOW SAFETY HARD HAT -->
                  <g id="pv-s-head" transform="translate(1, -88) rotate(0)">
                    <!-- Neck -->
                    <rect x="-6.5" y="-10" width="13" height="14" rx="4" fill="#e5a97c" stroke="#1e293b" stroke-width="1.6"/>
                    <!-- Head Profile -->
                    <path d="M -11 -26 C -11 -38 11 -39 14 -24 L 16.5 -19 C 17.5 -17.5 16 -16 14.5 -15.5 L 14 -10 C 13.5 -6 9 -5 4 -6 L -6 -7 C -12 -9 -13 -18 -11 -26 Z" fill="#eab083" stroke="#1e293b" stroke-width="1.8"/>
                    <!-- Hair & Ear -->
                    <path d="M -12 -24 C -13 -16 -9 -10 -4 -10 L -2 -18 C -1 -22 3 -24 7 -24 L 8 -28 C 2 -32 -10 -31 -12 -24 Z" fill="#47382e" stroke="#1e293b" stroke-width="1.2"/>
                    <ellipse cx="-2" cy="-18" rx="3" ry="4.5" fill="#e29f6e" stroke="#1e293b" stroke-width="1.2"/>
                    <!-- Eye & Eyebrow -->
                    <circle cx="10.5" cy="-22" r="1.4" fill="#1e293b"/>
                    <line x1="8" y1="-25" x2="13" y2="-24.5" stroke="#3b2f2f" stroke-width="1.5" stroke-linecap="round"/>
                    <!-- Yellow Safety Hard Hat -->
                    <path d="M -17 -26 C -17 -45 -6 -51 5 -50 C 14 -49 18 -40 18 -29 L 25 -26 C 26 -25 25 -23 22 -23 L -16 -23 C -19 -23 -19 -25 -17 -26 Z" fill="url(#pv-helmet-grad)" stroke="#1e293b" stroke-width="2" stroke-linejoin="round"/>
                    <!-- Helmet Ridge & Highlight -->
                    <path d="M -10 -45 C -2 -49 7 -47 12 -39" fill="none" stroke="#fef08a" stroke-width="2.2" stroke-linecap="round"/>
                    <line x1="-16" y1="-27" x2="18" y2="-27" stroke="#ca8a04" stroke-width="1.5"/>
                  </g>

                  <!-- FRONT ARM -->
                  <g id="pv-s-f-upperarm" transform="translate(-1, -72) rotate(4)">
                    <rect x="-8.5" y="-5" width="17" height="50" rx="8.5" fill="url(#pv-jacket-grad)" stroke="#1e293b" stroke-width="2"/>
                    <rect x="-2.5" y="1" width="5" height="40" rx="2.5" fill="#2563eb"/>
                    <g id="pv-s-f-forearm" transform="translate(0, 42) rotate(-6)">
                      <rect x="-7.5" y="-4" width="15" height="35" rx="7.5" fill="url(#pv-jacket-grad)" stroke="#1e293b" stroke-width="2"/>
                      <rect x="-2" y="1" width="4" height="24" rx="2" fill="#2563eb"/>
                      <rect x="-8" y="24" width="16" height="6" rx="2.5" fill="#2563eb" stroke="#1e293b" stroke-width="1.3"/>
                      <!-- Tan Protective Glove -->
                      <path d="M -7 30 L 7 30 L 8.5 41 C 8.5 45.5 4.5 48 0 48 C -4.5 48 -8 45 -8 40 Z" fill="#e0ab66" stroke="#1e293b" stroke-width="1.8"/>
                      <line x1="-2.5" y1="38" x2="-2.5" y2="46" stroke="#925e25" stroke-width="1.1"/>
                      <line x1="2.5" y1="38" x2="2.5" y2="46" stroke="#925e25" stroke-width="1.1"/>
                    </g>
                  </g>
                </g>

              </g>
            </g>
          </g>

          <!-- ==================== FRONT-VIEW WORKER RIG (LEAN LEFT / RIGHT) ==================== -->
          <g id="pv-rig-front" class="pv-rig pv-rig-hidden">
            <g id="pv-front-root" transform="translate(280, 234)">

              <!-- STATIC PLANTED LOWER BODY (Legs anchored cleanly on floor) -->
              <g id="pv-f-legs">
                <!-- Left Leg (viewer left) -->
                <path d="M -26 0 L -4 0 L -6 68 L -9 136 L -31 136 L -30 68 Z" fill="url(#pv-jacket-grad)" stroke="#1e293b" stroke-width="2" stroke-linejoin="round"/>
                <rect x="-32" y="20" width="7" height="22" rx="2" fill="#cbd5e1" stroke="#334155" stroke-width="1.4"/>
                <rect x="-30" y="54" width="23" height="26" rx="3" fill="#64748b" opacity="0.55"/>
                <rect x="-30.5" y="96" width="22" height="5" fill="#bef264" stroke="#334155" stroke-width="1"/>
                <rect x="-30.5" y="104" width="22" height="5" fill="#bef264" stroke="#334155" stroke-width="1"/>
                <!-- Left Safety Boot -->
                <path d="M -31 135 L -9 135 L -7 148 C -7 152 -12 153 -21 153 C -32 153 -36 151 -35 146 Z" fill="#eab308" stroke="#1e293b" stroke-width="2"/>
                <line x1="-35" y1="151" x2="-8" y2="151" stroke="#1e293b" stroke-width="3" stroke-linecap="round"/>

                <!-- Right Leg (viewer right) -->
                <path d="M 4 0 L 26 0 L 30 68 L 31 136 L 9 136 L 6 68 Z" fill="url(#pv-jacket-grad)" stroke="#1e293b" stroke-width="2" stroke-linejoin="round"/>
                <rect x="25" y="20" width="7" height="22" rx="2" fill="#cbd5e1" stroke="#334155" stroke-width="1.4"/>
                <rect x="7" y="54" width="23" height="26" rx="3" fill="#64748b" opacity="0.55"/>
                <rect x="8.5" y="96" width="22" height="5" fill="#bef264" stroke="#334155" stroke-width="1"/>
                <rect x="8.5" y="104" width="22" height="5" fill="#bef264" stroke="#334155" stroke-width="1"/>
                <!-- Right Safety Boot -->
                <path d="M 9 135 L 31 135 L 35 146 C 36 151 32 153 21 153 C 12 153 7 152 7 148 Z" fill="#eab308" stroke="#1e293b" stroke-width="2"/>
                <line x1="8" y1="151" x2="35" y2="151" stroke="#1e293b" stroke-width="3" stroke-linecap="round"/>

                <!-- Pelvis Seam -->
                <path d="M -27 -4 L 27 -4 L 25 14 L 0 22 L -25 14 Z" fill="url(#pv-jacket-grad)" stroke="#1e293b" stroke-width="2" stroke-linejoin="round"/>
              </g>

              <!-- LATERALLY ARTICULATED UPPER BODY -->
              <g id="pv-f-torso" transform="translate(0, -4) rotate(0)">
                <!-- Jacket Body -->
                <path d="M -26 2 L -33 -74 C -33 -82 -16 -87 0 -87 C 16 -87 33 -82 33 -74 L 26 2 Z" fill="url(#pv-jacket-grad)" stroke="#1e293b" stroke-width="2" stroke-linejoin="round"/>
                <!-- Center Zipper Flap & Waistband -->
                <rect x="-3" y="-84" width="6" height="84" fill="#2563eb" opacity="0.9"/>
                <rect x="-27" y="-6" width="54" height="9" rx="3" fill="#2563eb" stroke="#1e293b" stroke-width="1.6"/>
                <!-- Blue Collar -->
                <path d="M -15 -84 L 15 -84 L 12 -94 L -12 -94 Z" fill="#2563eb" stroke="#1e293b" stroke-width="1.6"/>
                <!-- Chest Pockets & NuCare Dosimeter -->
                <rect x="-23" y="-62" width="15" height="14" rx="2" fill="#f1f5f9" stroke="#334155" stroke-width="1.3"/>
                <rect x="8" y="-62" width="15" height="14" rx="2" fill="#f1f5f9" stroke="#334155" stroke-width="1.3"/>
                <text x="15.5" y="-66" text-anchor="middle" font-family="Plus Jakarta Sans, sans-serif" font-size="6.5" font-weight="800" fill="#0891b2">NUCARE</text>
                <!-- Chest IMU / Radio -->
                <g transform="translate(11, -59)">
                  <rect x="1.5" y="-8" width="2.4" height="10" rx="1" fill="#1e293b"/>
                  <rect x="0" y="0" width="10" height="15" rx="2" fill="#1e293b"/>
                  <circle id="pv-f-imu-led" cx="5" cy="4.5" r="1.8" fill="#10b981"/>
                </g>

                <!-- Lumbar Lateral Flexion Glow (Detail Mode) -->
                <g class="pv-detail-el">
                  <circle id="pv-f-lumbar-glow" cx="0" cy="-4" r="11" fill="#a855f7" opacity="0.28" filter="url(#pv-glow)"/>
                  <circle id="pv-f-lumbar-dot" cx="0" cy="-4" r="4" fill="#a855f7" stroke="#ffffff" stroke-width="1.5"/>
                </g>

                <!-- LEFT ARM (viewer left) -->
                <g id="pv-f-l-upperarm" transform="translate(-33, -72) rotate(8)">
                  <rect x="-8" y="-4" width="16" height="48" rx="8" fill="url(#pv-jacket-grad)" stroke="#1e293b" stroke-width="2"/>
                  <rect x="-7.5" y="2" width="4.5" height="38" rx="2" fill="#2563eb"/>
                  <g id="pv-f-l-forearm" transform="translate(0, 42) rotate(-4)">
                    <rect x="-7" y="-4" width="14" height="35" rx="7" fill="url(#pv-jacket-grad)" stroke="#1e293b" stroke-width="2"/>
                    <rect x="-7.5" y="24" width="15" height="6" rx="2.5" fill="#2563eb" stroke="#1e293b" stroke-width="1.2"/>
                    <path d="M -6.5 30 L 6.5 30 L 7.5 41 C 7.5 45 4 47 0 47 C -4 47 -7.5 45 -7.5 40 Z" fill="#e0ab66" stroke="#1e293b" stroke-width="1.7"/>
                  </g>
                </g>

                <!-- RIGHT ARM (viewer right) -->
                <g id="pv-f-r-upperarm" transform="translate(33, -72) rotate(-8)">
                  <rect x="-8" y="-4" width="16" height="48" rx="8" fill="url(#pv-jacket-grad)" stroke="#1e293b" stroke-width="2"/>
                  <rect x="3" y="2" width="4.5" height="38" rx="2" fill="#2563eb"/>
                  <g id="pv-f-r-forearm" transform="translate(0, 42) rotate(4)">
                    <rect x="-7" y="-4" width="14" height="35" rx="7" fill="url(#pv-jacket-grad)" stroke="#1e293b" stroke-width="2"/>
                    <rect x="-7.5" y="24" width="15" height="6" rx="2.5" fill="#2563eb" stroke="#1e293b" stroke-width="1.2"/>
                    <path d="M -6.5 30 L 6.5 30 L 7.5 41 C 7.5 45 4 47 0 47 C -4 47 -7.5 45 -7.5 40 Z" fill="#e0ab66" stroke="#1e293b" stroke-width="1.7"/>
                  </g>
                </g>

                <!-- HEAD + HARD HAT (Front View) -->
                <g id="pv-f-head" transform="translate(0, -90) rotate(0)">
                  <rect x="-7" y="-10" width="14" height="14" rx="4" fill="#e5a97c" stroke="#1e293b" stroke-width="1.6"/>
                  <!-- Ears -->
                  <ellipse cx="-14" cy="-21" rx="3" ry="5" fill="#e29f6e" stroke="#1e293b" stroke-width="1.4"/>
                  <ellipse cx="14" cy="-21" rx="3" ry="5" fill="#e29f6e" stroke="#1e293b" stroke-width="1.4"/>
                  <!-- Face -->
                  <rect x="-13" y="-36" width="26" height="28" rx="12" fill="#eab083" stroke="#1e293b" stroke-width="1.8"/>
                  <!-- Eyes & Smile -->
                  <circle cx="-5" cy="-22" r="1.5" fill="#1e293b"/>
                  <circle cx="5" cy="-22" r="1.5" fill="#1e293b"/>
                  <line x1="-8" y1="-25.5" x2="-2.5" y2="-25" stroke="#3b2f2f" stroke-width="1.5" stroke-linecap="round"/>
                  <line x1="2.5" y1="-25" x2="8" y2="-25.5" stroke="#3b2f2f" stroke-width="1.5" stroke-linecap="round"/>
                  <path d="M -4 -14 Q 0 -12 4 -14" fill="none" stroke="#7c4a2d" stroke-width="1.4" stroke-linecap="round"/>
                  <!-- Front Yellow Safety Hard Hat -->
                  <path d="M -18 -27 C -18 -46 -10 -53 0 -53 C 10 -53 18 -46 18 -27 Z" fill="url(#pv-helmet-grad)" stroke="#1e293b" stroke-width="2"/>
                  <path d="M -21 -27 L 21 -27 C 22 -24 19 -23 16 -23 L -16 -23 C -19 -23 -22 -24 -21 -27 Z" fill="#facc15" stroke="#1e293b" stroke-width="1.8"/>
                  <!-- Helmet Center Rib -->
                  <path d="M -4 -52 L 4 -52 L 5 -28 L -5 -28 Z" fill="#fef08a" opacity="0.7" stroke="#ca8a04" stroke-width="1"/>
                </g>
              </g>
            </g>
          </g>
        </svg>
      </div>
    `;

    // Cache all animated SVG node references once (zero DOM queries in 60fps loop)
    const q = (id) => document.getElementById(id);
    this.els = {
      stageWrapper: q('pv-stage-wrapper'),
      viewDot: q('pv-view-dot'),
      viewLabel: q('pv-view-label'),
      angleVal: q('pv-angle-val'),
      shadow: q('pv-shadow'),
      floorTicks: q('pv-floor-ticks'),
      refLine: q('pv-ref-line'),
      spineLine: q('pv-spine-line'),
      angleSector: q('pv-angle-sector'),
      angleArc: q('pv-angle-arc'),
      arcBadge: q('pv-arc-badge'),
      arcBadgeRect: q('pv-arc-badge')?.querySelector('rect'),
      arcText: q('pv-arc-text'),
      motionInd: q('pv-motion-indicator'),
      turnInd: q('pv-turn-indicator'),

      rigSide: q('pv-rig-side'),
      sideFlip: q('pv-side-flip'),
      sideHip: q('pv-side-hip'),
      sTorso: q('pv-s-torso'),
      sTorsoBackArm: q('pv-s-torso-backarm-anchor'),
      sHead: q('pv-s-head'),
      sFThigh: q('pv-s-f-thigh'),
      sFShin: q('pv-s-f-shin'),
      sFFoot: q('pv-s-f-foot'),
      sBThigh: q('pv-s-b-thigh'),
      sBShin: q('pv-s-b-shin'),
      sBFoot: q('pv-s-b-foot'),
      sFUpperArm: q('pv-s-f-upperarm'),
      sFForearm: q('pv-s-f-forearm'),
      sBUpperArm: q('pv-s-b-upperarm'),
      sBForearm: q('pv-s-b-forearm'),
      sLumbarGlow: q('pv-s-lumbar-glow'),
      sLumbarDot: q('pv-s-lumbar-dot'),
      sImuLed: q('pv-s-imu-led'),

      rigFront: q('pv-rig-front'),
      frontRoot: q('pv-front-root'),
      fTorso: q('pv-f-torso'),
      fHead: q('pv-f-head'),
      fLUpperArm: q('pv-f-l-upperarm'),
      fLForearm: q('pv-f-l-forearm'),
      fRUpperArm: q('pv-f-r-upperarm'),
      fRForearm: q('pv-f-r-forearm'),
      fLumbarGlow: q('pv-f-lumbar-glow'),
      fLumbarDot: q('pv-f-lumbar-dot'),
      fImuLed: q('pv-f-imu-led')
    };
  }

  // ================= PUBLIC API ================= //

  setPosture(newPosture, force = false, actionCode = null) {
    if (!newPosture) return;
    const key = String(newPosture).toUpperCase().trim().replace(/[-\s]+/g, '_');
    const normAction = actionCode ? String(actionCode).toUpperCase().trim().replace(/[-\s]+/g, '_') : key;

    // Normalize alias keys like LEAN_BACK_LEFT -> LEAN_LEFT
    const canonicalKey =
      key === 'LEAN_BACK_LEFT' ? 'LEAN_LEFT' :
      key === 'LEAN_BACK_RIGHT' ? 'LEAN_RIGHT' :
      key === 'WALKING' ? 'ADJUST' :
      key;

    if (!force && this.posture === canonicalKey && this.actionCode === normAction) {
      return;
    }

    this.posture = canonicalKey;
    this.actionCode = normAction;
    this._applyTargetForAction(canonicalKey, normAction, force);
    this._updateOptionalText(canonicalKey);
  }

  _applyTargetForAction(postureKey, actionCode, snapImmediately = false) {
    const spec = this._getTargetPose(postureKey, actionCode);
    const prevView = this.activeView;
    this.activeView = spec.view;
    this.animMode = spec.mode || 'static';

    if (spec.view === 'front') {
      this.frontTarget = { ...spec.front };
      if (snapImmediately) {
        this.frontCurrent = { ...spec.front };
      } else if (prevView !== 'front') {
        // Start from upright 0° when entering Front View so user watches the worker smoothly lean
        this.frontCurrent = this._createDefaultFrontPose();
      }
    } else {
      this.sideTarget = { ...spec.side };
      if (snapImmediately) {
        this.sideCurrent = { ...spec.side };
      }
    }

    // Switch Side <-> Front rig visibility smoothly
    if (this.els.rigSide && this.els.rigFront) {
      if (this.activeView === 'front') {
        this.els.rigSide.classList.remove('pv-rig-visible');
        this.els.rigSide.classList.add('pv-rig-hidden');
        this.els.rigFront.classList.remove('pv-rig-hidden');
        this.els.rigFront.classList.add('pv-rig-visible');
      } else {
        this.els.rigFront.classList.remove('pv-rig-visible');
        this.els.rigFront.classList.add('pv-rig-hidden');
        this.els.rigSide.classList.remove('pv-rig-hidden');
        this.els.rigSide.classList.add('pv-rig-visible');
      }
    }

    // Update accent colors & corner view pill immediately
    const accent = PostureVisualizer.ACCENT_COLORS[postureKey] || PostureVisualizer.ACCENT_COLORS.STANDING;
    const isKo = (window.currentLang === 'ko');
    if (this.els.viewLabel) {
      if (this.activeView === 'front') {
        this.els.viewLabel.textContent = isKo ? '정면 보기' : 'FRONT VIEW';
      } else {
        this.els.viewLabel.textContent = isKo ? '측면 보기' : 'SIDE VIEW';
      }
    }
    if (this.els.viewDot) {
      this.els.viewDot.style.backgroundColor = accent.hex;
    }
    if (this.els.angleVal) {
      this.els.angleVal.style.color = accent.hex;
    }
    if (this.els.spineLine) this.els.spineLine.setAttribute('stroke', accent.hex);
    if (this.els.angleArc) this.els.angleArc.setAttribute('stroke', accent.hex);
    if (this.els.angleSector) this.els.angleSector.setAttribute('fill', accent.soft);
    if (this.els.arcBadgeRect) this.els.arcBadgeRect.setAttribute('stroke', accent.hex);
    if (this.els.arcText) this.els.arcText.setAttribute('fill', accent.hex);
    if (this.els.sLumbarGlow) this.els.sLumbarGlow.setAttribute('fill', accent.hex);
    if (this.els.sLumbarDot) this.els.sLumbarDot.setAttribute('fill', accent.hex);
    if (this.els.fLumbarGlow) this.els.fLumbarGlow.setAttribute('fill', accent.hex);
    if (this.els.fLumbarDot) this.els.fLumbarDot.setAttribute('fill', accent.hex);
  }

  _updateOptionalText(key) {
    const configs = window.POSTURE_CONFIGS || {};
    const info = configs[key] || configs.STANDING;
    if (!info) return;
    const isKo = (window.currentLang === 'ko');

    const tagEl = this.tagEl || (this.tagId ? document.getElementById(this.tagId) : null);
    if (tagEl) {
      tagEl.innerText = isKo ? (info.tagKo || info.tagEn) : info.tagEn;
    }
    const descEl = this.descEl || (this.descId ? document.getElementById(this.descId) : null);
    if (descEl) {
      descEl.innerText = isKo ? (info.descKo || info.descEn) : info.descEn;
    }
  }

  setShowDetail(enabled) {
    this.showDetail = Boolean(enabled);
    if (this.els.stageWrapper) {
      this.els.stageWrapper.classList.toggle('pv-hide-details', !this.showDetail);
    }
  }

  setSensorAngles(pitch, roll, yaw) {
    this.liveSensorPitch = (typeof pitch === 'number' && !Number.isNaN(pitch)) ? pitch : null;
    this.liveSensorRoll = (typeof roll === 'number' && !Number.isNaN(roll)) ? roll : null;
  }

  setTheme(theme) {
    this.theme = theme;
    this._applyTargetForAction(this.posture, this.actionCode, false);
  }

  resetCamera() {}

  // ================= 60FPS ANIMATION & INTERPOLATION LOOP ================= //

  _startLoop() {
    if (this.rafId) cancelAnimationFrame(this.rafId);
    this.lastFrameTs = performance.now();

    const tick = (now) => {
      const dt = Math.min((now - this.lastFrameTs) / 1000, 0.05); // clamp dt on tab switch
      this.lastFrameTs = now;
      this.elapsedTime += dt;

      this._stepAnimation(dt);
      this._renderSvg();

      this.rafId = requestAnimationFrame(tick);
    };

    this.rafId = requestAnimationFrame(tick);
  }

  _stepAnimation(dt) {
    // Crisp yet fluid exponential damping (frame-rate independent):
    // k = 12 reaches ~95% of target in ~250ms — responsive AND silky smooth!
    const smoothFactor = 1 - Math.exp(-12.5 * dt);

    if (this.activeView === 'side') {
      // Compute dynamic gait targets if walking (ADJUST)
      let desired = this.sideTarget;

      if (this.animMode === 'walk') {
        this.walkPhase += dt * 7.2; // lively natural walking cadence
        const p = this.walkPhase;
        const s = Math.sin(p);
        const c = Math.cos(p);
        const bob = Math.abs(s) * 5.5;

        // Gait leg & arm kinematics
        const fThigh = -26 * s;
        const fShin = Math.max(0, 34 * c) + 6;
        const fFoot = -fThigh - fShin + 8 * s;

        const bThigh = 26 * s;
        const bShin = Math.max(0, -34 * c) + 6;
        const bFoot = -bThigh - bShin - 8 * s;

        desired = {
          hipX: 280,
          hipY: 237 - bob,
          torsoAngle: 8 + 2.5 * Math.sin(2 * p),
          headAngle: -4 - 1.5 * Math.sin(2 * p),
          fThigh,
          fShin,
          fFoot,
          bThigh,
          bShin,
          bFoot,
          fUpperArm: 22 * s,
          fForearm: -22 - 8 * Math.max(0, -s),
          bUpperArm: -22 * s,
          bForearm: -20 - 8 * Math.max(0, s)
        };
      }

      // Smoothly interpolate every joint toward desired target
      const cur = this.sideCurrent;
      for (const k of Object.keys(cur)) {
        cur[k] += (desired[k] - cur[k]) * smoothFactor;
      }

      // 180° turn animation (DA1 / DA6)
      if (this.animMode === 'turn') {
        this.turnPhase += dt * 2.2;
        const targetFlip = Math.cos(this.turnPhase);
        // Avoid collapsing completely to 0 width for readability
        const clampedFlip = targetFlip >= 0 ? Math.max(0.22, targetFlip) : Math.min(-0.22, targetFlip);
        this.sideFacingScale += (clampedFlip - this.sideFacingScale) * (1 - Math.exp(-10 * dt));
      } else {
        this.turnPhase = 0;
        this.sideFacingScale += (1 - this.sideFacingScale) * (1 - Math.exp(-10 * dt));
      }
    } else {
      // Front view interpolation (LEAN_LEFT / LEAN_RIGHT)
      const cur = this.frontCurrent;
      const tgt = this.frontTarget;
      for (const k of Object.keys(cur)) {
        cur[k] += (tgt[k] - cur[k]) * smoothFactor;
      }
    }
  }

  _renderSvg() {
    const e = this.els;
    if (!e.rigSide) return;

    const t = this.elapsedTime;
    const breath = Math.sin(t * 2.4); // subtle alive breathing
    const pulse = 0.5 + 0.5 * Math.sin(t * 5.2);
    const accent = PostureVisualizer.ACCENT_COLORS[this.posture] || PostureVisualizer.ACCENT_COLORS.STANDING;

    // Blinking chest IMU LED
    const ledColor = (Math.sin(t * 6.0) > -0.2) ? '#10b981' : '#065f46';
    if (e.sImuLed) e.sImuLed.setAttribute('fill', ledColor);
    if (e.fImuLed) e.fImuLed.setAttribute('fill', ledColor);

    if (this.activeView === 'side') {
      const s = this.sideCurrent;
      const isWalk = (this.animMode === 'walk');
      const isTurn = (this.animMode === 'turn');

      const hipYBreath = s.hipY + (isWalk ? 0 : breath * 1.1);
      const torsoBreath = s.torsoAngle + (isWalk ? 0 : breath * 0.65);

      e.sideFlip.setAttribute('transform', `translate(280, 0) scale(${this.sideFacingScale.toFixed(3)}, 1) translate(-280, 0)`);
      e.sideHip.setAttribute('transform', `translate(${s.hipX.toFixed(2)}, ${hipYBreath.toFixed(2)})`);
      e.sTorso.setAttribute('transform', `rotate(${torsoBreath.toFixed(2)})`);
      e.sTorsoBackArm.setAttribute('transform', `rotate(${torsoBreath.toFixed(2)})`);
      e.sHead.setAttribute('transform', `translate(1, -88) rotate(${(s.headAngle - breath * 0.4).toFixed(2)})`);

      e.sFThigh.setAttribute('transform', `translate(2, 2) rotate(${s.fThigh.toFixed(2)})`);
      e.sFShin.setAttribute('transform', `translate(0, 66) rotate(${s.fShin.toFixed(2)})`);
      e.sFFoot.setAttribute('transform', `translate(0, 64) rotate(${s.fFoot.toFixed(2)})`);

      e.sBThigh.setAttribute('transform', `translate(-3, 2) rotate(${s.bThigh.toFixed(2)})`);
      e.sBShin.setAttribute('transform', `translate(0, 66) rotate(${s.bShin.toFixed(2)})`);
      e.sBFoot.setAttribute('transform', `translate(0, 64) rotate(${s.bFoot.toFixed(2)})`);

      e.sFUpperArm.setAttribute('transform', `translate(-1, -72) rotate(${(s.fUpperArm + breath * 0.8).toFixed(2)})`);
      e.sFForearm.setAttribute('transform', `translate(0, 42) rotate(${s.fForearm.toFixed(2)})`);

      e.sBUpperArm.setAttribute('transform', `translate(0, -72) rotate(${(s.bUpperArm - breath * 0.6).toFixed(2)})`);
      e.sBForearm.setAttribute('transform', `translate(0, 42) rotate(${s.bForearm.toFixed(2)})`);

      // Dynamic floor shadow tracks center of gravity
      const shadowCx = s.hipX + Math.sin(torsoBreath * Math.PI / 180) * 28;
      const shadowRx = 48 + Math.abs(Math.sin(torsoBreath * Math.PI / 180)) * 22;
      if (e.shadow) {
        e.shadow.setAttribute('cx', shadowCx.toFixed(1));
        e.shadow.setAttribute('rx', shadowRx.toFixed(1));
      }

      if (this.showDetail) {
        // Dynamic lumbar warning pulse
        if (e.sLumbarGlow) {
          const r = accent.warn ? (10 + pulse * 5) : (8 + breath * 1);
          const op = accent.warn ? (0.28 + pulse * 0.25) : 0.2;
          e.sLumbarGlow.setAttribute('r', r.toFixed(1));
          e.sLumbarGlow.setAttribute('opacity', op.toFixed(2));
        }

        // Animated scrolling floor ticks when walking
        if (e.floorTicks) {
          const shift = isWalk ? -((t * 75) % 65) : 0;
          e.floorTicks.setAttribute('transform', `translate(${shift.toFixed(1)}, 0)`);
        }

        // Motion waves & 180° turn indicator
        if (e.motionInd) {
          e.motionInd.setAttribute('opacity', isWalk ? (0.45 + 0.35 * pulse).toFixed(2) : '0');
        }
        if (e.turnInd) {
          e.turnInd.setAttribute('opacity', isTurn ? (0.65 + 0.3 * pulse).toFixed(2) : '0');
        }

        // Live Protractor / Spine Angle Arc
        this._renderProtractor(s.hipX, hipYBreath - 6, torsoBreath);
      }
    } else {
      // FRONT VIEW RENDER
      const f = this.frontCurrent;
      const tiltBreath = f.torsoTilt + breath * 0.55;

      e.frontRoot.setAttribute('transform', `translate(${(280 + f.hipShiftX).toFixed(2)}, ${(234 + f.hipDropY).toFixed(2)})`);
      e.fTorso.setAttribute('transform', `translate(0, -4) rotate(${tiltBreath.toFixed(2)})`);
      e.fHead.setAttribute('transform', `translate(0, -90) rotate(${(f.headTilt - breath * 0.3).toFixed(2)})`);

      e.fLUpperArm.setAttribute('transform', `translate(-33, -72) rotate(${(f.lUpperArm + breath * 0.7).toFixed(2)})`);
      e.fLForearm.setAttribute('transform', `translate(0, 42) rotate(${f.lForearm.toFixed(2)})`);
      e.fRUpperArm.setAttribute('transform', `translate(33, -72) rotate(${(f.rUpperArm - breath * 0.7).toFixed(2)})`);
      e.fRForearm.setAttribute('transform', `translate(0, 42) rotate(${f.rForearm.toFixed(2)})`);

      if (e.shadow) {
        e.shadow.setAttribute('cx', (280 + f.hipShiftX + Math.sin(tiltBreath * Math.PI / 180) * 20).toFixed(1));
        e.shadow.setAttribute('rx', '54');
      }

      if (this.showDetail) {
        if (e.fLumbarGlow) {
          e.fLumbarGlow.setAttribute('r', (10 + pulse * 4).toFixed(1));
          e.fLumbarGlow.setAttribute('opacity', (0.25 + pulse * 0.22).toFixed(2));
        }
        if (e.floorTicks) e.floorTicks.setAttribute('transform', 'translate(0, 0)');
        if (e.motionInd) e.motionInd.setAttribute('opacity', '0');
        if (e.turnInd) e.turnInd.setAttribute('opacity', '0');

        this._renderProtractor(280 + f.hipShiftX, 230 + f.hipDropY, tiltBreath);
      }
    }
  }

  _renderProtractor(cx, cy, angleDeg) {
    const e = this.els;
    const rad = angleDeg * Math.PI / 180;
    const r = 68;
    const lineLen = 112;

    const endX = cx + lineLen * Math.sin(rad);
    const endY = cy - lineLen * Math.cos(rad);

    e.refLine.setAttribute('x1', cx.toFixed(1));
    e.refLine.setAttribute('y1', cy.toFixed(1));
    e.refLine.setAttribute('x2', cx.toFixed(1));
    e.refLine.setAttribute('y2', (cy - lineLen).toFixed(1));

    e.spineLine.setAttribute('x1', cx.toFixed(1));
    e.spineLine.setAttribute('y1', cy.toFixed(1));
    e.spineLine.setAttribute('x2', endX.toFixed(1));
    e.spineLine.setAttribute('y2', endY.toFixed(1));

    const absAngle = Math.abs(angleDeg);
    const displayDeg = Math.round(angleDeg);

    if (e.angleVal) {
      e.angleVal.textContent = `${displayDeg > 0 && this.activeView === 'front' ? '+' : ''}${displayDeg}°`;
    }

    if (absAngle < 3) {
      e.angleSector.setAttribute('d', '');
      e.angleArc.setAttribute('d', '');
      e.arcBadge.setAttribute('transform', `translate(${(cx + 46).toFixed(1)}, ${(cy - 86).toFixed(1)})`);
      e.arcText.textContent = '0°';
      return;
    }

    const startX = cx;
    const startY = cy - r;
    const arcEndX = cx + r * Math.sin(rad);
    const arcEndY = cy - r * Math.cos(rad);
    const sweepFlag = angleDeg >= 0 ? 1 : 0;

    e.angleArc.setAttribute(
      'd',
      `M ${startX.toFixed(1)} ${startY.toFixed(1)} A ${r} ${r} 0 0 ${sweepFlag} ${arcEndX.toFixed(1)} ${arcEndY.toFixed(1)}`
    );
    e.angleSector.setAttribute(
      'd',
      `M ${cx.toFixed(1)} ${cy.toFixed(1)} L ${startX.toFixed(1)} ${startY.toFixed(1)} A ${r} ${r} 0 0 ${sweepFlag} ${arcEndX.toFixed(1)} ${arcEndY.toFixed(1)} Z`
    );

    const midRad = rad * 0.5;
    const badgeDist = r + 26;
    const bx = cx + badgeDist * Math.sin(midRad);
    const by = cy - badgeDist * Math.cos(midRad);
    e.arcBadge.setAttribute('transform', `translate(${bx.toFixed(1)}, ${by.toFixed(1)})`);
    e.arcText.textContent = `${Math.abs(displayDeg)}°`;
  }
}

// Export as PostureVisualizer and backward-compatible alias
if (typeof window !== 'undefined') {
  window.PostureVisualizer = PostureVisualizer;
  window.Avatar3DVisualizer = PostureVisualizer;
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = PostureVisualizer;
}
