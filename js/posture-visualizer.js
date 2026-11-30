/**
 * PostureVisualizer — Real-time 60fps 2D SVG Skeletal Animation Engine
 * Lifelike NuCare safety worker technical illustration rig with:
 * - Organic human silhouette, warm fabric shading, and periodic eye blinking
 * - Flexible 2-segment spine (lumbar + thoracic) for natural posture curvature
 * - Damped spring-physics solver with biomechanical follow-through per joint group
 * - Grounded leg kinematics (boots 100% locked to FLOOR_Y during every transition)
 * - Seamless 2-phase pseudo-3D turntable Side <-> Front view transitions
 * - Live biomechanical protractor & angle overlay (Show Detail)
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
    this.activeView = 'side';    // Logical target view: 'side' | 'front'
    this.renderedView = 'side';  // Physically rendered rig: 'side' | 'front'
    this.animMode = 'static';
    this.showDetail = false;     // Default: clean human figure only

    // Animation loop state
    this.rafId = null;
    this.lastFrameTs = 0;
    this.elapsedTime = 0;
    this.walkPhase = 0;
    this.turnPhase = 0;
    this.standupStart = null;
    this.standupElapsed = 0;
    this.standupDuration = 0.75;
    this.standupDepthRatio = 0;

    // Eye blinking state (organic human idle)
    this.blinkCooldown = 2.6 + Math.random() * 2.2;
    this.blinkElapsed = 0;
    this.isBlinking = false;
    this.pendingDoubleBlink = false;

    // Live sensor override angles (optional micro-tracking)
    this.liveSensorPitch = null;
    this.liveSensorRoll = null;

    // 2-Phase Pseudo-3D Turntable View Transition (Side <-> Front) — tuned for snappy real-time response
    this.vt = {
      active: false,
      phase: 'idle',        // 'idle' | 'out' | 'in'
      fromView: 'side',
      toView: 'side',
      progress: 0,
      durationOut: 0.095,   // ~95ms brisk turn into 90° edge (~145ms from deep squat/90° bend)
      durationIn: 0.12,     // ~120ms smooth unfold into target view (~215–265ms total)
      scaleX: 1,
      opacity: 1,
      pendingPosture: null,
      pendingAction: null,
      pendingSpec: null
    };

    // Side-view articulated joint state + spring velocities
    this.sideCurrent = this._createDefaultSidePose();
    this.sideTarget = this._createDefaultSidePose();
    this.sideVel = this._createZeroSideVel();
    this.sideFacingScale = 1; // +1 facing right, oscillates smoothly on 180° turns

    // Front-view articulated joint state + spring velocities
    this.frontCurrent = this._createDefaultFrontPose();
    this.frontTarget = this._createDefaultFrontPose();
    this.frontVel = this._createZeroFrontVel();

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

  // ================= SKELETON CONSTANTS & SPRING PROFILES ================= //

  static get GEOM() {
    return {
      FLOOR_Y: 396,
      CENTER_X: 280,
      ANKLE_H: 20,
      L_SHIN: 76,
      L_THIGH: 78,
      L_LOWER_TORSO: 44,
      L_UPPER_TORSO: 50,
      L_UPPER_ARM: 46,
      L_FOREARM: 40
    };
  }

  // Per-joint damped spring constants [stiffness, damping]
  // High-responsiveness tuning for real-time IMU hardware while keeping natural biomechanical follow-through:
  // grounded legs -> weighty lumbar -> trailing chest -> horizon-steady head -> relaxed swinging arms
  static get SIDE_SPRINGS() {
    return {
      footX:        [340, 33.5],
      shinTiltDeg:  [320, 32.0],
      thighBackDeg: [305, 31.0],
      lowerTorso:   [275, 28.4],
      upperTorso:   [225, 24.0],
      headAngle:    [195, 21.5],
      fUpperArm:    [175, 18.4],
      fForearm:     [148, 16.0],
      bUpperArm:    [160, 17.4],
      bForearm:     [136, 15.2]
    };
  }

  static get FRONT_SPRINGS() {
    return {
      legLean:   [310, 31.5],
      lowerTilt: [270, 28.0],
      upperTilt: [215, 23.4],
      headTilt:  [185, 20.6],
      lUpperArm: [168, 18.0],
      lForearm:  [142, 15.6],
      rUpperArm: [158, 17.2],
      rForearm:  [135, 15.0]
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

  _createZeroSideVel() {
    return {
      footX: 0,
      shinTiltDeg: 0,
      thighBackDeg: 0,
      lowerTorso: 0,
      upperTorso: 0,
      headAngle: 0,
      fUpperArm: 0,
      fForearm: 0,
      bUpperArm: 0,
      bForearm: 0
    };
  }

  _createZeroFrontVel() {
    return {
      legLean: 0,
      lowerTilt: 0,
      upperTilt: 0,
      headTilt: 0,
      lUpperArm: 0,
      lForearm: 0,
      rUpperArm: 0,
      rForearm: 0
    };
  }

  _createDefaultSidePose() {
    return this._computeGroundedSidePose({
      footX: 280,
      shinTiltDeg: 3.5,
      thighBackDeg: 3.5,
      lowerTorso: 0,
      upperTorso: 0,
      headAngle: 0,
      fUpperArm: 4,
      fForearm: -14,
      bUpperArm: -6,
      bForearm: -12
    });
  }

  _createDefaultFrontPose() {
    return {
      legLean: 0,
      lowerTilt: 0,
      upperTilt: 0,
      headTilt: 0,
      lUpperArm: 6,
      lForearm: -8,
      rUpperArm: -6,
      rForearm: 8
    };
  }

  /**
   * Recomputes hipX, hipY, and hierarchical leg angles from grounded parameters
   * (footX, shinTiltDeg, thighBackDeg) so boot soles stay 100% locked flat on FLOOR_Y.
   * Also gives the rear leg a subtle natural stance depth so the figure never looks flat.
   */
  _applyGroundedLegKinematics(pose) {
    const G = PostureVisualizer.GEOM;
    const rad = Math.PI / 180;
    const shinR = pose.shinTiltDeg * rad;
    const thighR = pose.thighBackDeg * rad;

    const ankleY = G.FLOOR_Y - G.ANKLE_H;
    const kneeX = pose.footX + G.L_SHIN * Math.sin(shinR);
    const kneeY = ankleY - G.L_SHIN * Math.cos(shinR);
    pose.hipX = kneeX - G.L_THIGH * Math.sin(thighR);
    pose.hipY = kneeY - G.L_THIGH * Math.cos(thighR);

    // Front leg exact grounded chain
    pose.fThigh = -pose.thighBackDeg;
    pose.fShin = pose.shinTiltDeg + pose.thighBackDeg;
    pose.fFoot = -pose.shinTiltDeg;

    // Back leg subtle athletic stagger in upright/bending stances (blends out cleanly in deep squat)
    const squatBlend = Math.max(0, 1 - Math.max(0, pose.thighBackDeg - 18) / 45);
    const backStaggerShin = pose.shinTiltDeg + 2.2 * squatBlend;
    const backStaggerThigh = pose.thighBackDeg - 1.4 * squatBlend;
    pose.bThigh = -backStaggerThigh;
    pose.bShin = backStaggerShin + backStaggerThigh;
    pose.bFoot = -backStaggerShin; // boot sole remains completely horizontal
    return pose;
  }

  _computeGroundedSidePose({
    footX = 280,
    shinTiltDeg = 3.5,
    thighBackDeg = 3.5,
    lowerTorso = 0,
    upperTorso = 0,
    headAngle = 0,
    fUpperArm = 5,
    fForearm = -10,
    bUpperArm = -4,
    bForearm = -8
  }) {
    const pose = {
      footX,
      shinTiltDeg,
      thighBackDeg,
      hipX: 280,
      hipY: 222,
      lowerTorso,
      upperTorso,
      headAngle,
      fThigh: 0,
      fShin: 0,
      fFoot: 0,
      bThigh: 0,
      bShin: 0,
      bFoot: 0,
      fUpperArm,
      fForearm,
      bUpperArm,
      bForearm
    };
    return this._applyGroundedLegKinematics(pose);
  }

  /**
   * Unconditionally stable semi-implicit damped spring step (2 substeps).
   * Produces natural human acceleration, inertia, and soft settling.
   */
  _stepSpring(cur, vel, tgt, stiffness, damping, dt) {
    const h = dt * 0.5;
    let x = cur;
    let v = vel;
    const decay = Math.exp(-damping * h);

    v = (v + (tgt - x) * stiffness * h) * decay;
    x += v * h;
    v = (v + (tgt - x) * stiffness * h) * decay;
    x += v * h;

    return [x, v];
  }

  // ================= POSE DEFINITIONS FOR ALL SUPPORTED ACTIONS ================= //

  _getTargetPose(postureKey, actionCode) {
    const act = (actionCode || postureKey || 'STANDING').toUpperCase().replace(/[-\s]+/g, '_');

    // Front-view lateral tilt actions (matched to reference lean_left / lean_right biomechanics)
    if (postureKey === 'LEAN_LEFT' || act === 'LEAN_LEFT' || act === 'LEAN_BACK_LEFT') {
      return {
        view: 'front',
        mode: 'static',
        front: {
          legLean: -3.5,
          lowerTilt: -13.5,
          upperTilt: -5.5,
          headTilt: -4.0,
          lUpperArm: 23,
          lForearm: -3,
          rUpperArm: -9,
          rForearm: 13
        }
      };
    }

    if (postureKey === 'LEAN_RIGHT' || act === 'LEAN_RIGHT' || act === 'LEAN_BACK_RIGHT') {
      return {
        view: 'front',
        mode: 'static',
        front: {
          legLean: 3.5,
          lowerTilt: 13.5,
          upperTilt: 5.5,
          headTilt: 4.0,
          lUpperArm: 9,
          lForearm: -13,
          rUpperArm: -23,
          rForearm: 3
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
          lowerTorso: 4.5,
          upperTorso: 3.5,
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
          footX: 266,
          shinTiltDeg: 3.5,
          thighBackDeg: 19,
          lowerTorso: 48,
          upperTorso: 40,
          headAngle: -36,
          // Arms drape vertically under gravity (world angle ~ 2-3° -> local = -(48+40) + 3)
          fUpperArm: -84,
          fForearm: -8,
          bUpperArm: -90,
          bForearm: -6
        })
      };
    }

    if (postureKey === 'WAIST_BENT_45' || act === 'SA3' || act === 'DA2' || act === 'DA5') {
      return {
        view: 'side',
        mode: 'static',
        side: this._computeGroundedSidePose({
          footX: 274,
          shinTiltDeg: 5.5,
          thighBackDeg: 13.5,
          lowerTorso: 24,
          upperTorso: 21,
          headAngle: -19,
          // Arms hang naturally toward gravity
          fUpperArm: -41,
          fForearm: -9,
          bUpperArm: -47,
          bForearm: -7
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
          footX: 286,
          shinTiltDeg: 32,
          thighBackDeg: 78,
          lowerTorso: 13,
          upperTorso: 9,
          headAngle: -13,
          // Natural forward counterbalance arms clear of knees (or raised overhead for SA6)
          fUpperArm: armsRaised ? -132 : -58,
          fForearm: armsRaised ? -16 : -14,
          bUpperArm: armsRaised ? -124 : -66,
          bForearm: armsRaised ? -12 : -12
        })
      };
    }

    if (postureKey === 'LEAN_BACK' || act === 'LEAN_BACK') {
      return {
        view: 'side',
        mode: 'static',
        side: this._computeGroundedSidePose({
          footX: 286,
          shinTiltDeg: 9.5,
          thighBackDeg: -6.5,
          lowerTorso: -19,
          upperTorso: -17,
          headAngle: 19,
          // Arms sweep naturally forward for balance (matching reference lean_back.jpg)
          fUpperArm: -42,
          fForearm: -16,
          bUpperArm: -34,
          bForearm: -14
        })
      };
    }

    // Default: STANDING (SA1, SA2, DA1, DA4)
    const armsRaised = (act === 'SA2');
    const isTurn = (act === 'DA1');
    const isStandUp = (act === 'DA4');
    return {
      view: 'side',
      mode: isTurn ? 'turn' : (isStandUp ? 'standup' : 'static'),
      side: this._computeGroundedSidePose({
        footX: 280,
        shinTiltDeg: 3.5,
        thighBackDeg: 3.5,
        lowerTorso: 0,
        upperTorso: 0,
        headAngle: 0,
        fUpperArm: armsRaised ? -132 : 4,
        fForearm: armsRaised ? -14 : -14,
        bUpperArm: armsRaised ? -124 : -6,
        bForearm: armsRaised ? -12 : -12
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

        <svg id="posture-worker-svg" viewBox="28 24 504 394" class="w-full h-full max-h-full max-w-full" preserveAspectRatio="xMidYMid meet" role="img" aria-label="Animated NuCare Worker Posture Visualization">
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

            <!-- Safety Hard Hat Warm Glossy Gradient -->
            <linearGradient id="pv-helmet-grad" x1="0.18" y1="0" x2="0.82" y2="1">
              <stop offset="0%" stop-color="#fef08a"/>
              <stop offset="45%" stop-color="#f7ca24"/>
              <stop offset="84%" stop-color="#e5aa0c"/>
              <stop offset="100%" stop-color="#cc9106"/>
            </linearGradient>

            <!-- Uniform Soft Natural Woven Light-Gray Fabric (Side Primary) -->
            <linearGradient id="pv-suit-grad" x1="0" y1="0" x2="1" y2="0.35">
              <stop offset="0%" stop-color="#cfd6e0"/>
              <stop offset="38%" stop-color="#dfe5ee"/>
              <stop offset="100%" stop-color="#edf1f7"/>
            </linearGradient>

            <!-- Uniform Front-View Soft Cloth Gradient -->
            <linearGradient id="pv-suit-front-grad" x1="0" y1="0" x2="0.9" y2="0.9">
              <stop offset="0%" stop-color="#edf1f7"/>
              <stop offset="55%" stop-color="#dde3ec"/>
              <stop offset="100%" stop-color="#cbd3df"/>
            </linearGradient>

            <!-- Back Limb Softer Depth Shade -->
            <linearGradient id="pv-back-limb" x1="0" y1="0" x2="1" y2="0.6">
              <stop offset="0%" stop-color="#bac3d1"/>
              <stop offset="100%" stop-color="#cdd5e1"/>
            </linearGradient>

            <!-- Royal Workwear Blue Accent Gradient -->
            <linearGradient id="pv-blue-trim" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stop-color="#4582cf"/>
              <stop offset="55%" stop-color="#3168b0"/>
              <stop offset="100%" stop-color="#24518c"/>
            </linearGradient>

            <!-- Back-Limb Muted Royal Blue -->
            <linearGradient id="pv-blue-back" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stop-color="#3365a8"/>
              <stop offset="100%" stop-color="#22497d"/>
            </linearGradient>

            <!-- Warm Lifelike Natural Skin Gradient -->
            <linearGradient id="pv-skin-grad" x1="0.2" y1="0" x2="0.9" y2="1">
              <stop offset="0%" stop-color="#f2c6a8"/>
              <stop offset="55%" stop-color="#e4ac88"/>
              <stop offset="100%" stop-color="#cd8e6a"/>
            </linearGradient>

            <!-- Soft Leather Safety Glove Gradient -->
            <linearGradient id="pv-glove-grad" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stop-color="#eac176"/>
              <stop offset="55%" stop-color="#d8a653"/>
              <stop offset="100%" stop-color="#ba8838"/>
            </linearGradient>

            <!-- Back Leather Glove -->
            <linearGradient id="pv-glove-back" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stop-color="#cfa053"/>
              <stop offset="100%" stop-color="#a5762e"/>
            </linearGradient>

            <!-- Safety Knee Pad Soft Slate Gradient -->
            <linearGradient id="pv-kneepad-grad" x1="0" y1="0" x2="1" y2="0.8">
              <stop offset="0%" stop-color="#58616e"/>
              <stop offset="55%" stop-color="#6c7584"/>
              <stop offset="100%" stop-color="#4f5866"/>
            </linearGradient>

            <!-- Charcoal Safety Boot Upper Gradient -->
            <linearGradient id="pv-boot-grad" x1="0" y1="0" x2="0.6" y2="1">
              <stop offset="0%" stop-color="#505660"/>
              <stop offset="50%" stop-color="#3b4048"/>
              <stop offset="100%" stop-color="#2b2f36"/>
            </linearGradient>

            <!-- High-Vis Lime Reflective Strip Gradient -->
            <linearGradient id="pv-lime-grad" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stop-color="#dffaa9"/>
              <stop offset="45%" stop-color="#b6f244"/>
              <stop offset="100%" stop-color="#91d124"/>
            </linearGradient>

            <!-- Ground Contact Shadow Radial Gradient -->
            <radialGradient id="pv-shadow-grad" cx="50%" cy="50%" r="50%">
              <stop offset="0%" stop-color="#0f172a" stop-opacity="0.20"/>
              <stop offset="65%" stop-color="#0f172a" stop-opacity="0.08"/>
              <stop offset="100%" stop-color="#0f172a" stop-opacity="0"/>
            </radialGradient>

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
          <rect class="pv-detail-el" x="0" y="0" width="560" height="396" fill="url(#pv-grid)" opacity="0.55"/>

          <!-- Ground Floor Line & Ticks (Detail Mode) -->
          <line class="pv-detail-el" x1="36" y1="396" x2="524" y2="396" stroke="url(#pv-floor-grad)" stroke-width="2.2" stroke-linecap="round"/>
          <g id="pv-floor-ticks" class="pv-detail-el" opacity="0.45" stroke="#94a3b8" stroke-width="1.5" stroke-linecap="round">
            <line x1="120" y1="402" x2="136" y2="402"/>
            <line x1="185" y1="402" x2="201" y2="402"/>
            <line x1="250" y1="402" x2="266" y2="402"/>
            <line x1="315" y1="402" x2="331" y2="402"/>
            <line x1="380" y1="402" x2="396" y2="402"/>
            <line x1="445" y1="402" x2="461" y2="402"/>
          </g>

          <!-- Soft Ground Contact Shadow -->
          <ellipse id="pv-shadow" cx="280" cy="398" rx="58" ry="8.5" fill="url(#pv-shadow-grad)"/>

          <!-- Biomechanical Protractor / Angle Overlay (Detail Mode) -->
          <g id="pv-protractor" class="pv-detail-el">
            <line id="pv-ref-line" x1="280" y1="222" x2="280" y2="100" stroke="#94a3b8" stroke-width="1.5" stroke-dasharray="5 5"/>
            <line id="pv-spine-line" x1="280" y1="222" x2="280" y2="112" stroke="#10b981" stroke-width="2" stroke-dasharray="4 3" opacity="0.78"/>
            <path id="pv-angle-sector" d="" fill="rgba(16,185,129,0.14)"/>
            <path id="pv-angle-arc" d="" fill="none" stroke="#10b981" stroke-width="2.5" stroke-linecap="round"/>
            <g id="pv-arc-badge" transform="translate(324, 152)">
              <rect x="-24" y="-12" width="48" height="22" rx="11" fill="#ffffff" stroke="#10b981" stroke-width="1.8"/>
              <text id="pv-arc-text" x="0" y="3" text-anchor="middle" font-family="JetBrains Mono, monospace" font-size="11.5" font-weight="700" fill="#059669">0°</text>
            </g>
            <g id="pv-motion-indicator" opacity="0">
              <path id="pv-motion-wave-1" d="M 186 196 Q 170 214 186 232" fill="none" stroke="#6366f1" stroke-width="2.2" stroke-linecap="round"/>
              <path id="pv-motion-wave-2" d="M 171 188 Q 152 214 171 240" fill="none" stroke="#6366f1" stroke-width="1.8" stroke-linecap="round" opacity="0.6"/>
            </g>
            <g id="pv-turn-indicator" opacity="0" transform="translate(280, 50)">
              <path d="M -32 8 A 34 11 0 1 1 32 8" fill="none" stroke="#0891b2" stroke-width="2.2" stroke-linecap="round" stroke-dasharray="5 3"/>
              <polygon points="34,11 26,3 24,13" fill="#0891b2"/>
              <text x="0" y="-6" text-anchor="middle" font-family="JetBrains Mono, monospace" font-size="10.5" font-weight="700" fill="#0891b2">180° TURN</text>
            </g>
          </g>

          <!-- ==================== SIDE-VIEW NUCARE WORKER RIG (2-SEGMENT FLEXIBLE SPINE) ==================== -->
          <g id="pv-rig-side" class="pv-rig pv-rig-visible" stroke-linecap="round" stroke-linejoin="round">
            <g id="pv-side-flip" transform="translate(280, 0) scale(1, 1) translate(-280, 0)">
              <g id="pv-side-hip" transform="translate(280, 222)">

                <!-- 1. BACK ARM (skinned continuous cloth sleeve synced to 2-segment spine behind torso) -->
                <g id="pv-s-backarm-lower" transform="rotate(0)">
                  <g id="pv-s-backarm-upper" transform="translate(0, -44) rotate(0)">
                    <g id="pv-s-b-arm-skinned">
                      <path id="pv-s-b-sleeve-fill" d="" fill="url(#pv-back-limb)"/>
                      <path id="pv-s-b-sleeve-blue" d="" fill="none" stroke="#2c5d9e" stroke-width="3.6" stroke-linecap="round" stroke-linejoin="round" opacity="0.82"/>
                      <path id="pv-s-b-sleeve-stroke" d="" fill="none" stroke="#313b4a" stroke-width="1.3"/>
                      <g id="pv-s-b-hand" transform="translate(3, 46) rotate(0)">
                        <path d="M -5.2 -0.5 L 5.2 -0.5 L 4.8 5.2 L -4.8 5.2 Z" fill="url(#pv-blue-back)" stroke="#313b4a" stroke-width="1.25"/>
                        <path d="M -5 5.2 L 5 5.2 C 6 8.4 6.6 11.4 6 13.8 C 7.3 15 7.5 17.4 6.2 18.4 C 5.4 18.9 4.4 18.4 3.9 17.6 C 4 20.4 3 23 1 24 C -1 25 -3.5 24.2 -4.7 22 C -6 19.4 -6.4 14.8 -5.8 10 Z" fill="url(#pv-glove-back)" stroke="#313b4a" stroke-width="1.25"/>
                        <path d="M -4.4 9.3 Q 0 10.6 4.6 9.3" fill="none" stroke="#755320" stroke-width="0.8" opacity="0.6"/>
                      </g>
                    </g>
                  </g>
                </g>

                <!-- 2. BACK LEG (2.5D depth behind front leg) -->
                <g id="pv-s-b-thigh" transform="translate(5, -2) rotate(-2)">
                  <path d="M -16 -3 C -17 -14 14 -14 14.5 -2 C 15.5 22 14 52 11.5 78 C 11 86 -10.5 86 -10.5 78 C -13 54 -17.5 26 -16 -3 Z" fill="url(#pv-back-limb)"/>
                  <path d="M -16 -3 C -17.5 26 -13 54 -10.5 78 M 14.5 -2 C 15.5 22 14 52 11.5 78" fill="none" stroke="#313b4a" stroke-width="1.4"/>
                  <g id="pv-s-b-shin" transform="translate(0, 78) rotate(4)">
                    <path d="M -10.5 0 C -10.5 -9 11.5 -9 11.5 0 C 12 24 11 50 9.4 76 L -9.2 76 C -11.8 54 -13.5 28 -10.5 0 Z" fill="url(#pv-back-limb)"/>
                    <path d="M -1.5 -5 C 4 -5 9 -3 11.5 0 L 11 22 C 6.5 25 1 25 -2.5 22 C -3 13 -2.5 4 -1.5 -5 Z" fill="#525b68" stroke="#313b4a" stroke-width="1.15" opacity="0.92"/>
                    <path d="M -10.5 0 C -13.5 28 -11.8 54 -9.2 76 M 11.5 0 C 12 24 11 50 9.4 76" fill="none" stroke="#313b4a" stroke-width="1.4"/>
                    <path d="M -11.4 35 L 10.6 35 L 10.3 40.5 L -11.1 40.5 Z" fill="#9cd62e" stroke="#313b4a" stroke-width="0.95"/>
                    <path d="M -11 44 L 10.2 44 L 10 49.5 L -10.7 49.5 Z" fill="#9cd62e" stroke="#313b4a" stroke-width="0.95"/>
                    <path d="M -10 74 C -5 77 4 77 10 74" fill="none" stroke="#313b4a" stroke-width="1.4"/>
                    <g id="pv-s-b-foot" transform="translate(0, 76) rotate(-2)">
                      <path d="M -9.2 -2 L 9 -2 L 15 5.5 L 27.5 8.8 C 31 9.8 32 13.8 29.5 16.5 L -10.5 16.5 C -12.5 16 -12.5 11.5 -11.5 6.5 Z" fill="#363b43" stroke="#22272f" stroke-width="1.4"/>
                      <path d="M 8 1.5 L 12 3.2 M 10.5 4.2 L 14.5 5.8 M 13 6.5 L 17 7.8" fill="none" stroke="#1e2228" stroke-width="1.2"/>
                      <path d="M -11.2 15.8 L 30.2 15.8" fill="none" stroke="#b8592e" stroke-width="1.9"/>
                      <path d="M -11.5 16.5 L 30.5 16.5 C 30.5 18.8 28.5 20 25 20 L 5 20 L 2 18.8 L -3 18.8 L -4.5 20 L -10.5 20 C -11.5 20 -12 18.5 -11.5 16.5 Z" fill="#23262d" stroke="#181b20" stroke-width="1.25"/>
                    </g>
                  </g>
                </g>

                <!-- Pelvis / Seat Bridge (organic curved glute bridge eliminating hip seam gaps) -->
                <ellipse cx="-2" cy="-2" rx="19.5" ry="16.5" fill="url(#pv-suit-grad)"/>
                <path d="M -21 -4 C -22 6 -18 14 -11 16" fill="none" stroke="#2f3846" stroke-width="1.45"/>

                <!-- 3. FRONT LEG (natural quadriceps & calf contours, NuCare work trousers) -->
                <g id="pv-s-f-thigh" transform="translate(0, 0) rotate(-2)">
                  <path d="M -20 -4 C -20 -16 17 -16 17.5 -2 C 19 20 16.5 50 12.8 78 C 12 87 -11.2 87 -11.2 78 C -15 55 -23 24 -20 -4 Z" fill="url(#pv-suit-grad)"/>
                  <path d="M -20 -4 C -23 24 -15 55 -11.2 78 L -4.8 78 C -7.5 53 -14 24 -12 -4 Z" fill="#bec7d5" opacity="0.5"/>
                  <path d="M 13.5 -1 C 10.8 7 5.2 12 -1.2 14" fill="none" stroke="#536175" stroke-width="1.05" opacity="0.75"/>
                  <path d="M -7 15 Q -2.2 23 -3.5 31" fill="none" stroke="#8592a6" stroke-width="0.95" opacity="0.6"/>
                  <path d="M -20 -4 C -23 24 -15 55 -11.2 78 M 17.5 -2 C 19 20 16.5 50 12.8 78" fill="none" stroke="#2f3846" stroke-width="1.48"/>
                  <!-- Side Cargo Pocket with Royal Blue Flap -->
                  <g transform="translate(-12, 22)">
                    <path d="M 0 3 L 18 3 C 19.5 3 20.5 4.5 20.5 6 L 19.5 26 C 19.5 28 18 29 16 29 L 2 29 C 0.5 29 -0.5 28 -0.5 26.5 Z" fill="#dfe5ee" stroke="#2f3846" stroke-width="1.25"/>
                    <path d="M 16.8 7 L 20 7 L 19.2 26.5 C 19.2 28 18 28.8 16.5 28.8 Z" fill="url(#pv-blue-trim)"/>
                    <path d="M -0.8 0.5 C -0.8 -1 0.5 -1.5 2 -1.5 L 18.5 -1.5 C 20 -1.5 21 -0.5 21 1 L 21 8.5 C 21 9.5 20 10 18.5 10 L 1 10 C -0.2 10 -0.8 9.2 -0.8 8 Z" fill="url(#pv-blue-trim)" stroke="#2f3846" stroke-width="1.25"/>
                    <path d="M 2 2 L 18 2" fill="none" stroke="#76aae8" stroke-width="0.85" opacity="0.6"/>
                  </g>

                  <!-- Front Shin + Knee Pad + Safety Boot -->
                  <g id="pv-s-f-shin" transform="translate(0, 78) rotate(4)">
                    <!-- Sculpted Calf Curve & Tapered Ankle -->
                    <path d="M -11 0 C -11 -10 12 -10 12 0 C 12.4 23 11.4 50 9.8 76 L -9.8 76 C -13.2 54 -15.2 28 -11 0 Z" fill="url(#pv-suit-grad)"/>
                    <path d="M -11 0 C -15.2 28 -13.2 54 -9.8 76 L -4.2 76 C -6.8 53 -8.2 27 -5.5 0 Z" fill="#bec7d5" opacity="0.5"/>
                    <!-- Ergonomic Dark Slate Knee Pad -->
                    <path d="M -3 -7 C 3.5 -7 9.5 -4.5 12.2 0 L 11.8 24 C 7 27.5 0.5 27.5 -3.5 24 C -4.2 14 -3.8 3 -3 -7 Z" fill="url(#pv-kneepad-grad)" stroke="#2f3846" stroke-width="1.25"/>
                    <path d="M 4.5 -5.5 C 5.8 5 5.5 15 4.2 25.5" fill="none" stroke="#424a56" stroke-width="1" opacity="0.65"/>
                    <path d="M 7.5 -2 C 8.5 6 8.3 14 7.5 22" fill="none" stroke="#949eae" stroke-width="0.85" opacity="0.5"/>
                    <path d="M -11 0 C -15.2 28 -13.2 54 -9.8 76 M 12 0 C 12.4 23 11.4 50 9.8 76" fill="none" stroke="#2f3846" stroke-width="1.48"/>
                    <!-- Dual High-Vis Lime Reflective Bands -->
                    <path d="M -12.6 35 L 11.4 35 L 11.2 40.8 L -12.2 40.8 Z" fill="url(#pv-lime-grad)" stroke="#2f3846" stroke-width="1"/>
                    <path d="M -12 44.2 L 11 44.2 L 10.7 50 L -11.6 50 Z" fill="url(#pv-lime-grad)" stroke="#2f3846" stroke-width="1"/>
                    <!-- Soft Trouser Hem Creases -->
                    <path d="M -8 66 Q -2 69 4 66 M -6 71 Q 1 73.5 7 70.5" fill="none" stroke="#6d7c91" stroke-width="0.95" opacity="0.65"/>
                    <path d="M -10.5 75 C -5 78 5 78 10.4 75" fill="none" stroke="#2f3846" stroke-width="1.48"/>

                    <!-- Front Charcoal Safety Work Boot (flat sole at y = +20) -->
                    <g id="pv-s-f-foot" transform="translate(0, 76) rotate(-2)">
                      <path d="M -9.8 -2 L 9.4 -2 L 15.5 5.5 L 28.5 8.8 C 32.5 9.8 33.5 14 30.8 16.5 L -11 16.5 C -13.2 16 -13.2 11 -12 6 Z" fill="url(#pv-boot-grad)" stroke="#20252d" stroke-width="1.48"/>
                      <path d="M -11.8 7.5 C -6 7.5 -2 10.5 -1 15.5" fill="none" stroke="#626974" stroke-width="1" opacity="0.7"/>
                      <path d="M 15.5 6 C 18.5 9 19.5 12 19 15.5" fill="none" stroke="#626974" stroke-width="1" opacity="0.65"/>
                      <path d="M 21 9.5 Q 27 10.5 29.5 12.8" fill="none" stroke="#757c89" stroke-width="1.15" opacity="0.55"/>
                      <path d="M 8 0.8 L 12.2 2.8 M 10.2 3.4 L 14.5 5.4 M 12.8 6 L 17.2 7.6" fill="none" stroke="#1e2228" stroke-width="1.4"/>
                      <circle cx="8" cy="0.8" r="0.85" fill="#9ca8b8"/>
                      <circle cx="10.2" cy="3.4" r="0.85" fill="#9ca8b8"/>
                      <circle cx="12.8" cy="6" r="0.85" fill="#9ca8b8"/>
                      <path d="M -12 15.8 L 31.6 15.8" fill="none" stroke="#d46838" stroke-width="2.1"/>
                      <path d="M -12.2 16.5 L 31.8 16.5 C 31.8 18.8 29.8 20 26 20 L 6 20 L 3 18.7 L -2.5 18.7 L -4.5 20 L -11 20 C -12.2 20 -12.8 18.5 -12.2 16.5 Z" fill="#23262d" stroke="#181b20" stroke-width="1.35"/>
                      <path d="M 10 19.5 L 12 19.5 M 16 19.5 L 18 19.5 M 22 19.5 L 24 19.5" fill="none" stroke="#454b54" stroke-width="1.15"/>
                    </g>
                  </g>
                </g>

                <!-- 4. FLEXIBLE 2-SEGMENT TORSO (LOWER LUMBAR + UPPER THORACIC + HEAD + FRONT ARM) -->
                <g id="pv-s-lower-torso" transform="rotate(0)">
                  <!-- Lower Jacket / Abdomen & Lumbar Core (generous circular mid-spine bridge for seamless 90° bend) -->
                  <path d="M -20 1 C -22.5 -15 -24 -34 -22.5 -49 C -20 -64 20 -64 22.5 -49 C 24.5 -34 23.5 -15 20 1 Q 0 5 -20 1 Z" fill="url(#pv-suit-grad)"/>
                  <path d="M -20 1 C -22.5 -15 -24 -34 -22.5 -49 L -13 -49 C -14.5 -32 -14 -14 -12 1 Z" fill="#bec7d5" opacity="0.45"/>
                  <!-- Lower Front Zipper Placket -->
                  <path d="M 16.5 -49 L 22.2 -49 C 23.5 -34 22.8 -18 20.5 -6 L 16.5 -6 C 17.5 -20 17.8 -34 16.5 -49 Z" fill="url(#pv-blue-trim)"/>
                  <path d="M 16.5 -6 C 17.5 -20 17.8 -34 16.5 -49" fill="none" stroke="#2f3846" stroke-width="1.1"/>
                  <!-- Outer Lower Torso Contour Only (blends smoothly along mid-spine circle) -->
                  <path d="M -20 1 C -22.5 -15 -24 -34 -22.5 -49 M 20 1 C 23.5 -15 24.5 -34 22.5 -49" fill="none" stroke="#2f3846" stroke-width="1.48"/>
                  <!-- Soft Waist Fabric Crease -->
                  <path d="M -15 -23 Q -4 -19 5 -23" fill="none" stroke="#8592a6" stroke-width="0.95" opacity="0.6"/>
                  <!-- Royal Blue Waistband -->
                  <path d="M -21 -8.5 Q 0 -6.5 21.5 -8.5 C 21.8 -4.2 21.4 -1.2 20.5 1 Q 0 3.5 -20 1 C -21 -1.2 -21.5 -4.2 -21 -8.5 Z" fill="url(#pv-blue-trim)" stroke="#2f3846" stroke-width="1.4"/>
                  <path d="M -18 -5 Q 0 -3.5 18 -5" fill="none" stroke="#76aae8" stroke-width="0.8" opacity="0.5"/>
                  <!-- Angled Lower Slash Pocket Trim -->
                  <path d="M 12.5 -34 L 16 -33 L 11.5 -18.5 L 8 -19.5 Z" fill="url(#pv-blue-trim)" stroke="#2f3846" stroke-width="1.1"/>

                  <!-- Lumbar Ergonomic Spine Stress Glow (Detail Mode) -->
                  <g class="pv-detail-el">
                    <circle id="pv-s-lumbar-glow" cx="0" cy="-6" r="10" fill="#10b981" opacity="0.28" filter="url(#pv-glow)"/>
                    <circle id="pv-s-lumbar-dot" cx="0" cy="-6" r="4" fill="#10b981" stroke="#ffffff" stroke-width="1.5"/>
                  </g>

                  <!-- UPPER THORACIC TORSO (pivoted at mid-spine (0, -44) with rotationally-invariant back arc!) -->
                  <g id="pv-s-upper-torso" transform="translate(0, -44) rotate(0)">
                    <!-- Sculpted Chest & Rounded Upper Back (circular lower-back arc of radius ~22.5 stays seamless even at +45° flex) -->
                    <path d="M -16 15.5 A 22.5 22.5 0 0 1 -22.5 0 C -24 -12 -23.8 -24 -21 -34 C -18.5 -44 -8.5 -49 2 -49 C 13 -49 19.5 -42 22.5 -29 C 25.5 -16 25 -2 21.5 11 C 12 18 -6 18.5 -16 15.5 Z" fill="url(#pv-suit-grad)"/>
                    <!-- Subtle Upper Back Cel-Shading -->
                    <path d="M -16 15.5 A 22.5 22.5 0 0 1 -22.5 0 C -24 -12 -23.8 -24 -21 -34 C -18.5 -43 -13 -47 -7 -48 C -13 -28 -14.5 -4 -12.5 15 Z" fill="#bec7d5" opacity="0.48"/>
                    <!-- Upper Front Zipper Placket -->
                    <path d="M 13.5 -43 C 19.5 -32 23.2 -14 22.2 10 L 17.4 12 C 18.2 -8 18 -27 12 -42 Z" fill="url(#pv-blue-trim)"/>
                    <path d="M 17.4 10 C 18.2 -8 18 -27 12 -42" fill="none" stroke="#2f3846" stroke-width="1.1"/>
                    <!-- Outer Upper Torso Strokes (circular lower-back arc guarantees zero seam gap during deep forward bend) -->
                    <path d="M -16 15.5 A 22.5 22.5 0 0 1 -22.5 0 C -24 -12 -23.8 -24 -21 -34 C -18.5 -44 -8.5 -49 2 -49 C 13 -49 19.5 -42 22.5 -29 C 25.5 -16 25 -2 21.5 9" fill="none" stroke="#2f3846" stroke-width="1.48"/>
                    <!-- Soft Mid-Chest Fabric Fold -->
                    <path d="M -13 -8 Q -2 -4 7 -6" fill="none" stroke="#8592a6" stroke-width="0.95" opacity="0.6"/>

                    <!-- Royal Blue Stand-Up Collar -->
                    <path d="M -12.5 -44 L 13 -42 L 11 -54 C 5 -56 -4 -56 -11 -54 Z" fill="url(#pv-blue-trim)" stroke="#2f3846" stroke-width="1.4"/>
                    <path d="M -9.5 -50.8 Q 1 -52.8 9.5 -50.8" fill="none" stroke="#76aae8" stroke-width="0.85" opacity="0.55"/>

                    <!-- Chest Flap Pocket + Blue Trim Bar -->
                    <g transform="translate(4, -23)">
                      <path d="M -1 0 L 14.5 0" fill="none" stroke="url(#pv-blue-trim)" stroke-width="2.5"/>
                      <path d="M 0 1 L 13.5 1 L 12.6 15.5 C 12.4 17 11.2 18 9.2 18 L 3.2 18 C 1.2 18 0.2 17 0 15.5 Z" fill="#e6ebf2" stroke="#2f3846" stroke-width="1.15"/>
                      <path d="M 0 1 L 13.5 1 L 13 5.5 L 6.8 8.2 L 0.4 5.5 Z" fill="#d8e0ea" stroke="#2f3846" stroke-width="1.1"/>
                      <circle cx="6.8" cy="5.2" r="1.05" fill="#536175"/>
                    </g>

                    <!-- Clipped Chest Radio / Radiation Dosimeter Unit -->
                    <g transform="translate(21.5, -23)">
                      <path d="M 1.2 -15 L 3.4 -15 L 4.2 1 L 0.5 1 Z" fill="#2c313a" stroke="#1e2228" stroke-width="0.95"/>
                      <rect x="-1.5" y="0" width="9.5" height="20" rx="2.5" fill="#3a404a" stroke="#1e2228" stroke-width="1.25"/>
                      <rect x="0.5" y="3" width="5.5" height="5.5" rx="1" fill="#1e252e" stroke="#596370" stroke-width="0.6"/>
                      <line x1="0.8" y1="12" x2="5.8" y2="12" stroke="#6f7c8e" stroke-width="0.85"/>
                      <line x1="0.8" y1="14.5" x2="5.8" y2="14.5" stroke="#6f7c8e" stroke-width="0.85"/>
                      <line x1="0.8" y1="17" x2="5.8" y2="17" stroke="#6f7c8e" stroke-width="0.85"/>
                      <circle id="pv-s-imu-led" cx="4.8" cy="4.8" r="1.45" fill="#10b981"/>
                    </g>

                    <!-- SIDE-VIEW HEAD + NATURAL HUMAN PROFILE + EYE BLINK + YELLOW SAFETY HARD HAT -->
                    <g id="pv-s-head" transform="translate(2, -50) rotate(0)">
                      <!-- Natural Neck with Soft Jaw Shadow -->
                      <path d="M -7.5 3 C -8.2 -4 -8.2 -10 -8 -14 L 7.2 -12 C 7.5 -7 7.8 -2 8.2 3 Z" fill="url(#pv-skin-grad)" stroke="#2f3846" stroke-width="1.4"/>
                      <path d="M -5.2 -12 C -2 -8 3 -7 7.2 -8.5 L 7.2 -12 Z" fill="#bf7f5b" opacity="0.55"/>

                      <!-- Soft Human Face Profile -->
                      <path d="M -11 -27 C -10 -37 7.5 -38.5 12 -30.5 L 12.3 -26.8 L 16.1 -21.3 C 16.7 -20.3 16 -19 14.1 -18.8 L 13.8 -17.5 C 14.8 -16.8 14.6 -15.6 13.5 -15.2 C 14.2 -14.4 13.8 -13.4 13 -13.1 L 13.3 -10.6 C 13 -7.6 10 -6.6 6.5 -7.3 L -2.5 -9.6 C -9.5 -11.5 -12.5 -18.5 -11 -27 Z" fill="url(#pv-skin-grad)" stroke="#2f3846" stroke-width="1.42"/>
                      <!-- Warm Cheek & Jaw Shading -->
                      <ellipse cx="7.5" cy="-18.5" rx="3" ry="1.8" fill="#df9074" opacity="0.24"/>
                      <path d="M -3 -10 C 3 -9 8 -9.5 11.8 -10.5 C 9.8 -7.6 5.8 -7.3 2 -8.1 Z" fill="#c4835e" opacity="0.4"/>
                      <path d="M 11.6 -25.4 C 12.6 -23 13.5 -21.2 12.4 -19.8" fill="none" stroke="#bd7d59" stroke-width="0.85" opacity="0.65"/>

                      <!-- Eyebrow -->
                      <path d="M 7.4 -27.2 Q 10.6 -28.4 13.2 -26.8" fill="none" stroke="#3f3129" stroke-width="1.5"/>
                      <!-- Profile Eye (Open + Closed Lid for Organic Blinking) -->
                      <g id="pv-s-eye-open">
                        <path d="M 8.6 -24.2 Q 10.7 -25.4 12.5 -24 Q 10.7 -23 8.6 -24.2 Z" fill="#ffffff" stroke="#2f3846" stroke-width="0.85"/>
                        <circle cx="11.2" cy="-24.1" r="1.2" fill="#232830"/>
                        <circle cx="10.8" cy="-24.5" r="0.35" fill="#ffffff"/>
                      </g>
                      <path id="pv-s-eye-closed" d="M 8.6 -24 Q 10.6 -23.1 12.6 -24.1" fill="none" stroke="#3f3129" stroke-width="1.35" style="display:none"/>
                      <!-- Calm Natural Smile -->
                      <path d="M 10.8 -15.4 Q 12.3 -14.8 13.6 -15.5" fill="none" stroke="#965d41" stroke-width="1"/>

                      <!-- Layered Dark Brown Hair & Sideburn -->
                      <path d="M -12.5 -26 C -13.5 -19 -11.5 -12.5 -7.5 -9.5 L -3.5 -11 C -5 -14 -5.5 -18 -4 -21.5 L -1 -22.5 L 0 -27 C 2.5 -29.5 7 -30 11 -29.5 C 11 -35 -6 -37 -12.5 -26 Z" fill="#4b3c34" stroke="#2f3846" stroke-width="1.25"/>
                      <path d="M -11.5 -22 C -10 -17 -8 -14 -5.5 -12" fill="none" stroke="#332822" stroke-width="1" opacity="0.55"/>

                      <!-- Sculpted Ear -->
                      <path d="M -4.2 -23.5 C -6.5 -23 -6.8 -16.5 -3.6 -15.2 C -1.5 -14.5 -0.2 -16.5 -0.6 -19.5 C -0.8 -22 -2.2 -23.8 -4.2 -23.5 Z" fill="#e4ac88" stroke="#2f3846" stroke-width="1.2"/>
                      <path d="M -4.2 -21.5 C -5 -19.5 -4.2 -17.5 -2.6 -17.5" fill="none" stroke="#b07352" stroke-width="0.95"/>

                      <!-- Helmet Suspension Harness Strap -->
                      <path d="M -13.8 -26 L -9.2 -26.5 C -9.8 -21 -11.2 -17.5 -13.2 -16 L -15 -18.5 C -13.5 -20.5 -13.2 -23 -13.8 -26 Z" fill="#9aa3b0" stroke="#2f3846" stroke-width="1.15"/>

                      <!-- Yellow Safety Hard Hat -->
                      <g>
                        <path d="M -17.5 -29.5 C -17.5 -46 -7 -54.5 5 -54 C 14.5 -53.5 19.5 -44 19.5 -32.2 L 26.8 -29.5 C 28 -28.8 27.5 -26.6 24.5 -26.6 L -16.8 -26.2 C -19.5 -26.2 -20 -28.5 -17.5 -29.5 Z" fill="url(#pv-helmet-grad)" stroke="#2f3846" stroke-width="1.48"/>
                        <path d="M -17 -29.5 C -17 -44 -8 -52 2 -53.2 C -6 -48 -10 -39 -10 -29.5 Z" fill="#cc9106" opacity="0.34"/>
                        <path d="M -8 -51.5 C 0 -54.5 9 -52 14.5 -41.5 L 11.5 -39.5 C 7 -48.5 -0.5 -50.5 -7.5 -48.5 Z" fill="#fef08a" opacity="0.72" stroke="#cc9106" stroke-width="0.85"/>
                        <path d="M -17.5 -29.2 L 20 -29.8" fill="none" stroke="#ba8006" stroke-width="1.25"/>
                        <path d="M -11 -29.5 L -11 -33.5 L -6 -33.5 L -6 -29.5 M 4 -29.6 L 4 -33.6 L 10 -33.6 L 10 -29.6" fill="none" stroke="#a87204" stroke-width="1.1" opacity="0.8"/>
                        <path d="M -4 -47 C 2 -49 8 -47 12 -41" fill="none" stroke="#fefce8" stroke-width="1.75" opacity="0.85"/>
                      </g>
                    </g>

                    <!-- FRONT ARM (skinned continuous cloth sleeve from collar -> shoulder -> elbow -> wrist!) -->
                    <g id="pv-s-f-arm-skinned">
                      <path id="pv-s-f-sleeve-fill" d="" fill="url(#pv-suit-grad)"/>
                      <path id="pv-s-f-sleeve-shade" d="" fill="#bec7d5" opacity="0.42"/>
                      <path id="pv-s-f-sleeve-blue" d="" fill="none" stroke="#3168b0" stroke-width="4.4" stroke-linecap="round" stroke-linejoin="round"/>
                      <path id="pv-s-f-sleeve-stroke" d="" fill="none" stroke="#2f3846" stroke-width="1.42"/>
                      <path id="pv-s-f-sleeve-crease" d="" fill="none" stroke="#7c8a9e" stroke-width="0.92" opacity="0.56"/>
                      <g id="pv-s-f-hand" transform="translate(-2.5, 46) rotate(0)">
                        <path d="M -5.8 -0.5 L 5.8 -0.5 L 5.4 5.4 L -5.4 5.4 Z" fill="url(#pv-blue-trim)" stroke="#2f3846" stroke-width="1.3"/>
                        <path d="M -5.6 5.4 L 5.6 5.4 C 6.7 8.8 7.4 11.8 6.7 14.4 C 8.4 15.8 8.6 18.4 7.1 19.6 C 6.1 20.3 4.8 19.7 4.2 18.6 C 4.4 22 3.1 25 0.8 26 C -1.6 27 -4.4 26.1 -5.6 23.6 C -7 20.8 -7.5 15.8 -6.8 10.6 Z" fill="url(#pv-glove-grad)" stroke="#2f3846" stroke-width="1.35"/>
                        <path d="M -5 9.8 Q 0 11.3 5.2 9.8" fill="none" stroke="#8a6122" stroke-width="0.95" opacity="0.7"/>
                        <path d="M 4.2 18.6 C 3.2 17 3.2 15 4.4 13.8 M 1.4 20.3 C 1.1 22.6 0.4 24.3 -0.5 25.4 M -1.9 20.4 C -2.3 22.6 -2.9 24.2 -3.5 25" fill="none" stroke="#7d561c" stroke-width="0.95" opacity="0.7"/>
                      </g>
                    </g>
                  </g>
                </g>

              </g>
            </g>
          </g>

          <!-- ==================== FRONT-VIEW NUCARE WORKER RIG (2-SEGMENT CURVED SPINE) ==================== -->
          <g id="pv-rig-front" class="pv-rig pv-rig-hidden" stroke-linecap="round" stroke-linejoin="round">
            <g id="pv-front-flip" transform="translate(280, 0) scale(1, 1) translate(-280, 0)">

              <!-- 1. ANKLE-PIVOTED LEGS (boots stay 100% planted on floor while hips sway smoothly) -->
              <g id="pv-f-legs">
                <!-- Left Leg (pivoted at left ankle (257, 376), extends upward 154px to hip y=222) -->
                <g id="pv-f-l-leg" transform="translate(257, 376) rotate(0)">
                  <path d="M -5 -156 L 21 -156 L 17.5 -78 C 16 -52 13.5 -24 10.6 0 L -10.6 0 C -13.2 -32 -12.6 -64 -10.2 -80 C -11.5 -110 -9.5 -136 -5 -156 Z" fill="url(#pv-suit-front-grad)" stroke="#2f3846" stroke-width="1.48"/>
                  <path d="M -5 -156 L 1 -156 C -1 -128 -2 -100 -2 -78 L -4 0 L -10.6 0 C -13.2 -32 -12.6 -64 -10.2 -80 C -11.5 -110 -9.5 -136 -5 -156 Z" fill="#bec7d5" opacity="0.42"/>
                  <path d="M -9.5 -134 L -14.5 -132 L -15 -108 C -15 -106 -13.5 -105 -11.5 -105 L -8 -105 Z" fill="#dfe5ee" stroke="#2f3846" stroke-width="1.25"/>
                  <path d="M -9.5 -134 L -15 -132 L -15.3 -124.5 L -9 -124.5 Z" fill="url(#pv-blue-trim)" stroke="#2f3846" stroke-width="1.2"/>
                  <path d="M -10.5 -90 L 16.5 -90 L 15 -58 L -11 -58 Z" fill="url(#pv-kneepad-grad)" stroke="#2f3846" stroke-width="1.25"/>
                  <path d="M -11.2 -42 L 13.8 -42 L 13.4 -36.5 L -11.1 -36.5 Z" fill="url(#pv-lime-grad)" stroke="#2f3846" stroke-width="1"/>
                  <path d="M -11.1 -33 L 13.2 -33 L 12.8 -27.5 L -11 -27.5 Z" fill="url(#pv-lime-grad)" stroke="#2f3846" stroke-width="1"/>
                  <path d="M -8 -9 Q 0 -6 8 -9 M -6 -4 Q 1 -1.5 9 -4.5" fill="none" stroke="#6d7c91" stroke-width="0.95" opacity="0.65"/>
                </g>

                <!-- Right Leg (pivoted at right ankle (303, 376)) -->
                <g id="pv-f-r-leg" transform="translate(303, 376) rotate(0)">
                  <path d="M -21 -156 L 5 -156 C 9.5 -136 11.5 -110 10.2 -80 C 12.6 -64 13.2 -32 10.6 0 L -10.6 0 C -13.5 -24 -16 -52 -17.5 -78 Z" fill="url(#pv-suit-front-grad)" stroke="#2f3846" stroke-width="1.48"/>
                  <path d="M -21 -156 L -14 -156 L -11 -78 L -6 0 L -10.6 0 C -13.5 -24 -16 -52 -17.5 -78 Z" fill="#bec7d5" opacity="0.38"/>
                  <path d="M 9.5 -134 L 14.5 -132 L 15 -108 C 15 -106 13.5 -105 11.5 -105 L 8 -105 Z" fill="#dfe5ee" stroke="#2f3846" stroke-width="1.25"/>
                  <path d="M 9.5 -134 L 15 -132 L 15.3 -124.5 L 9 -124.5 Z" fill="url(#pv-blue-trim)" stroke="#2f3846" stroke-width="1.2"/>
                  <path d="M -16.5 -90 L 10.5 -90 L 11 -58 L -15 -58 Z" fill="url(#pv-kneepad-grad)" stroke="#2f3846" stroke-width="1.25"/>
                  <path d="M -13.8 -42 L 11.2 -42 L 11.1 -36.5 L -13.4 -36.5 Z" fill="url(#pv-lime-grad)" stroke="#2f3846" stroke-width="1"/>
                  <path d="M -13.2 -33 L 11.1 -33 L 11 -27.5 L -12.8 -27.5 Z" fill="url(#pv-lime-grad)" stroke="#2f3846" stroke-width="1"/>
                  <path d="M -8 -9 Q 0 -6 8 -9 M -9 -4.5 Q -1 -1.5 6 -4" fill="none" stroke="#6d7c91" stroke-width="0.95" opacity="0.65"/>
                </g>

                <!-- STATIONARY PLANTED CHARCOAL SAFETY BOOTS (soles locked flat on FLOOR_Y = 396) -->
                <g id="pv-f-boots">
                  <g transform="translate(257, 376)">
                    <path d="M -11.5 -1.5 L 11 -1.5 L 12.2 12 C 12.6 15.5 8 17 -1 17 C -11.5 17 -17 15.5 -15.5 11.5 Z" fill="url(#pv-boot-grad)" stroke="#20252d" stroke-width="1.48"/>
                    <path d="M -5.5 2 L 3.5 5 M 3.5 2 L -5.5 5 M -6 6 L 4 9 M 4 6 L -6 9" fill="none" stroke="#1e2228" stroke-width="1.25"/>
                    <path d="M -15.5 16.2 L 11.8 16.2" fill="none" stroke="#d46838" stroke-width="2"/>
                    <path d="M -15.8 16.8 L 12 16.8 C 12 19 8.5 20 -1 20 C -11 20 -16 19 -15.8 16.8 Z" fill="#23262d" stroke="#181b20" stroke-width="1.3"/>
                  </g>
                  <g transform="translate(303, 376)">
                    <path d="M -11 -1.5 L 11.5 -1.5 L 15.5 11.5 C 17 15.5 11.5 17 1 17 C -8 17 -12.6 15.5 -12.2 12 Z" fill="url(#pv-boot-grad)" stroke="#20252d" stroke-width="1.48"/>
                    <path d="M -3.5 2 L 5.5 5 M 5.5 2 L -3.5 5 M -4 6 L 6 9 M 6 6 L -4 9" fill="none" stroke="#1e2228" stroke-width="1.25"/>
                    <path d="M -11.8 16.2 L 15.5 16.2" fill="none" stroke="#d46838" stroke-width="2"/>
                    <path d="M -12 16.8 L 15.8 16.8 C 16 19 11 20 1 20 C -8.5 20 -12 19 -12 16.8 Z" fill="#23262d" stroke="#181b20" stroke-width="1.3"/>
                  </g>
                </g>
              </g>

              <!-- 2. PELVIS + 2-SEGMENT LATERALLY CURVING UPPER BODY -->
              <g id="pv-front-root" transform="translate(280, 222) rotate(0)">
                <path d="M -29 8 C -30 -12 -18 -20 0 -20 C 18 -20 30 -12 29 8 Z" fill="url(#pv-suit-front-grad)"/>
                <path d="M -28 -4 L 28 -4 L 28 12 L 0 21 L -28 12 Z" fill="url(#pv-suit-front-grad)"/>
                <path d="M -28 -4 L -28 12 M 28 -4 L 28 12" fill="none" stroke="#2f3846" stroke-width="1.48"/>
                <path d="M 0 -2 L 0 18 L 3.5 15.5" fill="none" stroke="#536175" stroke-width="1.15"/>
                <path d="M -26 2 Q -21 9 -15 12 M 26 2 Q 21 9 15 12" fill="none" stroke="#536175" stroke-width="1.05"/>

                <!-- LOWER LUMBAR TORSO SEGMENT -->
                <g id="pv-f-lower-torso" transform="translate(0, -4) rotate(0)">
                  <path d="M -28 1 C -29.5 -14 -31 -32 -31 -46 C -26 -54 26 -54 31 -46 C 31 -32 29.5 -14 28 1 Q 0 6 -28 1 Z" fill="url(#pv-suit-front-grad)"/>
                  <path d="M -28 1 L -31 -46 L -24 -46 L -21 1 Z" fill="#bec7d5" opacity="0.4"/>
                  <path d="M 28 1 L 31 -46 L 24 -46 L 21 1 Z" fill="#bec7d5" opacity="0.32"/>
                  <!-- Lower Center Placket -->
                  <path d="M -3.8 -48 L 3.8 -48 L 3.8 1 L -3.8 1 Z" fill="url(#pv-blue-trim)"/>
                  <path d="M -3.8 -46 L -3.8 1 M 3.8 -46 L 3.8 1" fill="none" stroke="#2f3846" stroke-width="1.05"/>
                  <path d="M -1.4 -46 L 1.4 -46 L 1.4 -7 L -1.4 -7 Z" fill="#dae1ea" opacity="0.9"/>
                  <!-- Outer Side Strokes Only -->
                  <path d="M -28 1 C -29.5 -14 -31 -32 -31 -44 M 28 1 C 29.5 -14 31 -32 31 -44" fill="none" stroke="#2f3846" stroke-width="1.48"/>
                  <!-- Royal Blue Waistband -->
                  <path d="M -29 -8.5 Q 0 -6 29 -8.5 L 28.5 1.5 Q 0 5 -28.5 1.5 Z" fill="url(#pv-blue-trim)" stroke="#2f3846" stroke-width="1.4"/>
                  <!-- Angled Lower Slash Pockets -->
                  <path d="M -21 -34 L -17.8 -33 L -13.5 -19 L -16.8 -20 Z" fill="url(#pv-blue-trim)" stroke="#2f3846" stroke-width="1.05"/>
                  <path d="M 21 -34 L 17.8 -33 L 13.5 -19 L 16.8 -20 Z" fill="url(#pv-blue-trim)" stroke="#2f3846" stroke-width="1.05"/>
                  <path d="M -22 -14 Q -14 -16 -7 -13 M 22 -14 Q 14 -16 7 -13" fill="none" stroke="#8592a6" stroke-width="0.9" opacity="0.55"/>

                  <!-- Lumbar Lateral Flexion Glow (Detail Mode) -->
                  <g class="pv-detail-el">
                    <circle id="pv-f-lumbar-glow" cx="0" cy="-4" r="11" fill="#a855f7" opacity="0.28" filter="url(#pv-glow)"/>
                    <circle id="pv-f-lumbar-dot" cx="0" cy="-4" r="4" fill="#a855f7" stroke="#ffffff" stroke-width="1.5"/>
                  </g>

                  <!-- UPPER THORACIC TORSO SEGMENT (skinned continuous collar-shoulder-sleeve cloth mesh!) -->
                  <g id="pv-f-upper-torso" transform="translate(0, -42) rotate(0)">
                    <!-- 1. Torso Core Fill (smoothly feeds into skinned continuous sleeves with ZERO shoulder seams) -->
                    <path d="M -27.5 13 C -28 -1 -28.2 -10 -26.5 -18.5 C -29 -24 -30.5 -32 -28.5 -39 C -25 -44 -15 -47.5 0 -48 C 15 -47.5 25 -44 28.5 -39 C 30.5 -32 29 -24 26.5 -18.5 C 28.2 -10 28 -1 27.5 13 C 16 18.5 -16 18.5 -27.5 13 Z" fill="url(#pv-suit-front-grad)"/>
                    <path d="M -27.5 13 C -28 -1 -28.2 -10 -26.5 -18.5 L -21.5 -18.5 L -21.2 13 Z" fill="#bec7d5" opacity="0.36"/>
                    <path d="M 27.5 13 C 28 -1 28.2 -10 26.5 -18.5 L 21.5 -18.5 L 21.2 13 Z" fill="#bec7d5" opacity="0.28"/>

                    <!-- 2. DYNAMIC SKINNED LEFT SLEEVE (single unbroken cloth mesh from collar -> shoulder -> elbow -> wrist!) -->
                    <g id="pv-f-l-arm-skinned">
                      <path id="pv-f-l-sleeve-fill" d="" fill="url(#pv-suit-front-grad)"/>
                      <path id="pv-f-l-sleeve-shade" d="" fill="#bec7d5" opacity="0.35"/>
                      <path id="pv-f-l-sleeve-blue" d="" fill="url(#pv-blue-trim)"/>
                      <path id="pv-f-l-sleeve-stroke" d="" fill="none" stroke="#2f3846" stroke-width="1.42"/>
                      <path id="pv-f-l-sleeve-crease" d="" fill="none" stroke="#7c8a9e" stroke-width="0.92" opacity="0.58"/>
                      <g id="pv-f-l-hand" transform="translate(-38, 46) rotate(0)">
                        <path d="M -5.6 -0.5 L 5.6 -0.5 L 5.2 5.4 L -5.2 5.4 Z" fill="url(#pv-blue-trim)" stroke="#2f3846" stroke-width="1.3"/>
                        <!-- Relaxed Left Leather Work Glove (matches reference lean_left / lean_right!) -->
                        <path d="M -5.4 5.4 L 5.4 5.4 C 6.2 8.8 7.5 11.8 7.6 14.8 C 7.7 16.8 6.4 17.8 5.2 17 C 4.5 16.5 4.2 15.2 4.1 14 C 4.4 18.2 3.8 22.8 1.8 24.4 C 0.2 25.6 -2.4 25.4 -3.9 23.4 C -5.6 21 -6.5 16.4 -6.2 10.6 Z" fill="url(#pv-glove-grad)" stroke="#2f3846" stroke-width="1.35"/>
                        <path d="M -4.8 9.6 Q 0 11 4.9 9.6" fill="none" stroke="#8a6122" stroke-width="0.9" opacity="0.72"/>
                        <path d="M 4.1 14 C 3.1 12.8 2.9 11.2 3.8 10 M 1.8 17.8 C 1.7 20.5 1.2 22.8 0.3 24.2 M -0.9 18.2 C -1.2 20.8 -1.8 22.8 -2.5 23.8" fill="none" stroke="#7d561c" stroke-width="0.92" opacity="0.72"/>
                      </g>
                    </g>

                    <!-- 3. DYNAMIC SKINNED RIGHT SLEEVE (single unbroken cloth mesh + NuCare shoulder patch + relaxed glove!) -->
                    <g id="pv-f-r-arm-skinned">
                      <path id="pv-f-r-sleeve-fill" d="" fill="url(#pv-suit-front-grad)"/>
                      <path id="pv-f-r-sleeve-shade" d="" fill="#bec7d5" opacity="0.32"/>
                      <path id="pv-f-r-sleeve-blue" d="" fill="url(#pv-blue-trim)"/>
                      <path id="pv-f-r-sleeve-stroke" d="" fill="none" stroke="#2f3846" stroke-width="1.42"/>
                      <path id="pv-f-r-sleeve-crease" d="" fill="none" stroke="#7c8a9e" stroke-width="0.92" opacity="0.58"/>
                      <g id="pv-f-r-patch" transform="translate(36, -16) rotate(0)">
                        <path d="M -3.2 -4.8 L 5.2 -4.8 L 5.2 3.8 L 1 7.2 L -3.2 3.8 Z" fill="#ffffff" stroke="#475569" stroke-width="0.8"/>
                        <path d="M -1.3 2.6 L -1.3 -2.2 L 3.2 2.6 L 3.2 -2.2" fill="none" stroke="#0295d6" stroke-width="1.2"/>
                        <path d="M 1.9 -1.1 L 3.6 -2.4" fill="none" stroke="#84cc16" stroke-width="1.2"/>
                      </g>
                      <g id="pv-f-r-hand" transform="translate(38, 46) rotate(0)">
                        <path d="M -5.6 -0.5 L 5.6 -0.5 L 5.2 5.4 L -5.2 5.4 Z" fill="url(#pv-blue-trim)" stroke="#2f3846" stroke-width="1.3"/>
                        <!-- Relaxed Right Leather Work Glove (mirrored: thumb inward toward thigh) -->
                        <path d="M 5.4 5.4 L -5.4 5.4 C -6.2 8.8 -7.5 11.8 -7.6 14.8 C -7.7 16.8 -6.4 17.8 -5.2 17 C -4.5 16.5 -4.2 15.2 -4.1 14 C -4.4 18.2 -3.8 22.8 -1.8 24.4 C -0.2 25.6 2.4 25.4 3.9 23.4 C 5.6 21 6.5 16.4 6.2 10.6 Z" fill="url(#pv-glove-grad)" stroke="#2f3846" stroke-width="1.35"/>
                        <path d="M 4.8 9.6 Q 0 11 -4.9 9.6" fill="none" stroke="#8a6122" stroke-width="0.9" opacity="0.72"/>
                        <path d="M -4.1 14 C -3.1 12.8 -2.9 11.2 -3.8 10 M -1.8 17.8 C -1.7 20.5 -1.2 22.8 -0.3 24.2 M 0.9 18.2 C 1.2 20.8 1.8 22.8 2.5 23.8" fill="none" stroke="#7d561c" stroke-width="0.92" opacity="0.72"/>
                      </g>
                    </g>

                    <!-- 4. Torso Center Placket, Ribcage Side Contours, Pockets & Stand-Up Collar (drawn cleanly over shoulder interior) -->
                    <path d="M -3.8 -46 L 3.8 -46 L 3.8 18 L -3.8 18 Z" fill="url(#pv-blue-trim)"/>
                    <path d="M -3.8 -46 L -3.8 17.5 M 3.8 -46 L 3.8 17.5" fill="none" stroke="#2f3846" stroke-width="1.05"/>
                    <path d="M -1.4 -45 L 1.4 -45 L 1.4 17.5 L -1.4 17.5 Z" fill="#dae1ea" opacity="0.9"/>
                    <path d="M -27.5 11 C -28 -1 -28.2 -10 -26.5 -18.5 M 27.5 11 C 28 -1 28.2 -10 26.5 -18.5" fill="none" stroke="#2f3846" stroke-width="1.45"/>

                    <!-- Stand-Up Blue Collar -->
                    <path d="M -15 -46 C -15 -55 -11 -58 -6 -58 L 0 -46 L 6 -58 C 11 -58 15 -55 15 -46 L 12 -43 L 0 -42 L -12 -43 Z" fill="url(#pv-blue-trim)" stroke="#2f3846" stroke-width="1.4"/>

                    <!-- Right Chest Pocket (viewer left) -->
                    <g transform="translate(-22.2, -22)">
                      <line x1="-1.5" y1="-1" x2="16.2" y2="-1" stroke="url(#pv-blue-trim)" stroke-width="2.5"/>
                      <path d="M 0 0 L 14.5 0 L 13.7 15 C 13.5 16.8 12.3 17.5 10.5 17.5 L 4 17.5 C 2.2 17.5 1 16.8 0.8 15 Z" fill="#e6ebf2" stroke="#2f3846" stroke-width="1.15"/>
                      <path d="M 0 0 L 14.5 0 L 14 4.8 L 7.2 7.8 L 0.5 4.8 Z" fill="#d8e0ea" stroke="#2f3846" stroke-width="1.1"/>
                      <circle cx="7.2" cy="4.6" r="1" fill="#536175"/>
                    </g>

                    <!-- Left Chest NuCare Brand Logo + Pocket + Clipped Radio/Dosimeter (viewer right) -->
                    <g transform="translate(7.5, -22)">
                      <g transform="translate(-4.2, -13.5)">
                        <rect x="0" y="0" width="6.2" height="6.2" rx="1.2" fill="#ffffff" stroke="#94a3b8" stroke-width="0.6"/>
                        <path d="M 1.3 4.9 L 1.3 1.3 L 4.6 4.9 L 4.6 1.3" fill="none" stroke="#0295d6" stroke-width="1.15"/>
                        <path d="M 3.5 2.1 L 4.9 1.1" fill="none" stroke="#84cc16" stroke-width="1.15"/>
                        <text x="7.4" y="4.8" font-family="Plus Jakarta Sans, sans-serif" font-size="4.1" font-weight="800" fill="#475569" letter-spacing="0.04">NUCARE</text>
                      </g>
                      <line x1="-1.5" y1="-1" x2="16.2" y2="-1" stroke="url(#pv-blue-trim)" stroke-width="2.5"/>
                      <path d="M 0 0 L 14.5 0 L 13.7 15 C 13.5 16.8 12.3 17.5 10.5 17.5 L 4 17.5 C 2.2 17.5 1 16.8 0.8 15 Z" fill="#e6ebf2" stroke="#2f3846" stroke-width="1.15"/>
                      <g transform="translate(2.1, -1)">
                        <path d="M 1.5 -9 L 3.3 -9 L 3.8 1 L 1 1 Z" fill="#2c313a" stroke="#1e2228" stroke-width="0.85"/>
                        <rect x="0" y="0" width="10.2" height="17" rx="2.5" fill="#3a404a" stroke="#1e2228" stroke-width="1.2"/>
                        <rect x="1.8" y="2.8" width="6.5" height="4.5" rx="0.9" fill="#1e252e" stroke="#596370" stroke-width="0.5"/>
                        <circle cx="3.1" cy="10.5" r="0.8" fill="#6f7c8e"/>
                        <circle cx="5.1" cy="10.5" r="0.8" fill="#6f7c8e"/>
                        <circle cx="7.1" cy="10.5" r="0.8" fill="#6f7c8e"/>
                        <circle cx="4.1" cy="13" r="0.8" fill="#6f7c8e"/>
                        <circle cx="6.1" cy="13" r="0.8" fill="#6f7c8e"/>
                        <circle id="pv-f-imu-led" cx="6.8" cy="4.4" r="1.4" fill="#10b981"/>
                      </g>
                    </g>

                    <!-- FRONT-VIEW HEAD + WARM HUMAN FACE + EYE BLINK + YELLOW HARD HAT -->
                    <g id="pv-f-head" transform="translate(0, -52) rotate(0)">
                      <path d="M -7.6 4 L -7.2 -12 L 7.2 -12 L 7.6 4 L 0 9 Z" fill="url(#pv-skin-grad)" stroke="#2f3846" stroke-width="1.4"/>
                      <path d="M -6.8 -10 Q 0 -4 6.8 -10 L 6.8 -12 L -6.8 -12 Z" fill="#bf7f5b" opacity="0.52"/>
                      <path d="M -13.3 -24.5 C -16 -24.5 -16.5 -17.5 -13 -16 Z" fill="#e4ac88" stroke="#2f3846" stroke-width="1.2"/>
                      <path d="M 13.3 -24.5 C 16 -24.5 16.5 -17.5 13 -16 Z" fill="#e4ac88" stroke="#2f3846" stroke-width="1.2"/>
                      <path d="M -13.3 -29 C -13.3 -38 13.3 -38 13.3 -29 L 12.8 -19 C 12.4 -13 7.5 -8.5 3 -7.2 C 1 -6.6 -1 -6.6 -3 -7.2 C -7.5 -8.5 -12.4 -13 -12.8 -19 Z" fill="url(#pv-skin-grad)" stroke="#2f3846" stroke-width="1.42"/>
                      <!-- Soft Cheek Warmth -->
                      <ellipse cx="-7.5" cy="-18" rx="2.6" ry="1.4" fill="#df9074" opacity="0.22"/>
                      <ellipse cx="7.5" cy="-18" rx="2.6" ry="1.4" fill="#df9074" opacity="0.22"/>
                      <path d="M -13 -29 L 13 -29 L 13 -26.2 Q 0 -24.5 -13 -26.2 Z" fill="#bd7d59" opacity="0.3"/>
                      <path d="M -13.6 -28 L -10.3 -28 C -10.6 -24.5 -11.6 -22.5 -13.3 -21.5 Z" fill="#4b3c34" stroke="#2f3846" stroke-width="1.05"/>
                      <path d="M 13.6 -28 L 10.3 -28 C 10.6 -24.5 11.6 -22.5 13.3 -21.5 Z" fill="#4b3c34" stroke="#2f3846" stroke-width="1.05"/>

                      <!-- Eyebrows -->
                      <path d="M -9.2 -25.8 Q -5.8 -27.2 -2.4 -25.5" fill="none" stroke="#3f3129" stroke-width="1.45"/>
                      <path d="M 2.4 -25.5 Q 5.8 -27.2 9.2 -25.8" fill="none" stroke="#3f3129" stroke-width="1.45"/>
                      <!-- Front Eyes (Open + Closed for Organic Blinking) -->
                      <g id="pv-f-eyes-open">
                        <path d="M -8.4 -22.5 Q -5.6 -24.2 -2.8 -22.5 Q -5.6 -21.2 -8.4 -22.5 Z" fill="#ffffff" stroke="#2f3846" stroke-width="0.85"/>
                        <path d="M 2.8 -22.5 Q 5.6 -24.2 8.4 -22.5 Q 5.6 -21.2 2.8 -22.5 Z" fill="#ffffff" stroke="#2f3846" stroke-width="0.85"/>
                        <circle cx="-5.5" cy="-22.5" r="1.3" fill="#232830"/>
                        <circle cx="5.5" cy="-22.5" r="1.3" fill="#232830"/>
                        <circle cx="-5.9" cy="-22.9" r="0.38" fill="#ffffff"/>
                        <circle cx="5.1" cy="-22.9" r="0.38" fill="#ffffff"/>
                      </g>
                      <g id="pv-f-eyes-closed" style="display:none">
                        <path d="M -8.4 -22.4 Q -5.6 -21.4 -2.8 -22.4" fill="none" stroke="#3f3129" stroke-width="1.35"/>
                        <path d="M 2.8 -22.4 Q 5.6 -21.4 8.4 -22.4" fill="none" stroke="#3f3129" stroke-width="1.35"/>
                      </g>

                      <path d="M 0 -22 L 0.5 -17.3 Q 0 -16.5 -1.1 -17.1" fill="none" stroke="#ad7251" stroke-width="1"/>
                      <path d="M -3.6 -13.3 Q 0 -11.5 3.6 -13.3" fill="none" stroke="#965d41" stroke-width="1.15"/>
                      <path d="M -1.5 -11.2 Q 0 -10.6 1.5 -11.2" fill="none" stroke="#be7e5a" stroke-width="0.8" opacity="0.75"/>

                      <!-- Front Yellow Safety Hard Hat -->
                      <g>
                        <path d="M -18 -29 C -18 -47 -10.5 -54.5 0 -54.5 C 10.5 -54.5 18 -47 18 -29 Z" fill="url(#pv-helmet-grad)" stroke="#2f3846" stroke-width="1.48"/>
                        <path d="M 10 -51.5 C 15.5 -46 18 -38 18 -29 L 12.5 -29 C 12.5 -38 11 -45 8 -50 Z" fill="#cc9106" opacity="0.32"/>
                        <path d="M -4.2 -54 C -1.5 -55 1.5 -55 4.2 -54 L 5.4 -29.5 L -5.4 -29.5 Z" fill="#fef08a" opacity="0.65" stroke="#cc9106" stroke-width="0.95"/>
                        <path d="M -11 -49.5 C -12.5 -43 -13 -36 -13 -29.5 M 11 -49.5 C 12.5 -43 13 -36 13 -29.5" fill="none" stroke="#ba8006" stroke-width="0.95" opacity="0.65"/>
                        <path d="M -21 -29.5 C -12 -31.8 12 -31.8 21 -29.5 C 22.5 -27.2 19.5 -25.2 15.5 -25.5 C 6 -26.6 -6 -26.6 -15.5 -25.5 C -19.5 -25.2 -22.5 -27.2 -21 -29.5 Z" fill="#f7ca24" stroke="#2f3846" stroke-width="1.45"/>
                        <path d="M -14 -28.6 Q 0 -30.2 14 -28.6" fill="none" stroke="#fefce8" stroke-width="1.25" opacity="0.8"/>
                      </g>
                    </g>
                  </g>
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
      protractor: q('pv-protractor'),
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
      sLowerTorso: q('pv-s-lower-torso'),
      sUpperTorso: q('pv-s-upper-torso'),
      sBackArmLower: q('pv-s-backarm-lower'),
      sBackArmUpper: q('pv-s-backarm-upper'),
      sHead: q('pv-s-head'),
      sEyeOpen: q('pv-s-eye-open'),
      sEyeClosed: q('pv-s-eye-closed'),
      sFThigh: q('pv-s-f-thigh'),
      sFShin: q('pv-s-f-shin'),
      sFFoot: q('pv-s-f-foot'),
      sBThigh: q('pv-s-b-thigh'),
      sBShin: q('pv-s-b-shin'),
      sBFoot: q('pv-s-b-foot'),
      sFSleeveFill: q('pv-s-f-sleeve-fill'),
      sFSleeveShade: q('pv-s-f-sleeve-shade'),
      sFSleeveBlue: q('pv-s-f-sleeve-blue'),
      sFSleeveStroke: q('pv-s-f-sleeve-stroke'),
      sFSleeveCrease: q('pv-s-f-sleeve-crease'),
      sFHand: q('pv-s-f-hand'),
      sBSleeveFill: q('pv-s-b-sleeve-fill'),
      sBSleeveBlue: q('pv-s-b-sleeve-blue'),
      sBSleeveStroke: q('pv-s-b-sleeve-stroke'),
      sBHand: q('pv-s-b-hand'),
      sLumbarGlow: q('pv-s-lumbar-glow'),
      sLumbarDot: q('pv-s-lumbar-dot'),
      sImuLed: q('pv-s-imu-led'),

      rigFront: q('pv-rig-front'),
      frontFlip: q('pv-front-flip'),
      frontRoot: q('pv-front-root'),
      fLLeg: q('pv-f-l-leg'),
      fRLeg: q('pv-f-r-leg'),
      fLowerTorso: q('pv-f-lower-torso'),
      fUpperTorso: q('pv-f-upper-torso'),
      fHead: q('pv-f-head'),
      fEyesOpen: q('pv-f-eyes-open'),
      fEyesClosed: q('pv-f-eyes-closed'),
      fLSleeveFill: q('pv-f-l-sleeve-fill'),
      fLSleeveShade: q('pv-f-l-sleeve-shade'),
      fLSleeveBlue: q('pv-f-l-sleeve-blue'),
      fLSleeveStroke: q('pv-f-l-sleeve-stroke'),
      fLSleeveCrease: q('pv-f-l-sleeve-crease'),
      fLHand: q('pv-f-l-hand'),
      fRSleeveFill: q('pv-f-r-sleeve-fill'),
      fRSleeveShade: q('pv-f-r-sleeve-shade'),
      fRSleeveBlue: q('pv-f-r-sleeve-blue'),
      fRSleeveStroke: q('pv-f-r-sleeve-stroke'),
      fRSleeveCrease: q('pv-f-r-sleeve-crease'),
      fRPatch: q('pv-f-r-patch'),
      fRHand: q('pv-f-r-hand'),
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

  _applyViewVisibility(view) {
    if (!this.els.rigSide || !this.els.rigFront) return;
    if (view === 'front') {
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

  _applyAccentAndLabels(postureKey, viewForLabel) {
    const accent = PostureVisualizer.ACCENT_COLORS[postureKey] || PostureVisualizer.ACCENT_COLORS.STANDING;
    const isKo = (window.currentLang === 'ko');
    if (this.els.viewLabel) {
      this.els.viewLabel.textContent = (viewForLabel === 'front')
        ? (isKo ? '정면 보기' : 'FRONT VIEW')
        : (isKo ? '측면 보기' : 'SIDE VIEW');
    }
    if (this.els.viewDot) this.els.viewDot.style.backgroundColor = accent.hex;
    if (this.els.angleVal) this.els.angleVal.style.color = accent.hex;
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

  _commitPoseTargetForCurrentView(spec, snapImmediately = false) {
    this.animMode = spec.mode || 'static';
    if (spec.view === 'front') {
      this.frontTarget = { ...spec.front };
      if (snapImmediately) {
        this.frontCurrent = { ...spec.front };
        this.frontVel = this._createZeroFrontVel();
      }
    } else {
      this.sideTarget = { ...spec.side };
      if (snapImmediately) {
        this.sideCurrent = { ...spec.side };
        this.sideVel = this._createZeroSideVel();
        this.standupStart = null;
        this.standupElapsed = this.standupDuration;
      } else if (this.animMode === 'standup') {
        this.standupStart = { ...this.sideCurrent };
        const depthRatio = Math.max(0, Math.min(1, ((this.sideCurrent.thighBackDeg || 0) - 4) / 74));
        this.standupDepthRatio = depthRatio;
        this.standupDuration = 0.21 + depthRatio * 0.16; // 210–370ms responsive natural stand-up
        this.standupElapsed = 0;
        this.sideVel = this._createZeroSideVel();
      } else {
        this.standupStart = null;
      }
    }
  }

  _applyTargetForAction(postureKey, actionCode, snapImmediately = false) {
    const spec = this._getTargetPose(postureKey, actionCode);
    this.activeView = spec.view;

    // 1. Immediate snap (initial load / hard reset)
    if (snapImmediately) {
      this.vt.active = false;
      this.vt.phase = 'idle';
      this.vt.scaleX = 1;
      this.vt.opacity = 1;
      this.vt.pendingSpec = null;
      this.renderedView = spec.view;
      this._commitPoseTargetForCurrentView(spec, true);
      this._applyViewVisibility(this.renderedView);
      this._applyAccentAndLabels(postureKey, this.renderedView);
      return;
    }

    // 2. Target view matches currently rendered rig
    if (spec.view === this.renderedView) {
      if (this.vt.active && this.vt.phase === 'out') {
        // Exact analytical inverse of sin(p * PI/2) -> 0.0000 scaleX jump on mid-turn reversal!
        const MIN_SCALE = 0.06;
        const u = Math.max(0, Math.min(1, (this.vt.scaleX - MIN_SCALE) / (1 - MIN_SCALE)));
        this.vt.phase = 'in';
        this.vt.toView = this.renderedView;
        this.vt.progress = Math.asin(u) / (Math.PI * 0.5);
        this.vt.pendingSpec = null;
      }
      this._commitPoseTargetForCurrentView(spec, false);
      this._applyAccentAndLabels(postureKey, this.renderedView);
      return;
    }

    // 3. Target view differs from renderedView -> start or update 2-Phase Turntable Transition
    if (this.vt.active && this.vt.phase === 'out') {
      // Already rotating out toward target view -> update final destination seamlessly
      this.vt.toView = spec.view;
      this.vt.pendingPosture = postureKey;
      this.vt.pendingAction = actionCode;
      this.vt.pendingSpec = spec;
      return;
    }

    // Exact analytical inverse of cos(p * PI/2) if reversing from mid 'in' phase -> 0.0000 jump!
    const MIN_SCALE = 0.06;
    let startProgress = 0;
    if (this.vt.active && this.vt.phase === 'in') {
      const u = Math.max(0, Math.min(1, (this.vt.scaleX - MIN_SCALE) / (1 - MIN_SCALE)));
      startProgress = Math.acos(u) / (Math.PI * 0.5);
    }

    // Adaptive turn-out duration: 95ms from upright, up to 145ms from deep squat / 90° bend
    // so the worker rises smoothly toward standing height before the 90° cross-over with minimal latency!
    let outDuration = 0.095;
    if (this.renderedView === 'side') {
      const bendAbs = Math.abs((this.sideCurrent.lowerTorso || 0) + (this.sideCurrent.upperTorso || 0));
      const squatDepth = Math.max(0, (this.sideCurrent.thighBackDeg || 0) - 10);
      const deepFactor = Math.min(1, Math.max(bendAbs / 85, squatDepth / 68));
      outDuration = 0.095 + deepFactor * 0.05;
    }

    this.vt.active = true;
    this.vt.phase = 'out';
    this.vt.fromView = this.renderedView;
    this.vt.toView = spec.view;
    this.vt.durationOut = outDuration;
    this.vt.progress = startProgress;
    this.vt.pendingPosture = postureKey;
    this.vt.pendingAction = actionCode;
    this.vt.pendingSpec = spec;

    // Gently draw the outgoing rig toward upright neutral while turning so deep bends/squats/leans never freeze mid-air!
    if (this.renderedView === 'side') {
      this.animMode = 'static';
      this.standupStart = null;
      this.sideTarget = this._createDefaultSidePose();
    } else {
      this.frontTarget = this._createDefaultFrontPose();
    }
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
    this._applyAccentAndLabels(this.posture, this.renderedView);
  }

  resetCamera() {}

  // ================= 60FPS ANIMATION, PHYSICS & TRANSITION LOOP ================= //

  _startLoop() {
    if (this.rafId) cancelAnimationFrame(this.rafId);
    this.lastFrameTs = performance.now();

    const tick = (now) => {
      const dt = Math.min((now - this.lastFrameTs) / 1000, 0.04); // clamp dt on tab switch
      this.lastFrameTs = now;
      this.elapsedTime += dt;

      this._stepViewTransition(dt);
      this._stepEyeBlink(dt);
      this._stepAnimation(dt);
      this._renderSvg();

      this.rafId = requestAnimationFrame(tick);
    };

    this.rafId = requestAnimationFrame(tick);
  }

  _stepEyeBlink(dt) {
    if (this.isBlinking) {
      this.blinkElapsed += dt;
      if (this.blinkElapsed >= 0.13) {
        this.isBlinking = false;
        this.blinkElapsed = 0;
        if (this.pendingDoubleBlink) {
          this.pendingDoubleBlink = false;
          this.blinkCooldown = 0.14;
        } else {
          this.blinkCooldown = 3.0 + Math.random() * 2.6;
        }
      }
    } else {
      this.blinkCooldown -= dt;
      if (this.blinkCooldown <= 0) {
        this.isBlinking = true;
        this.blinkElapsed = 0;
        this.pendingDoubleBlink = Math.random() < 0.16;
      }
    }
  }

  _stepViewTransition(dt) {
    const vt = this.vt;
    if (!vt.active) {
      vt.scaleX = 1;
      vt.opacity = 1;
      return;
    }

    const MIN_SCALE = 0.06;

    if (vt.phase === 'out') {
      vt.progress = Math.min(1, vt.progress + dt / vt.durationOut);
      // Exact 3D orthogonal turntable projection: zero-jerk start, continuous velocity into 90° edge
      vt.scaleX = MIN_SCALE + (1 - MIN_SCALE) * Math.cos(vt.progress * Math.PI * 0.5);
      vt.opacity = vt.progress > 0.72 ? (1 - ((vt.progress - 0.72) / 0.28) * 0.62) : 1;

      if (vt.progress >= 1) {
        // Cross-over at 90° edge: zero ghosting, fresh neutral start on incoming rig!
        const nextView = vt.toView;
        const spec = vt.pendingSpec;
        const nextPosture = vt.pendingPosture || this.posture;

        this.renderedView = nextView;
        this._applyViewVisibility(nextView);

        if (nextView === 'front') {
          this.frontCurrent = this._createDefaultFrontPose();
          this.frontVel = this._createZeroFrontVel();
          if (spec) {
            this._commitPoseTargetForCurrentView(spec, false);
            // Pre-seed 24% into target lateral lean at cross-over so rig unfolds smoothly ALREADY leaning (cuts ~90ms latency!)
            for (const k of Object.keys(this.frontCurrent)) {
              const delta = this.frontTarget[k] - this.frontCurrent[k];
              this.frontCurrent[k] += delta * 0.24;
              this.frontVel[k] = delta * 3.5;
            }
          }
        } else {
          this.sideCurrent = this._createDefaultSidePose();
          this.sideVel = this._createZeroSideVel();
          this.sideFacingScale = 1;
          this.turnPhase = 0;
          if (spec) {
            // Since worker is already upright at cross-over, treat DA4 smoothly as static settle
            const cleanSpec = (spec.mode === 'standup') ? { ...spec, mode: 'static' } : spec;
            this._commitPoseTargetForCurrentView(cleanSpec, false);
            // Pre-seed 22% into target side pose at cross-over for instant visual responsiveness
            for (const k of Object.keys(PostureVisualizer.SIDE_SPRINGS)) {
              const delta = this.sideTarget[k] - this.sideCurrent[k];
              this.sideCurrent[k] += delta * 0.22;
              this.sideVel[k] = delta * 3.2;
            }
            this._applyGroundedLegKinematics(this.sideCurrent);
          }
        }

        this._applyAccentAndLabels(nextPosture, nextView);
        vt.phase = 'in';
        vt.progress = 0;
        vt.scaleX = MIN_SCALE;
        vt.opacity = 0.38;
      }
    } else if (vt.phase === 'in') {
      vt.progress = Math.min(1, vt.progress + dt / vt.durationIn);
      // Exact 3D orthogonal turntable projection: continuous speed out of 90° edge, zero-jerk settle at 1.0
      vt.scaleX = MIN_SCALE + (1 - MIN_SCALE) * Math.sin(vt.progress * Math.PI * 0.5);
      vt.opacity = vt.progress < 0.28 ? (0.38 + (vt.progress / 0.28) * 0.62) : 1;

      if (vt.progress >= 1) {
        vt.active = false;
        vt.phase = 'idle';
        vt.scaleX = 1;
        vt.opacity = 1;
        vt.pendingSpec = null;
      }
    }
  }

  _stepAnimation(dt) {
    if (this.renderedView === 'side') {
      const cur = this.sideCurrent;

      if (this.animMode === 'walk') {
        const smoothFactor = 1 - Math.exp(-12.5 * dt);
        this.walkPhase += dt * 7.2;
        const p = this.walkPhase;
        const s = Math.sin(p);
        const c = Math.cos(p);
        const bob = Math.abs(s) * 5.5;

        const fThigh = -26 * s;
        const fShin = Math.max(0, 34 * c) + 6;
        const fFoot = -fThigh - fShin + 8 * s;

        const bThigh = 26 * s;
        const bShin = Math.max(0, -34 * c) + 6;
        const bFoot = -bThigh - bShin - 8 * s;

        const desired = {
          footX: 280,
          shinTiltDeg: 4,
          thighBackDeg: 6,
          hipX: 280,
          hipY: 226 - bob,
          lowerTorso: 4.5 + 1.4 * Math.sin(2 * p),
          upperTorso: 3.5 + 1.2 * Math.sin(2 * p - 0.35),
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

        for (const k of Object.keys(cur)) {
          cur[k] += (desired[k] - cur[k]) * smoothFactor;
        }
        this.sideVel = this._createZeroSideVel();
      } else if (this.animMode === 'standup' && this.standupStart) {
        // Dedicated DA4 biomechanical stand-up curve (snappy response on frame 1 + natural soft top settle)
        this.standupElapsed = Math.min(this.standupDuration, this.standupElapsed + dt);
        const u = this.standupDuration > 0 ? (this.standupElapsed / this.standupDuration) : 1;
        const e = 0.65 * (1 - Math.pow(1 - u, 2.5)) + 0.35 * (u * u * (3 - 2 * u));
        const eLeg = Math.pow(e, 0.88);
        const eUpper = Math.pow(e, 1.06);
        const weightShift = Math.sin(Math.PI * Math.pow(u, 0.85)) * 11 * this.standupDepthRatio;

        const s0 = this.standupStart;
        const s1 = this.sideTarget;
        const lerp = (a, b, t) => a + (b - a) * t;

        cur.footX = lerp(s0.footX, s1.footX, e);
        cur.shinTiltDeg = lerp(s0.shinTiltDeg, s1.shinTiltDeg, eLeg);
        cur.thighBackDeg = lerp(s0.thighBackDeg, s1.thighBackDeg, eLeg);
        cur.lowerTorso = lerp(s0.lowerTorso, s1.lowerTorso, e) + weightShift * 0.55;
        cur.upperTorso = lerp(s0.upperTorso, s1.upperTorso, eUpper) + weightShift * 0.45;
        cur.headAngle = lerp(s0.headAngle, s1.headAngle, e) - weightShift * 0.45;
        cur.fUpperArm = lerp(s0.fUpperArm, s1.fUpperArm, e) - weightShift * 0.85;
        cur.fForearm = lerp(s0.fForearm, s1.fForearm, e);
        cur.bUpperArm = lerp(s0.bUpperArm, s1.bUpperArm, e) - weightShift * 0.7;
        cur.bForearm = lerp(s0.bForearm, s1.bForearm, e);

        this._applyGroundedLegKinematics(cur);
      } else {
        // Organic Damped Spring-Physics solver per joint group (grounded kinematics every frame)
        const tgt = this.sideTarget;
        const vel = this.sideVel;
        const springs = PostureVisualizer.SIDE_SPRINGS;

        // Responsive spring pace for real-time hardware; brisk smooth pre-rise during view turn-out
        const speedMult = this.vt.active && this.vt.phase === 'out' ? 2.6 : 1.0;

        for (const k of Object.keys(springs)) {
          const [stiff, damp] = springs[k];
          const [nx, nv] = this._stepSpring(cur[k], vel[k], tgt[k], stiff * speedMult, damp * Math.sqrt(speedMult), dt);
          cur[k] = nx;
          vel[k] = nv;
        }

        this._applyGroundedLegKinematics(cur);
      }

      // 180° turn animation (DA1 / DA6)
      if (this.animMode === 'turn' && !this.vt.active) {
        this.turnPhase += dt * 2.1;
        const targetFlip = Math.cos(this.turnPhase);
        const clampedFlip = targetFlip >= 0 ? Math.max(0.22, targetFlip) : Math.min(-0.22, targetFlip);
        this.sideFacingScale += (clampedFlip - this.sideFacingScale) * (1 - Math.exp(-10 * dt));
      } else {
        this.turnPhase = 0;
        this.sideFacingScale += (1 - this.sideFacingScale) * (1 - Math.exp(-14 * dt));
      }
    } else {
      // Front-view Damped Spring-Physics solver with natural staggered follow-through
      const cur = this.frontCurrent;
      const tgt = this.frontTarget;
      const vel = this.frontVel;
      const springs = PostureVisualizer.FRONT_SPRINGS;
      const speedMult = this.vt.active && this.vt.phase === 'out' ? 1.55 : 1.0;

      for (const k of Object.keys(springs)) {
        const [stiff, damp] = springs[k];
        const [nx, nv] = this._stepSpring(cur[k], vel[k], tgt[k], stiff * speedMult, damp * Math.sqrt(speedMult), dt);
        cur[k] = nx;
        vel[k] = nv;
      }
    }
  }

  _renderSvg() {
    const e = this.els;
    if (!e.rigSide) return;

    const t = this.elapsedTime;
    // Organic asymmetric breathing (smooth gentle inhale, slower relaxed exhale, ~3.8s period)
    const breathWave = Math.sin(t * 1.65 - 0.35 * Math.sin(t * 1.65)); // [-1, 1]
    const breath01 = 0.5 + 0.5 * breathWave;                            // [0, 1]
    // Non-repeating subtle weight micro-sway
    const microSway = 0.42 * Math.sin(t * 0.73) + 0.24 * Math.sin(t * 1.19 + 1.4);
    const pulse = 0.5 + 0.5 * Math.sin(t * 5.2);
    const accent = PostureVisualizer.ACCENT_COLORS[this.posture] || PostureVisualizer.ACCENT_COLORS.STANDING;

    // Blinking chest IMU LED
    const ledColor = (Math.sin(t * 6.0) > -0.2) ? '#10b981' : '#065f46';
    if (e.sImuLed) e.sImuLed.setAttribute('fill', ledColor);
    if (e.fImuLed) e.fImuLed.setAttribute('fill', ledColor);

    // Eye blinking visibility
    if (e.sEyeOpen && e.sEyeClosed) {
      e.sEyeOpen.style.display = this.isBlinking ? 'none' : '';
      e.sEyeClosed.style.display = this.isBlinking ? '' : 'none';
    }
    if (e.fEyesOpen && e.fEyesClosed) {
      e.fEyesOpen.style.display = this.isBlinking ? 'none' : '';
      e.fEyesClosed.style.display = this.isBlinking ? '' : 'none';
    }

    const vtScaleX = this.vt.scaleX;
    const vtOpacity = this.vt.opacity;

    // Smoothly fade protractor near 90° turntable edge so angle lines never pop
    if (e.protractor && this.showDetail) {
      const pOp = this.vt.active ? Math.max(0, Math.min(1, (vtScaleX - 0.35) / 0.65)) : 1;
      e.protractor.setAttribute('opacity', pOp.toFixed(3));
    }

    if (this.renderedView === 'side') {
      const s = this.sideCurrent;
      const isWalk = (this.animMode === 'walk');
      const isTurn = (this.animMode === 'turn' && !this.vt.active);

      const lowerA = s.lowerTorso + (isWalk ? 0 : microSway * 0.55);
      const upperA = s.upperTorso + (isWalk ? 0 : (-breathWave * 0.55 + microSway * 0.35));
      const chestLiftY = isWalk ? 0 : (-breath01 * 1.15);
      const shoulderLiftY = isWalk ? 0 : (-breath01 * 0.85);

      const combinedScaleX = this.sideFacingScale * vtScaleX;
      e.rigSide.style.opacity = vtOpacity.toFixed(3);
      e.sideFlip.setAttribute('transform', `translate(280, 0) scale(${combinedScaleX.toFixed(4)}, 1) translate(-280, 0)`);

      // Hip stays 100% locked to grounded leg kinematics (no robotic knee bobbing during idle breathing)
      e.sideHip.setAttribute('transform', `translate(${s.hipX.toFixed(2)}, ${s.hipY.toFixed(2)})`);

      // 2-Segment Spine + Back Arm Anchor synced to exact upper-torso chest
      e.sLowerTorso.setAttribute('transform', `rotate(${lowerA.toFixed(2)})`);
      e.sUpperTorso.setAttribute('transform', `translate(0, ${(-44 + chestLiftY).toFixed(2)}) rotate(${upperA.toFixed(2)})`);
      e.sBackArmLower.setAttribute('transform', `rotate(${lowerA.toFixed(2)})`);
      e.sBackArmUpper.setAttribute('transform', `translate(0, ${(-44 + chestLiftY).toFixed(2)}) rotate(${upperA.toFixed(2)})`);

      e.sHead.setAttribute('transform', `translate(2, -50) rotate(${(s.headAngle + breathWave * 0.35 - microSway * 0.4).toFixed(2)})`);

      e.sFThigh.setAttribute('transform', `translate(0, 0) rotate(${s.fThigh.toFixed(2)})`);
      e.sFShin.setAttribute('transform', `translate(0, 78) rotate(${s.fShin.toFixed(2)})`);
      e.sFFoot.setAttribute('transform', `translate(0, 76) rotate(${s.fFoot.toFixed(2)})`);

      const backLegOffsetX = isWalk ? 0 : 5;
      const backLegOffsetY = isWalk ? 0 : -2;
      e.sBThigh.setAttribute('transform', `translate(${backLegOffsetX}, ${backLegOffsetY}) rotate(${s.bThigh.toFixed(2)})`);
      e.sBShin.setAttribute('transform', `translate(0, 78) rotate(${s.bShin.toFixed(2)})`);
      e.sBFoot.setAttribute('transform', `translate(0, 76) rotate(${s.bFoot.toFixed(2)})`);

      // Natural scapular / shoulder gravity protraction when bending forward or arching back
      const totalBend = lowerA + upperA;
      const shoulderGlideX = Math.max(-1.8, Math.min(3.2, totalBend * 0.036));
      const shoulderGlideY = Math.max(0, totalBend * 0.018);

      // Render both side-view arms as seamless continuous skinned cloth meshes (zero robot shoulder/elbow hinges!)
      this._renderSideSkinnedArm(
        true,
        s.fUpperArm + breathWave * 0.7,
        s.fForearm - breathWave * 0.4,
        -2.5 + shoulderGlideX,
        -32 + shoulderLiftY + shoulderGlideY
      );
      this._renderSideSkinnedArm(
        false,
        s.bUpperArm - breathWave * 0.55,
        s.bForearm + breathWave * 0.3,
        3.2 + shoulderGlideX * 0.85,
        -32 + shoulderLiftY + shoulderGlideY
      );

      // Compute effective world spine vector from 2-segment spine for accurate shadow & protractor
      const G = PostureVisualizer.GEOM;
      const r1 = lowerA * Math.PI / 180;
      const r2 = (lowerA + upperA) * Math.PI / 180;
      const shDx = G.L_LOWER_TORSO * Math.sin(r1) + G.L_UPPER_TORSO * Math.sin(r2);
      const shDy = G.L_LOWER_TORSO * Math.cos(r1) + G.L_UPPER_TORSO * Math.cos(r2);
      const effectiveSpineDeg = Math.atan2(shDx, shDy) * 180 / Math.PI;

      // Dynamic floor shadow smoothly narrows & centers during turntable rotation
      if (e.shadow) {
        const rawCx = s.hipX + Math.sin(effectiveSpineDeg * Math.PI / 180) * 28;
        const shadowCx = 280 + (rawCx - 280) * vtScaleX;
        const baseRx = 52 + Math.abs(Math.sin(effectiveSpineDeg * Math.PI / 180)) * 22;
        const shadowRx = 34 + (baseRx - 34) * vtScaleX;
        e.shadow.setAttribute('cx', shadowCx.toFixed(1));
        e.shadow.setAttribute('rx', shadowRx.toFixed(1));
      }

      if (this.showDetail) {
        if (e.sLumbarGlow) {
          const r = accent.warn ? (10 + pulse * 5) : (8 + breath01 * 1.4);
          const op = accent.warn ? (0.28 + pulse * 0.25) : 0.2;
          e.sLumbarGlow.setAttribute('r', r.toFixed(1));
          e.sLumbarGlow.setAttribute('opacity', op.toFixed(2));
        }
        if (e.floorTicks) {
          const shift = isWalk ? -((t * 75) % 65) : 0;
          e.floorTicks.setAttribute('transform', `translate(${shift.toFixed(1)}, 0)`);
        }
        if (e.motionInd) e.motionInd.setAttribute('opacity', isWalk ? (0.45 + 0.35 * pulse).toFixed(2) : '0');
        if (e.turnInd) e.turnInd.setAttribute('opacity', isTurn ? (0.65 + 0.3 * pulse).toFixed(2) : '0');

        this._renderProtractor(s.hipX, s.hipY - 6, effectiveSpineDeg);
      }
    } else {
      // FRONT VIEW RENDER (Planted boots + ankle-pivoted leg sway + 2-segment C-curved spine)
      const f = this.frontCurrent;
      const legRad = f.legLean * Math.PI / 180;
      const legLen = 154;
      const hipX = 280 + legLen * Math.sin(legRad);
      const hipY = 376 - legLen * Math.cos(legRad);

      const lowerTilt = f.lowerTilt + microSway * 0.4;
      const upperTilt = f.upperTilt + microSway * 0.25;
      const chestLiftY = -breath01 * 1.15;
      const shoulderLiftY = -breath01 * 0.9;

      e.rigFront.style.opacity = vtOpacity.toFixed(3);
      if (e.frontFlip) {
        e.frontFlip.setAttribute('transform', `translate(280, 0) scale(${vtScaleX.toFixed(4)}, 1) translate(-280, 0)`);
      }

      if (e.fLLeg) e.fLLeg.setAttribute('transform', `translate(257, 376) rotate(${f.legLean.toFixed(2)})`);
      if (e.fRLeg) e.fRLeg.setAttribute('transform', `translate(303, 376) rotate(${f.legLean.toFixed(2)})`);

      e.frontRoot.setAttribute('transform', `translate(${hipX.toFixed(2)}, ${hipY.toFixed(2)}) rotate(${f.legLean.toFixed(2)})`);
      e.fLowerTorso.setAttribute('transform', `translate(0, -4) rotate(${lowerTilt.toFixed(2)})`);
      e.fUpperTorso.setAttribute('transform', `translate(0, ${(-42 + chestLiftY).toFixed(2)}) rotate(${upperTilt.toFixed(2)})`);
      e.fHead.setAttribute('transform', `translate(0, -52) rotate(${(f.headTilt - microSway * 0.35).toFixed(2)})`);

      // Subtle natural clavicle drop on the leaning side and gentle lift on the stretched side
      const totalLatTilt = lowerTilt + upperTilt;
      const lClavicleY = Math.max(-1.6, Math.min(1.8, -totalLatTilt * 0.065));
      const rClavicleY = -lClavicleY;

      // Render both front-view arms as seamless continuous skinned cloth meshes (zero robotic joints!)
      this._renderFrontSkinnedArm(-1, f.lUpperArm + breathWave * 0.65, f.lForearm - breathWave * 0.3, shoulderLiftY + lClavicleY);
      this._renderFrontSkinnedArm(+1, f.rUpperArm - breathWave * 0.65, f.rForearm + breathWave * 0.3, shoulderLiftY + rClavicleY);

      // Compute effective world lateral tilt from 2-segment spine
      const r1 = (f.legLean + lowerTilt) * Math.PI / 180;
      const r2 = (f.legLean + lowerTilt + upperTilt) * Math.PI / 180;
      const shDx = 42 * Math.sin(r1) + 52 * Math.sin(r2);
      const shDy = 42 * Math.cos(r1) + 52 * Math.cos(r2);
      const worldSpineTilt = Math.atan2(shDx, shDy) * 180 / Math.PI;

      if (e.shadow) {
        const cogShift = (hipX - 280) + Math.sin(worldSpineTilt * Math.PI / 180) * 18;
        const shadowCx = 280 + cogShift * vtScaleX;
        const baseRx = 58 + Math.abs(Math.sin(worldSpineTilt * Math.PI / 180)) * 12;
        const shadowRx = 34 + (baseRx - 34) * vtScaleX;
        e.shadow.setAttribute('cx', shadowCx.toFixed(1));
        e.shadow.setAttribute('rx', shadowRx.toFixed(1));
      }

      if (this.showDetail) {
        if (e.fLumbarGlow) {
          e.fLumbarGlow.setAttribute('r', (10 + pulse * 4).toFixed(1));
          e.fLumbarGlow.setAttribute('opacity', (0.25 + pulse * 0.22).toFixed(2));
        }
        if (e.floorTicks) e.floorTicks.setAttribute('transform', 'translate(0, 0)');
        if (e.motionInd) e.motionInd.setAttribute('opacity', '0');
        if (e.turnInd) e.turnInd.setAttribute('opacity', '0');

        this._renderProtractor(hipX, hipY - 4, worldSpineTilt);
      }
    }
  }

  /**
   * Procedurally skins a continuous, seamless side-view arm (front or back) from shoulder ->
   * upper arm -> smooth elbow -> tapered forearm -> wrist cuff & relaxed leather glove,
   * with a continuous collar-to-cuff royal blue workwear stripe.
   */
  _renderSideSkinnedArm(isFront, a1Deg, a2Deg, sx, sy) {
    const e = this.els;
    const fillEl = isFront ? e.sFSleeveFill : e.sBSleeveFill;
    if (!fillEl) return;

    const shadeEl = isFront ? e.sFSleeveShade : null;
    const blueEl = isFront ? e.sFSleeveBlue : e.sBSleeveBlue;
    const strokeEl = isFront ? e.sFSleeveStroke : e.sBSleeveStroke;
    const creaseEl = isFront ? e.sFSleeveCrease : null;
    const handEl = isFront ? e.sFHand : e.sBHand;

    const rad = Math.PI / 180;
    const a1 = a1Deg * rad;
    const a12 = (a1Deg + a2Deg) * rad;

    // Unit direction down arm & rear/outer normal (at a1=0: u=(0,1), n=(-1,0) rear, -n=(+1,0) front)
    const u1x = -Math.sin(a1), u1y = Math.cos(a1);
    const n1x = -Math.cos(a1), n1y = -Math.sin(a1);

    const u2x = -Math.sin(a12), u2y = Math.cos(a12);
    const n2x = -Math.cos(a12), n2y = -Math.sin(a12);

    // Smooth elbow bisector normal
    let nEx = n1x + n2x, nEy = n1y + n2y;
    const nELen = Math.hypot(nEx, nEy) || 1;
    nEx /= nELen;
    nEy /= nELen;

    const L1 = 44.0;
    const L2 = 34.0;
    const ex = sx + u1x * L1, ey = sy + u1y * L1;
    const wx = ex + u2x * L2, wy = ey + u2y * L2;

    const rSh = isFront ? 9.4 : 8.4;
    const wE = isFront ? 7.5 : 6.7;
    const wW = isFront ? 5.6 : 5.0;

    // Shoulder dome points (seamless inside jacket fabric)
    const shRearX = sx + n1x * rSh, shRearY = sy + n1y * rSh;
    const shFrontX = sx - n1x * rSh, shFrontY = sy - n1y * rSh;
    const shTopRearX = shRearX - u1x * (rSh * 1.15), shTopRearY = shRearY - u1y * (rSh * 1.15);
    const shTopFrontX = shFrontX - u1x * (rSh * 1.15), shTopFrontY = shFrontY - u1y * (rSh * 1.15);

    // Rear & front contour keypoints along elbow and wrist
    const eRearX = ex + nEx * wE, eRearY = ey + nEy * wE;
    const wRearX = wx + n2x * wW, wRearY = wy + n2y * wW;

    const wFrontX = wx - n2x * wW, wFrontY = wy - n2y * wW;
    const eFrontX = ex - nEx * (wE * 0.94), eFrontY = ey - nEy * (wE * 0.94);

    // Smooth armpit / deltoid stroke start points (no harsh ring across chest/shoulder!)
    const rearStartX = shRearX + u1x * 2.0, rearStartY = shRearY + u1y * 2.0;
    const armpitX = shFrontX + u1x * 11.5, armpitY = shFrontY + u1y * 11.5;

    // Cubic Bezier tangent handles for G1 continuity across elbow
    const uRC1x = rearStartX + u1x * 14, uRC1y = rearStartY + u1y * 14;
    const uRC2x = eRearX - u1x * 14, uRC2y = eRearY - u1y * 14;
    const fRC1x = eRearX + u2x * 11.5, fRC1y = eRearY + u2y * 11.5;
    const fRC2x = wRearX - u2x * 11.5, fRC2y = wRearY - u2y * 11.5;

    const fFC1x = wFrontX - u2x * 11.5, fFC1y = wFrontY - u2y * 11.5;
    const fFC2x = eFrontX + u2x * 11.5, fFC2y = eFrontY + u2y * 11.5;
    const uFC1x = eFrontX - u1x * 13.5, uFC1y = eFrontY - u1y * 13.5;
    const uFC2x = armpitX + u1x * 11.0, uFC2y = armpitY + u1y * 11.0;

    const f = (v) => v.toFixed(1);

    const rearCurve =
      `C ${f(uRC1x)} ${f(uRC1y)} ${f(uRC2x)} ${f(uRC2y)} ${f(eRearX)} ${f(eRearY)} ` +
      `C ${f(fRC1x)} ${f(fRC1y)} ${f(fRC2x)} ${f(fRC2y)} ${f(wRearX)} ${f(wRearY)}`;
    const frontCurve =
      `C ${f(fFC1x)} ${f(fFC1y)} ${f(fFC2x)} ${f(fFC2y)} ${f(eFrontX)} ${f(eFrontY)} ` +
      `C ${f(uFC1x)} ${f(uFC1y)} ${f(uFC2x)} ${f(uFC2y)} ${f(armpitX)} ${f(armpitY)}`;

    // 1. Continuous Sleeve Base Fill
    fillEl.setAttribute('d',
      `M ${f(shFrontX)} ${f(shFrontY)} ` +
      `C ${f(shTopFrontX)} ${f(shTopFrontY)} ${f(shTopRearX)} ${f(shTopRearY)} ${f(shRearX)} ${f(shRearY)} ` +
      `L ${f(rearStartX)} ${f(rearStartY)} ${rearCurve} ` +
      `L ${f(wFrontX)} ${f(wFrontY)} ${frontCurve} Z`
    );

    // 2. Soft Posterior Cloth Shading
    if (shadeEl) {
      const mRearEX = eRearX - nEx * 3.8, mRearEY = eRearY - nEy * 3.8;
      const mRearWX = wRearX - n2x * 2.8, mRearWY = wRearY - n2y * 2.8;
      const mRearSX = rearStartX - n1x * 4.2, mRearSY = rearStartY - n1y * 4.2;
      shadeEl.setAttribute('d',
        `M ${f(rearStartX)} ${f(rearStartY)} ${rearCurve} ` +
        `L ${f(mRearWX)} ${f(mRearWY)} ` +
        `Q ${f(mRearEX)} ${f(mRearEY)} ${f(mRearSX)} ${f(mRearSY)} Z`
      );
    }

    // 3. Continuous Royal Blue Workwear Stripe (starts seamlessly at collar on front arm -> shoulder -> elbow -> cuff!)
    if (blueEl) {
      const bStartX = sx + u1x * 6, bStartY = sy + u1y * 6;
      const bUC1x = bStartX + u1x * 13, bUC1y = bStartY + u1y * 13;
      const bUC2x = ex - u1x * 13, bUC2y = ey - u1y * 13;
      const bFC1x = ex + u2x * 11, bFC1y = ey + u2y * 11;
      const bFC2x = wx - u2x * 11, bFC2y = wy - u2y * 11;

      if (isFront) {
        // Connect smoothly from blue stand-up collar base (1.5, -45) over shoulder into sleeve centerline!
        blueEl.setAttribute('d',
          `M 1.5 -45 Q ${f(sx - 1.5)} ${f(sy - 5)} ${f(bStartX)} ${f(bStartY)} ` +
          `C ${f(bUC1x)} ${f(bUC1y)} ${f(bUC2x)} ${f(bUC2y)} ${f(ex)} ${f(ey)} ` +
          `C ${f(bFC1x)} ${f(bFC1y)} ${f(bFC2x)} ${f(bFC2y)} ${f(wx)} ${f(wy)}`
        );
      } else {
        blueEl.setAttribute('d',
          `M ${f(sx)} ${f(sy - 2)} L ${f(bStartX)} ${f(bStartY)} ` +
          `C ${f(bUC1x)} ${f(bUC1y)} ${f(bUC2x)} ${f(bUC2y)} ${f(ex)} ${f(ey)} ` +
          `C ${f(bFC1x)} ${f(bFC1y)} ${f(bFC2x)} ${f(bFC2y)} ${f(wx)} ${f(wy)}`
        );
      }
    }

    // 4. Clean Outer & Inner Contours (zero circular shoulder-socket strokes!)
    if (strokeEl) {
      strokeEl.setAttribute('d', `M ${f(rearStartX)} ${f(rearStartY)} ${rearCurve} M ${f(wFrontX)} ${f(wFrontY)} ${frontCurve}`);
    }

    // 5. Soft Tailoring Shoulder Seam + Armpit Tuck + Inner Elbow Fabric Crease
    if (creaseEl) {
      const shSeamMidX = sx - u1x * (rSh * 0.85), shSeamMidY = sy - u1y * (rSh * 0.85);
      const shSeam1X = sx + n1x * (rSh * 0.72) - u1x * 3.5, shSeam1Y = sy + n1y * (rSh * 0.72) - u1y * 3.5;
      const shSeam2X = sx - n1x * (rSh * 0.72) - u1x * 3.5, shSeam2Y = sy - n1y * (rSh * 0.72) - u1y * 3.5;

      const apMidX = armpitX + n1x * 3.0 - u1x * 2.0, apMidY = armpitY + n1y * 3.0 - u1y * 2.0;
      const apEndX = armpitX + n1x * 5.2 + u1x * 0.5, apEndY = armpitY + n1y * 5.2 + u1y * 0.5;

      const elMidX = ex - nEx * 1.4 + u2x * 1.6, elMidY = ey - nEy * 1.4 + u2y * 1.6;
      const elEndX = ex + nEx * 2.4 - u1x * 1.2, elEndY = ey + nEy * 2.4 - u1y * 1.2;

      creaseEl.setAttribute('d',
        `M ${f(shSeam1X)} ${f(shSeam1Y)} Q ${f(shSeamMidX)} ${f(shSeamMidY)} ${f(shSeam2X)} ${f(shSeam2Y)} ` +
        `M ${f(armpitX)} ${f(armpitY)} Q ${f(apMidX)} ${f(apMidY)} ${f(apEndX)} ${f(apEndY)} ` +
        `M ${f(eFrontX + nEx * 0.8)} ${f(eFrontY + nEy * 0.8)} Q ${f(elMidX)} ${f(elMidY)} ${f(elEndX)} ${f(elEndY)}`
      );
    }

    // 6. Anchor Cuff + Relaxed Gloved Hand seamlessly to exact wrist & forearm angle
    if (handEl) {
      handEl.setAttribute('transform', `translate(${f(wx)}, ${f(wy)}) rotate(${(a1Deg + a2Deg).toFixed(1)})`);
    }
  }

  /**
   * Procedurally skins a single continuous, seamless human sleeve from collar -> shoulder ->
   * upper arm -> elbow -> forearm -> wrist cuff & relaxed glove (eliminating rigid robot hinges).
   * @param {number} side -1 for viewer left arm, +1 for viewer right arm
   */
  _renderFrontSkinnedArm(side, a1Deg, a2Deg, yOff) {
    const e = this.els;
    const fillEl = side < 0 ? e.fLSleeveFill : e.fRSleeveFill;
    if (!fillEl) return;

    const shadeEl = side < 0 ? e.fLSleeveShade : e.fRSleeveShade;
    const blueEl = side < 0 ? e.fLSleeveBlue : e.fRSleeveBlue;
    const strokeEl = side < 0 ? e.fLSleeveStroke : e.fRSleeveStroke;
    const creaseEl = side < 0 ? e.fLSleeveCrease : e.fRSleeveCrease;
    const handEl = side < 0 ? e.fLHand : e.fRHand;
    const patchEl = side > 0 ? e.fRPatch : null;

    const s = side;
    const rad = Math.PI / 180;
    const a1 = a1Deg * rad;
    const a12 = (a1Deg + a2Deg) * rad;

    // Unit direction along upper arm & forearm (SVG: down=(0,1), positive rotate=clockwise)
    const u1x = -Math.sin(a1), u1y = Math.cos(a1);
    const n1x = s * Math.cos(a1), n1y = s * Math.sin(a1);

    const u2x = -Math.sin(a12), u2y = Math.cos(a12);
    const n2x = s * Math.cos(a12), n2y = s * Math.sin(a12);

    // Smooth elbow bisector normal (prevents pinching at inner elbow & kinks at outer elbow)
    let nEx = n1x + n2x, nEy = n1y + n2y;
    const nELen = Math.hypot(nEx, nEy) || 1;
    nEx /= nELen;
    nEy /= nELen;

    // Anatomical anchors in #pv-f-upper-torso local coordinates
    const cx = s * 13.2, cy = -45.4;                // Collar-shoulder seam start
    const sx = s * 31.2, sy = -30.5 + yOff;         // Shoulder joint center
    const ax = s * 26.5, ay = -18.5;                // Ribcage armpit anchor

    const L1 = 43.0; // Shoulder -> elbow
    const L2 = 34.0; // Elbow -> wrist cuff top
    const ex = sx + u1x * L1, ey = sy + u1y * L1;
    const wx = ex + u2x * L2, wy = ey + u2y * L2;

    // Outer silhouette keypoints (continuous human deltoid -> sleeve -> elbow -> wrist)
    const dOutX = sx + n1x * 9.4 + u1x * 4.5;
    const dOutY = sy + n1y * 9.4 + u1y * 4.5;
    const eOutX = ex + nEx * 8.2;
    const eOutY = ey + nEy * 8.2;
    const wOutX = wx + n2x * 5.6;
    const wOutY = wy + n2y * 5.6;

    // Inner silhouette keypoints (wrist -> inner elbow -> armpit webbing)
    const wInX = wx - n2x * 5.6;
    const wInY = wy - n2y * 5.6;
    const eInX = ex - nEx * 6.8;
    const eInY = ey - nEy * 6.8;

    // Smooth tangent handles for G1 continuity across shoulder & elbow
    const shC1x = s * 22.5, shC1y = -44.6 + yOff * 0.25;
    const shC2x = s * 34.2 + n1x * 4.5, shC2y = -39.5 + yOff * 0.75 + n1y * 2.5;

    const uOutC1x = dOutX + u1x * 13.5, uOutC1y = dOutY + u1y * 13.5;
    const uOutC2x = eOutX - u1x * 13.5, uOutC2y = eOutY - u1y * 13.5;

    const fOutC1x = eOutX + u2x * 11.5, fOutC1y = eOutY + u2y * 11.5;
    const fOutC2x = wOutX - u2x * 11.5, fOutC2y = wOutY - u2y * 11.5;

    const fInC1x = wInX - u2x * 11.5, fInC1y = wInY - u2y * 11.5;
    const fInC2x = eInX + u2x * 11.5, fInC2y = eInY + u2y * 11.5;

    const uInC1x = eInX - u1x * 14.5, uInC1y = eInY - u1y * 14.5;
    const uInC2x = ax + u1x * 10.5 + s * 1.4, uInC2y = ay + u1y * 10.5;

    const f = (v) => v.toFixed(1);

    // 1. Seamless Sleeve Base Fill (blends invisibly into torso interior)
    const outerCurves =
      `C ${f(shC1x)} ${f(shC1y)} ${f(shC2x)} ${f(shC2y)} ${f(dOutX)} ${f(dOutY)} ` +
      `C ${f(uOutC1x)} ${f(uOutC1y)} ${f(uOutC2x)} ${f(uOutC2y)} ${f(eOutX)} ${f(eOutY)} ` +
      `C ${f(fOutC1x)} ${f(fOutC1y)} ${f(fOutC2x)} ${f(fOutC2y)} ${f(wOutX)} ${f(wOutY)}`;

    const innerCurves =
      `C ${f(fInC1x)} ${f(fInC1y)} ${f(fInC2x)} ${f(fInC2y)} ${f(eInX)} ${f(eInY)} ` +
      `C ${f(uInC1x)} ${f(uInC1y)} ${f(uInC2x)} ${f(uInC2y)} ${f(ax)} ${f(ay)}`;

    fillEl.setAttribute('d', `M ${f(cx)} ${f(cy)} ${outerCurves} L ${f(wInX)} ${f(wInY)} ${innerCurves} L ${f(s * 12)} -24 Z`);

    // 2. Soft Cloth Inner-Edge Shading for Cylindrical Fabric Volume
    if (shadeEl) {
      const shMidEx = eInX + nEx * 3.8, shMidEy = eInY + nEy * 3.8;
      const shMidWx = wInX + n2x * 2.8, shMidWy = wInY + n2y * 2.8;
      const shMidAx = ax + s * 3.2, shMidAy = ay - 2.0;
      shadeEl.setAttribute('d',
        `M ${f(wInX)} ${f(wInY)} ${innerCurves} ` +
        `L ${f(shMidAx)} ${f(shMidAy)} ` +
        `Q ${f(shMidEx)} ${f(shMidEy)} ${f(shMidWx)} ${f(shMidWy)} Z`
      );
    }

    // 3. Single Unbroken Royal-Blue Workwear Stripe from Collar -> Shoulder -> Elbow -> Wrist Cuff!
    if (blueEl) {
      const bCx = s * 11.2, bCy = -42.2;
      const bDx = dOutX - n1x * 3.9, bDy = dOutY - n1y * 3.9;
      const bEx = eOutX - nEx * 3.6, bEy = eOutY - nEy * 3.6;
      const bWx = wOutX - n2x * 2.7, bWy = wOutY - n2y * 2.7;

      const bShC1x = s * 19.8, bShC1y = -41.4 + yOff * 0.25;
      const bShC2x = shC2x - n1x * 3.9, bShC2y = shC2y - n1y * 3.9;
      const bUC1x = bDx + u1x * 13.0, bUC1y = bDy + u1y * 13.0;
      const bUC2x = bEx - u1x * 13.0, bUC2y = bEy - u1y * 13.0;
      const bFC1x = bEx + u2x * 11.2, bFC1y = bEy + u2y * 11.2;
      const bFC2x = bWx - u2x * 11.2, bFC2y = bWy - u2y * 11.2;

      blueEl.setAttribute('d',
        `M ${f(cx)} ${f(cy)} ${outerCurves} ` +
        `L ${f(bWx)} ${f(bWy)} ` +
        `C ${f(bFC2x)} ${f(bFC2y)} ${f(bFC1x)} ${f(bFC1y)} ${f(bEx)} ${f(bEy)} ` +
        `C ${f(bUC2x)} ${f(bUC2y)} ${f(bUC1x)} ${f(bUC1y)} ${f(bDx)} ${f(bDy)} ` +
        `C ${f(bShC2x)} ${f(bShC2y)} ${f(bShC1x)} ${f(bShC1y)} ${f(bCx)} ${f(bCy)} Z`
      );
    }

    // 4. Crisp Continuous Sleeve Outlines (zero crossing armpit lines, zero shoulder-socket arcs!)
    if (strokeEl) {
      strokeEl.setAttribute('d', `M ${f(cx)} ${f(cy)} ${outerCurves} M ${f(wInX)} ${f(wInY)} ${innerCurves}`);
    }

    // 5. Delicate Natural Cloth Folds at Armpit & Inner Elbow
    if (creaseEl) {
      const elCreaseEndX = ex + nEx * 2.8 - u1x * 1.4;
      const elCreaseEndY = ey + nEy * 2.8 - u1y * 1.4;
      const elCreaseMidX = ex - nEx * 1.2 + u2x * 1.8;
      const elCreaseMidY = ey - nEy * 1.2 + u2y * 1.8;
      creaseEl.setAttribute('d',
        `M ${f(ax)} ${f(ay)} Q ${f(ax - s * 3.0)} ${f(ay - 2.6)} ${f(ax - s * 4.8)} ${f(ay - 0.8)} ` +
        `M ${f(eInX + nEx * 0.6)} ${f(eInY + nEy * 0.6)} Q ${f(elCreaseMidX)} ${f(elCreaseMidY)} ${f(elCreaseEndX)} ${f(elCreaseEndY)}`
      );
    }

    // 6. Position NuCare Sleeve Patch cleanly on viewer-right upper sleeve
    if (patchEl) {
      const px = sx + u1x * 15.5 + n1x * 4.6;
      const py = sy + u1y * 15.5 + n1y * 4.6;
      patchEl.setAttribute('transform', `translate(${f(px)}, ${f(py)}) rotate(${a1Deg.toFixed(1)})`);
    }

    // 7. Anchor Wrist Cuff + Relaxed Leather Work Glove seamlessly to exact wrist center & forearm tangent
    if (handEl) {
      handEl.setAttribute('transform', `translate(${f(wx)}, ${f(wy)}) rotate(${(a1Deg + a2Deg).toFixed(1)})`);
    }
  }

  _renderProtractor(cx, cy, angleDeg) {
    const e = this.els;
    const rad = angleDeg * Math.PI / 180;
    const r = 72;
    const lineLen = 120;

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
      e.angleVal.textContent = `${displayDeg > 0 && this.renderedView === 'front' ? '+' : ''}${displayDeg}°`;
    }

    if (absAngle < 3) {
      e.angleSector.setAttribute('d', '');
      e.angleArc.setAttribute('d', '');
      e.arcBadge.setAttribute('transform', `translate(${(cx + 48).toFixed(1)}, ${(cy - 92).toFixed(1)})`);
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
