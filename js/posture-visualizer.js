/**
 * PostureVisualizer — Real-time 60fps 2D SVG Skeletal Animation Engine
 * High-detail NuCare safety worker technical illustration rig with cel-shading,
 * anatomical silhouettes, seamless joint caps, grounded kinematics, live
 * biomechanical angle arcs, and smooth Side/Front view transitions.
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
    this.standupStart = null;
    this.standupElapsed = 0;
    this.standupDuration = 0.75;
    this.standupDepthRatio = 0;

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
      FLOOR_Y: 396,
      CENTER_X: 280,
      ANKLE_H: 20,
      L_SHIN: 76,
      L_THIGH: 78,
      L_TORSO: 96,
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
    return this._computeGroundedSidePose({
      footX: 280,
      shinTiltDeg: 2,
      thighBackDeg: 2,
      torsoAngle: 0,
      headAngle: 0,
      fUpperArm: 4,
      fForearm: -6,
      bUpperArm: -4,
      bForearm: -4
    });
  }

  _createDefaultFrontPose() {
    return {
      legLean: 0,
      torsoTilt: 0,
      headTilt: 0,
      lUpperArm: 6,
      lForearm: -4,
      rUpperArm: -6,
      rForearm: 4
    };
  }

  /**
   * Recomputes hipX, hipY, and hierarchical leg angles from grounded parameters
   * (footX, shinTiltDeg, thighBackDeg) so boot soles stay 100% locked flat on FLOOR_Y.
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

    // SVG rotate() is clockwise (+). For a limb drawn downward (0 -> +L along +Y):
    // Thigh goes from hip -> knee: dx = +L_THIGH*sin(thighBackDeg), so rotate = -thighBackDeg.
    // Shin goes from knee -> ankle: dx = -L_SHIN*sin(shinTiltDeg), so world angle = +shinTiltDeg.
    // Relative shin rotation inside thigh group = shinTiltDeg + thighBackDeg.
    pose.fThigh = -pose.thighBackDeg;
    pose.fShin = pose.shinTiltDeg + pose.thighBackDeg;
    pose.fFoot = -pose.shinTiltDeg; // keeps boot sole dead flat on floor

    pose.bThigh = pose.fThigh;
    pose.bShin = pose.fShin;
    pose.bFoot = pose.fFoot;
    return pose;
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
    bForearm = -4
  }) {
    const pose = {
      footX,
      shinTiltDeg,
      thighBackDeg,
      hipX: 280,
      hipY: 222,
      torsoAngle,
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

  // ================= POSE DEFINITIONS FOR ALL SUPPORTED ACTIONS ================= //

  _getTargetPose(postureKey, actionCode) {
    const act = (actionCode || postureKey || 'STANDING').toUpperCase().replace(/[-\s]+/g, '_');

    // Front-view lateral tilt actions (distributed C-curve: planted boots + subtle leg/pelvis sway + smooth lumbar bend + natural arm drape)
    if (postureKey === 'LEAN_LEFT' || act === 'LEAN_LEFT' || act === 'LEAN_BACK_LEFT') {
      return {
        view: 'front',
        mode: 'static',
        front: {
          legLean: -4.5,
          torsoTilt: -22.5,
          headTilt: -4.5,
          lUpperArm: 26,
          lForearm: -4,
          rUpperArm: -5,
          rForearm: 18
        }
      };
    }

    if (postureKey === 'LEAN_RIGHT' || act === 'LEAN_RIGHT' || act === 'LEAN_BACK_RIGHT') {
      return {
        view: 'front',
        mode: 'static',
        front: {
          legLean: 4.5,
          torsoTilt: 22.5,
          headTilt: 4.5,
          lUpperArm: 5,
          lForearm: -18,
          rUpperArm: -26,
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
          footX: 266,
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
          footX: 274,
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
          footX: 286,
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
          footX: 286,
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
    const isStandUp = (act === 'DA4');
    return {
      view: 'side',
      mode: isTurn ? 'turn' : (isStandUp ? 'standup' : 'static'),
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

            <!-- Safety Hard Hat Rich Glossy Gradient -->
            <linearGradient id="pv-helmet-grad" x1="0.15" y1="0" x2="0.85" y2="1">
              <stop offset="0%" stop-color="#fde047"/>
              <stop offset="48%" stop-color="#f5c518"/>
              <stop offset="85%" stop-color="#e3a808"/>
              <stop offset="100%" stop-color="#c98d04"/>
            </linearGradient>

            <!-- Uniform Light Cool-Gray Cel Gradient (Front/Primary) -->
            <linearGradient id="pv-suit-grad" x1="0" y1="0" x2="1" y2="0.35">
              <stop offset="0%" stop-color="#c3cbd6"/>
              <stop offset="35%" stop-color="#d5dce5"/>
              <stop offset="100%" stop-color="#e3e8ef"/>
            </linearGradient>

            <!-- Uniform Front-View Vertical-Lit Gradient -->
            <linearGradient id="pv-suit-front-grad" x1="0" y1="0" x2="0.9" y2="0.9">
              <stop offset="0%" stop-color="#e2e7ee"/>
              <stop offset="55%" stop-color="#d1d8e2"/>
              <stop offset="100%" stop-color="#bec7d4"/>
            </linearGradient>

            <!-- Back Limb Darker Shade for 2.5D Depth -->
            <linearGradient id="pv-back-limb" x1="0" y1="0" x2="1" y2="0.6">
              <stop offset="0%" stop-color="#aeb7c5"/>
              <stop offset="100%" stop-color="#c2cad6"/>
            </linearGradient>

            <!-- Royal Workwear Blue Accent Gradient -->
            <linearGradient id="pv-blue-trim" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stop-color="#3f79c4"/>
              <stop offset="55%" stop-color="#2e62a6"/>
              <stop offset="100%" stop-color="#234d85"/>
            </linearGradient>

            <!-- Back-Limb Muted Royal Blue -->
            <linearGradient id="pv-blue-back" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stop-color="#2c5d9e"/>
              <stop offset="100%" stop-color="#1e4273"/>
            </linearGradient>

            <!-- Warm Natural Skin Gradient -->
            <linearGradient id="pv-skin-grad" x1="0.2" y1="0" x2="0.9" y2="1">
              <stop offset="0%" stop-color="#ebb998"/>
              <stop offset="55%" stop-color="#dfa37e"/>
              <stop offset="100%" stop-color="#c98964"/>
            </linearGradient>

            <!-- Leather Safety Glove Gradient -->
            <linearGradient id="pv-glove-grad" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stop-color="#e5ba6a"/>
              <stop offset="55%" stop-color="#d4a14c"/>
              <stop offset="100%" stop-color="#b58333"/>
            </linearGradient>

            <!-- Back Leather Glove (Darker) -->
            <linearGradient id="pv-glove-back" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stop-color="#c99a4c"/>
              <stop offset="100%" stop-color="#9e7129"/>
            </linearGradient>

            <!-- Safety Knee Pad Dark Slate Gradient -->
            <linearGradient id="pv-kneepad-grad" x1="0" y1="0" x2="1" y2="0.8">
              <stop offset="0%" stop-color="#555c67"/>
              <stop offset="55%" stop-color="#69717d"/>
              <stop offset="100%" stop-color="#4e5560"/>
            </linearGradient>

            <!-- Charcoal Safety Boot Upper Gradient -->
            <linearGradient id="pv-boot-grad" x1="0" y1="0" x2="0.6" y2="1">
              <stop offset="0%" stop-color="#4c5057"/>
              <stop offset="50%" stop-color="#383b41"/>
              <stop offset="100%" stop-color="#292b30"/>
            </linearGradient>

            <!-- High-Vis Lime Reflective Strip Gradient -->
            <linearGradient id="pv-lime-grad" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stop-color="#d9f99d"/>
              <stop offset="45%" stop-color="#b4f23b"/>
              <stop offset="100%" stop-color="#8fd11e"/>
            </linearGradient>

            <!-- Ground Contact Shadow Radial Gradient -->
            <radialGradient id="pv-shadow-grad" cx="50%" cy="50%" r="50%">
              <stop offset="0%" stop-color="#0f172a" stop-opacity="0.22"/>
              <stop offset="65%" stop-color="#0f172a" stop-opacity="0.09"/>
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
            <!-- Vertical Reference Axis -->
            <line id="pv-ref-line" x1="280" y1="222" x2="280" y2="100" stroke="#94a3b8" stroke-width="1.5" stroke-dasharray="5 5"/>
            <!-- Current Spine Vector Line -->
            <line id="pv-spine-line" x1="280" y1="222" x2="280" y2="112" stroke="#10b981" stroke-width="2" stroke-dasharray="4 3" opacity="0.78"/>
            <!-- Swept Angle Sector + Arc -->
            <path id="pv-angle-sector" d="" fill="rgba(16,185,129,0.14)"/>
            <path id="pv-angle-arc" d="" fill="none" stroke="#10b981" stroke-width="2.5" stroke-linecap="round"/>
            <!-- Floating Angle Badge -->
            <g id="pv-arc-badge" transform="translate(324, 152)">
              <rect x="-24" y="-12" width="48" height="22" rx="11" fill="#ffffff" stroke="#10b981" stroke-width="1.8"/>
              <text id="pv-arc-text" x="0" y="3" text-anchor="middle" font-family="JetBrains Mono, monospace" font-size="11.5" font-weight="700" fill="#059669">0°</text>
            </g>
            <!-- Motion Waves Indicator (shown for ADJUST) -->
            <g id="pv-motion-indicator" opacity="0">
              <path id="pv-motion-wave-1" d="M 186 196 Q 170 214 186 232" fill="none" stroke="#6366f1" stroke-width="2.2" stroke-linecap="round"/>
              <path id="pv-motion-wave-2" d="M 171 188 Q 152 214 171 240" fill="none" stroke="#6366f1" stroke-width="1.8" stroke-linecap="round" opacity="0.6"/>
            </g>
            <!-- 180 Turn Indicator (shown for DA1/DA6) -->
            <g id="pv-turn-indicator" opacity="0" transform="translate(280, 50)">
              <path d="M -32 8 A 34 11 0 1 1 32 8" fill="none" stroke="#0891b2" stroke-width="2.2" stroke-linecap="round" stroke-dasharray="5 3"/>
              <polygon points="34,11 26,3 24,13" fill="#0891b2"/>
              <text x="0" y="-6" text-anchor="middle" font-family="JetBrains Mono, monospace" font-size="10.5" font-weight="700" fill="#0891b2">180° TURN</text>
            </g>
          </g>

          <!-- ==================== SIDE-VIEW NUCARE WORKER RIG ==================== -->
          <g id="pv-rig-side" class="pv-rig pv-rig-visible" stroke-linecap="round" stroke-linejoin="round">
            <g id="pv-side-flip" transform="translate(280, 0) scale(1, 1) translate(-280, 0)">
              <g id="pv-side-hip" transform="translate(280, 222)">

                <!-- 1. BACK ARM (behind torso & legs, synced to torso tilt) -->
                <g id="pv-s-torso-backarm-anchor" transform="rotate(0)">
                  <g id="pv-s-b-upperarm" transform="translate(3, -76) rotate(-4)">
                    <!-- Seamless Upper Arm Sleeve -->
                    <path d="M -9 0 C -9 -8 9 -8 9 0 L 8.5 46 C 8.5 52 -8 52 -8 46 Z" fill="url(#pv-back-limb)"/>
                    <!-- Outer Side Strokes Only (no joint cutoff lines) -->
                    <path d="M -9 0 L -8 46 M 9 0 L 8.5 46" fill="none" stroke="#23272e" stroke-width="1.45"/>
                    <!-- Blue Outer Stripe -->
                    <path d="M -2.5 -4 L 2 -4 L 2 46 L -2 46 Z" fill="url(#pv-blue-back)" opacity="0.82"/>
                    <!-- Back Forearm + Glove -->
                    <g id="pv-s-b-forearm" transform="translate(0, 46) rotate(-4)">
                      <!-- Seamless Elbow Cap & Tapered Forearm -->
                      <path d="M -8 0 C -8 -7 8.5 -7 8.5 0 L 6.5 33 L -6.5 33 Z" fill="url(#pv-back-limb)"/>
                      <path d="M -8 0 L -6.5 33 M 8.5 0 L 6.5 33" fill="none" stroke="#23272e" stroke-width="1.45"/>
                      <path d="M -2 0 L 1.8 0 L 1.4 33 L -1.5 33 Z" fill="url(#pv-blue-back)" opacity="0.78"/>
                      <!-- Blue Wrist Cuff -->
                      <path d="M -7 32 L 7 32 L 6.6 38.5 L -6.6 38.5 Z" fill="url(#pv-blue-back)" stroke="#23272e" stroke-width="1.4"/>
                      <!-- Sculpted Back Leather Glove -->
                      <path d="M -6.8 38.5 L 6.8 38.5 L 8.2 44.5 C 9.4 48.5 10.6 52 9.4 54 C 8.2 55 6.8 53.5 6 51.5 L 5.6 58.5 C 5.5 60.8 3.6 61.5 2.4 60 L 2 54.5 L 1.4 60.8 C 1.2 62.6 -1 62.8 -1.8 61 L -2 55 L -2.8 60 C -3.2 61.6 -5.2 61.4 -5.6 59.5 L -6.2 52.5 L -7.6 46 Z" fill="url(#pv-glove-back)" stroke="#23272e" stroke-width="1.4"/>
                      <path d="M -5.8 43 Q 0 44.5 6.2 43" fill="none" stroke="#6e4d1b" stroke-width="0.9" opacity="0.7"/>
                    </g>
                  </g>
                </g>

                <!-- 2. BACK LEG (2.5D depth behind front leg) -->
                <g id="pv-s-b-thigh" transform="translate(5, -3) rotate(-2)">
                  <!-- Organic Back Thigh Fill (open-joint seamless silhouette) -->
                  <path d="M -16 -3 C -17 -14 14 -14 14 -2 L 11.5 78 C 11 86 -10.5 86 -10.5 78 C -12.5 54 -17 26 -16 -3 Z" fill="url(#pv-back-limb)"/>
                  <path d="M -16 -3 C -17 26 -12.5 54 -10.5 78 M 14 -2 L 11.5 78" fill="none" stroke="#23272e" stroke-width="1.5"/>
                  <!-- Back Shin + Boot -->
                  <g id="pv-s-b-shin" transform="translate(0, 78) rotate(4)">
                    <!-- Seamless Knee + Tapered Calf Fill -->
                    <path d="M -10.5 0 C -10.5 -9 11.5 -9 11.5 0 L 9.5 76 L -9.5 76 C -11.5 52 -13 28 -10.5 0 Z" fill="url(#pv-back-limb)"/>
                    <!-- Back Knee Pad -->
                    <path d="M -1.5 -5 C 4 -5 9 -3 11.5 0 L 11 22 C 6.5 25 1 25 -2.5 22 C -3 13 -2.5 4 -1.5 -5 Z" fill="#4f5661" stroke="#23272e" stroke-width="1.2" opacity="0.92"/>
                    <!-- Outer Shin Contour -->
                    <path d="M -10.5 0 C -13 28 -11.5 52 -9.5 76 M 11.5 0 L 9.5 76" fill="none" stroke="#23272e" stroke-width="1.5"/>
                    <!-- Dual High-Vis Lime Reflective Ankle Bands -->
                    <path d="M -11.2 35 L 10.6 35 L 10.4 40.5 L -11 40.5 Z" fill="#9cd62e" stroke="#23272e" stroke-width="1"/>
                    <path d="M -10.9 44 L 10.3 44 L 10.1 49.5 L -10.7 49.5 Z" fill="#9cd62e" stroke="#23272e" stroke-width="1"/>
                    <!-- Trouser Hem Edge -->
                    <path d="M -10.2 74 C -5 77 4 77 10.2 74" fill="none" stroke="#23272e" stroke-width="1.5"/>
                    <!-- Back Safety Boot (sole flat at y = +20) -->
                    <g id="pv-s-b-foot" transform="translate(0, 76) rotate(-2)">
                      <path d="M -9.5 -2 L 9 -2 L 15 5.5 L 27.5 8.8 C 31 9.8 32 13.8 29.5 16.5 L -10.5 16.5 C -12.5 16 -12.5 11.5 -11.5 6.5 Z" fill="#32353b" stroke="#1e2228" stroke-width="1.5"/>
                      <!-- Laces -->
                      <path d="M 8 1.5 L 12 3.2 M 10.5 4.2 L 14.5 5.8 M 13 6.5 L 17 7.8" fill="none" stroke="#181a1f" stroke-width="1.3"/>
                      <!-- Orange Welt Trim -->
                      <path d="M -11.2 15.8 L 30.2 15.8" fill="none" stroke="#b35329" stroke-width="2"/>
                      <!-- Lugged Sole -->
                      <path d="M -11.5 16.5 L 30.5 16.5 C 30.5 18.8 28.5 20 25 20 L 5 20 L 2 18.8 L -3 18.8 L -4.5 20 L -10.5 20 C -11.5 20 -12 18.5 -11.5 16.5 Z" fill="#1f2126" stroke="#14161a" stroke-width="1.3"/>
                    </g>
                  </g>
                </g>

                <!-- Pelvis / Seat Bridge (eliminates hip seam gap during 45°/90° bends) -->
                <ellipse cx="-2" cy="-2" rx="19.5" ry="16.5" fill="url(#pv-suit-grad)"/>
                <path d="M -21 -4 C -22 6 -18 14 -11 16" fill="none" stroke="#23272e" stroke-width="1.5"/>

                <!-- 3. FRONT LEG (detailed NuCare work trousers + knee pad + safety boot) -->
                <g id="pv-s-f-thigh" transform="translate(0, 0) rotate(-2)">
                  <!-- Sculpted Thigh Silhouette (fuller athletic glute & quadriceps curve) -->
                  <path d="M -20 -4 C -20 -16 17 -16 17 -2 C 17.5 22 15.8 52 13 78 C 12.2 87 -11.5 87 -11.5 78 C -14.5 55 -22.5 24 -20 -4 Z" fill="url(#pv-suit-grad)"/>
                  <!-- Back Cel-Shadow on Thigh -->
                  <path d="M -20 -4 C -22.5 24 -14.5 55 -11.5 78 L -5 78 C -7.5 53 -14 24 -12 -4 Z" fill="#b3bcc9" opacity="0.55"/>
                  <!-- Front Hip Pocket Seam & Fly Fold -->
                  <path d="M 13 -1 C 10.5 7 5 12 -1.5 14" fill="none" stroke="#475569" stroke-width="1.15" opacity="0.8"/>
                  <path d="M -7 14 Q -2.5 22 -3.5 30" fill="none" stroke="#7c8798" stroke-width="1" opacity="0.65"/>
                  <!-- Outer Thigh Strokes Only -->
                  <path d="M -20 -4 C -22.5 24 -14.5 55 -11.5 78 M 17 -2 C 17.5 22 15.8 52 13 78" fill="none" stroke="#23272e" stroke-width="1.6"/>
                  <!-- Side Cargo Pocket with Royal Blue Flap & Vertical Accent -->
                  <g transform="translate(-12, 22)">
                    <path d="M 0 3 L 18 3 C 19.5 3 20.5 4.5 20.5 6 L 19.5 26 C 19.5 28 18 29 16 29 L 2 29 C 0.5 29 -0.5 28 -0.5 26.5 Z" fill="#d5dce5" stroke="#23272e" stroke-width="1.35"/>
                    <!-- Blue Vertical Trim -->
                    <path d="M 16.8 7 L 20 7 L 19.2 26.5 C 19.2 28 18 28.8 16.5 28.8 Z" fill="url(#pv-blue-trim)"/>
                    <!-- Pocket Flap (Royal Blue) -->
                    <path d="M -0.8 0.5 C -0.8 -1 0.5 -1.5 2 -1.5 L 18.5 -1.5 C 20 -1.5 21 -0.5 21 1 L 21 8.5 C 21 9.5 20 10 18.5 10 L 1 10 C -0.2 10 -0.8 9.2 -0.8 8 Z" fill="url(#pv-blue-trim)" stroke="#23272e" stroke-width="1.35"/>
                    <path d="M 2 2 L 18 2" fill="none" stroke="#6aa0e6" stroke-width="0.9" opacity="0.65"/>
                  </g>

                  <!-- Front Shin + Knee Pad + Boot -->
                  <g id="pv-s-f-shin" transform="translate(0, 78) rotate(4)">
                    <!-- Seamless Knee Overlap & Natural Calf Taper -->
                    <path d="M -11 0 C -11 -10 12 -10 12 0 C 12 25 11.2 52 10.2 76 L -10.5 76 C -12.5 52 -14.2 26 -11 0 Z" fill="url(#pv-suit-grad)"/>
                    <!-- Back Calf Cel-Shadow -->
                    <path d="M -11 0 C -14.2 26 -12.5 52 -10.5 76 L -4.5 76 C -6.5 52 -7.8 26 -5.5 0 Z" fill="#b3bcc9" opacity="0.55"/>
                    <!-- Ergonomic Dark Slate Knee Pad (wraps smoothly over joint) -->
                    <path d="M -3 -7 C 3.5 -7 9.5 -4.5 12.2 0 L 11.8 24 C 7 27.5 0.5 27.5 -3.5 24 C -4.2 14 -3.8 3 -3 -7 Z" fill="url(#pv-kneepad-grad)" stroke="#23272e" stroke-width="1.35"/>
                    <!-- Knee Pad Center Seam Highlight -->
                    <path d="M 4.5 -5.5 C 5.8 5 5.5 15 4.2 25.5" fill="none" stroke="#3c424b" stroke-width="1.1" opacity="0.7"/>
                    <path d="M 7.5 -2 C 8.5 6 8.3 14 7.5 22" fill="none" stroke="#8b94a3" stroke-width="0.9" opacity="0.55"/>
                    <!-- Outer Shin Strokes -->
                    <path d="M -11 0 C -14.2 26 -12.5 52 -10.5 76 M 12 0 C 12 25 11.2 52 10.2 76" fill="none" stroke="#23272e" stroke-width="1.6"/>
                    <!-- Dual High-Vis Lime Reflective Bands -->
                    <path d="M -12.2 35 L 11.5 35 L 11.3 40.8 L -11.9 40.8 Z" fill="url(#pv-lime-grad)" stroke="#23272e" stroke-width="1.1"/>
                    <path d="M -11.7 44.2 L 11.1 44.2 L 10.9 50 L -11.4 50 Z" fill="url(#pv-lime-grad)" stroke="#23272e" stroke-width="1.1"/>
                    <!-- Soft Trouser Hem Creases at Ankle -->
                    <path d="M -8 66 Q -2 69 4 66 M -6 71 Q 1 73.5 7 70.5" fill="none" stroke="#64748b" stroke-width="1" opacity="0.7"/>
                    <path d="M -11 75 C -5 78 5 78 10.8 75" fill="none" stroke="#23272e" stroke-width="1.6"/>

                    <!-- Front Charcoal Safety Work Boot (flat sole at y = +20) -->
                    <g id="pv-s-f-foot" transform="translate(0, 76) rotate(-2)">
                      <!-- Boot Upper Body -->
                      <path d="M -10 -2 L 9.5 -2 L 15.5 5.5 L 28.5 8.8 C 32.5 9.8 33.5 14 30.8 16.5 L -11 16.5 C -13.2 16 -13.2 11 -12 6 Z" fill="url(#pv-boot-grad)" stroke="#1a1d22" stroke-width="1.6"/>
                      <!-- Heel Counter & Ankle Collar Seam -->
                      <path d="M -11.8 7.5 C -6 7.5 -2 10.5 -1 15.5" fill="none" stroke="#5b6069" stroke-width="1.1" opacity="0.75"/>
                      <path d="M 15.5 6 C 18.5 9 19.5 12 19 15.5" fill="none" stroke="#5b6069" stroke-width="1.1" opacity="0.7"/>
                      <!-- Subtle Toe Highlight -->
                      <path d="M 21 9.5 Q 27 10.5 29.5 12.8" fill="none" stroke="#6b717c" stroke-width="1.2" opacity="0.6"/>
                      <!-- Criss-Cross Boot Laces -->
                      <path d="M 8 0.8 L 12.2 2.8 M 10.2 3.4 L 14.5 5.4 M 12.8 6 L 17.2 7.6" fill="none" stroke="#181a1f" stroke-width="1.5"/>
                      <circle cx="8" cy="0.8" r="0.9" fill="#94a3b8"/>
                      <circle cx="10.2" cy="3.4" r="0.9" fill="#94a3b8"/>
                      <circle cx="12.8" cy="6" r="0.9" fill="#94a3b8"/>
                      <!-- Terracotta-Orange Welt Stripe -->
                      <path d="M -12 15.8 L 31.6 15.8" fill="none" stroke="#d16434" stroke-width="2.2"/>
                      <!-- Rugged Treaded Outsole (bottom edge = +20) -->
                      <path d="M -12.2 16.5 L 31.8 16.5 C 31.8 18.8 29.8 20 26 20 L 6 20 L 3 18.7 L -2.5 18.7 L -4.5 20 L -11 20 C -12.2 20 -12.8 18.5 -12.2 16.5 Z" fill="#202227" stroke="#14161a" stroke-width="1.4"/>
                      <!-- Sole Lug Notches -->
                      <path d="M 10 19.5 L 12 19.5 M 16 19.5 L 18 19.5 M 22 19.5 L 24 19.5" fill="none" stroke="#3f434a" stroke-width="1.2"/>
                    </g>
                  </g>
                </g>

                <!-- 4. TORSO + CHEST DOSIMETER + HEAD + FRONT ARM -->
                <g id="pv-s-torso" transform="rotate(0)">
                  <!-- Sculpted Jacket Silhouette (athletic chest & upper back volume) -->
                  <path d="M -20 1 C -23 -20 -25 -52 -21 -76 C -19 -87 -9 -92 2 -92 C 13 -92 19 -85 22 -72 C 26 -53 25 -24 20 1 Q 0 5 -20 1 Z" fill="url(#pv-suit-grad)" stroke="#23272e" stroke-width="1.6"/>
                  <!-- Subtle Cel-Shading along Back & Lower Torso -->
                  <path d="M -20 1 C -23 -20 -25 -52 -21 -76 C -19 -86 -13 -90 -7 -91 C -13 -68 -15 -32 -12 1 Z" fill="#aeb7c5" opacity="0.5"/>
                  <!-- Natural Fabric Crease Lines -->
                  <path d="M -16 -26 Q -5 -22 4 -26 M -13 -52 Q -2 -48 7 -50" fill="none" stroke="#7d8796" stroke-width="1" opacity="0.65"/>

                  <!-- Royal Blue Front Zipper Placket -->
                  <path d="M 14.5 -86 C 20 -74 23.5 -52 22.5 -24 L 20.5 -6 L 16.5 -6 C 17.5 -28 18 -55 12.5 -85 Z" fill="url(#pv-blue-trim)"/>
                  <path d="M 16.5 -6 C 17.5 -28 18 -55 12.5 -85" fill="none" stroke="#23272e" stroke-width="1.2"/>

                  <!-- Royal Blue Waistband (gently curved hem for smooth bending) -->
                  <path d="M -21 -8.5 Q 0 -6.5 21.5 -8.5 C 21.8 -4.2 21.4 -1.2 20.5 1 Q 0 3.5 -20 1 C -21 -1.2 -21.5 -4.2 -21 -8.5 Z" fill="url(#pv-blue-trim)" stroke="#23272e" stroke-width="1.5"/>
                  <path d="M -18 -5 Q 0 -3.5 18 -5" fill="none" stroke="#6aa0e6" stroke-width="0.85" opacity="0.5"/>

                  <!-- Royal Blue Stand-Up Collar -->
                  <path d="M -12.5 -88 L 13 -86 L 11 -98 C 5 -100 -4 -100 -11 -98 Z" fill="url(#pv-blue-trim)" stroke="#23272e" stroke-width="1.5"/>
                  <path d="M -9.5 -94.8 Q 1 -96.8 9.5 -94.8" fill="none" stroke="#6aa0e6" stroke-width="0.9" opacity="0.6"/>

                  <!-- Chest Flap Pocket + Blue Trim Bar -->
                  <g transform="translate(4, -67)">
                    <path d="M -1 0 L 14.5 0" fill="none" stroke="url(#pv-blue-trim)" stroke-width="2.6"/>
                    <path d="M 0 1 L 13.5 1 L 12.6 15.5 C 12.4 17 11.2 18 9.2 18 L 3.2 18 C 1.2 18 0.2 17 0 15.5 Z" fill="#dde3ec" stroke="#23272e" stroke-width="1.25"/>
                    <!-- Pointed Pocket Flap -->
                    <path d="M 0 1 L 13.5 1 L 13 5.5 L 6.8 8.2 L 0.4 5.5 Z" fill="#cfd6e1" stroke="#23272e" stroke-width="1.2"/>
                    <circle cx="6.8" cy="5.2" r="1.1" fill="#475569"/>
                  </g>

                  <!-- Angled Lower Slash Pocket Trim (Royal Blue) -->
                  <path d="M 12.5 -35 L 16 -34 L 11.5 -19 L 8 -20 Z" fill="url(#pv-blue-trim)" stroke="#23272e" stroke-width="1.15"/>

                  <!-- Clipped Chest Radio / Radiation Dosimeter Unit -->
                  <g transform="translate(21.5, -67)">
                    <!-- Antenna -->
                    <path d="M 1.2 -15 L 3.4 -15 L 4.2 1 L 0.5 1 Z" fill="#272a30" stroke="#181a1f" stroke-width="1"/>
                    <!-- Radio Housing -->
                    <rect x="-1.5" y="0" width="9.5" height="20" rx="2.5" fill="#353a42" stroke="#181a1f" stroke-width="1.35"/>
                    <!-- Mini Screen & Speaker Detail -->
                    <rect x="0.5" y="3" width="5.5" height="5.5" rx="1" fill="#1e242c" stroke="#525a66" stroke-width="0.6"/>
                    <line x1="0.8" y1="12" x2="5.8" y2="12" stroke="#64748b" stroke-width="0.9"/>
                    <line x1="0.8" y1="14.5" x2="5.8" y2="14.5" stroke="#64748b" stroke-width="0.9"/>
                    <line x1="0.8" y1="17" x2="5.8" y2="17" stroke="#64748b" stroke-width="0.9"/>
                    <!-- Live Blinking IMU/Dosimeter LED -->
                    <circle id="pv-s-imu-led" cx="4.8" cy="4.8" r="1.45" fill="#10b981"/>
                  </g>

                  <!-- Lumbar Ergonomic Spine Stress Glow (Detail Mode) -->
                  <g class="pv-detail-el">
                    <circle id="pv-s-lumbar-glow" cx="0" cy="-6" r="10" fill="#10b981" opacity="0.28" filter="url(#pv-glow)"/>
                    <circle id="pv-s-lumbar-dot" cx="0" cy="-6" r="4" fill="#10b981" stroke="#ffffff" stroke-width="1.5"/>
                  </g>

                  <!-- SIDE-VIEW HEAD + SCULPTED PROFILE + YELLOW SAFETY HARD HAT -->
                  <g id="pv-s-head" transform="translate(2, -94) rotate(0)">
                    <!-- Neck with Jaw Shadow -->
                    <path d="M -8 2 L -8.5 -14 L 7.5 -12 L 8.5 2 Z" fill="url(#pv-skin-grad)" stroke="#23272e" stroke-width="1.5"/>
                    <path d="M -5.5 -12 C -2 -8 3 -7 7.5 -8.5 L 7.5 -12 Z" fill="#ba7b57" opacity="0.65"/>

                    <!-- Athletic Male Face Profile -->
                    <path d="M -11 -27 C -10 -37 8 -39 12.2 -30.5 L 12.5 -26.8 L 16.4 -21.2 C 17 -20.2 16.4 -19 14.4 -18.8 L 14 -17.5 C 15 -16.8 14.8 -15.6 13.7 -15.2 C 14.4 -14.4 14 -13.4 13.2 -13.1 L 13.6 -10.5 C 13.5 -7.5 10.5 -6.5 6.8 -7.2 L -2.5 -9.5 C -9.5 -11.5 -12.5 -18.5 -11 -27 Z" fill="url(#pv-skin-grad)" stroke="#23272e" stroke-width="1.55"/>
                    <!-- Subtle Facial Cel-Shading -->
                    <path d="M -3 -10 C 3 -9 8 -9.5 12 -10.5 C 10 -7.5 6 -7.2 2 -8 Z" fill="#c0805c" opacity="0.45"/>
                    <path d="M 11.8 -25.5 C 12.8 -23 13.8 -21.2 12.6 -19.8" fill="none" stroke="#b87854" stroke-width="0.9" opacity="0.7"/>

                    <!-- Crisp Profile Eye & Brow -->
                    <path d="M 7.5 -27.2 Q 10.8 -28.4 13.4 -26.8" fill="none" stroke="#362a23" stroke-width="1.65"/>
                    <path d="M 8.6 -24.2 Q 10.8 -25.4 12.6 -24" fill="#ffffff" stroke="#23272e" stroke-width="0.9"/>
                    <circle cx="11.4" cy="-24.1" r="1.25" fill="#1e2228"/>
                    <!-- Subtle Mouth Line -->
                    <path d="M 11.2 -15.4 Q 12.6 -15.2 13.8 -15.6" fill="none" stroke="#8f573b" stroke-width="1.05"/>

                    <!-- Layered Dark Brown Hair & Sideburn -->
                    <path d="M -12.5 -26 C -13.5 -19 -11.5 -12.5 -7.5 -9.5 L -3.5 -11 C -5 -14 -5.5 -18 -4 -21.5 L -1 -22.5 L 0 -27 C 2.5 -29.5 7 -30 11 -29.5 C 11 -35 -6 -37 -12.5 -26 Z" fill="#473931" stroke="#23272e" stroke-width="1.35"/>
                    <path d="M -11.5 -22 C -10 -17 -8 -14 -5.5 -12" fill="none" stroke="#2e241f" stroke-width="1.1" opacity="0.6"/>

                    <!-- Sculpted Ear -->
                    <path d="M -4.2 -23.5 C -6.5 -23 -6.8 -16.5 -3.6 -15.2 C -1.5 -14.5 -0.2 -16.5 -0.6 -19.5 C -0.8 -22 -2.2 -23.8 -4.2 -23.5 Z" fill="#dfa37e" stroke="#23272e" stroke-width="1.3"/>
                    <path d="M -4.2 -21.5 C -5 -19.5 -4.2 -17.5 -2.6 -17.5" fill="none" stroke="#a86d4d" stroke-width="1"/>

                    <!-- Helmet Suspension Harness Strap at Nape -->
                    <path d="M -13.8 -26 L -9.2 -26.5 C -9.8 -21 -11.2 -17.5 -13.2 -16 L -15 -18.5 C -13.5 -20.5 -13.2 -23 -13.8 -26 Z" fill="#929aa6" stroke="#23272e" stroke-width="1.2"/>

                    <!-- Sculpted Yellow Safety Hard Hat -->
                    <g>
                      <!-- Main Dome & Contoured Brim -->
                      <path d="M -17.5 -29.5 C -17.5 -46 -7 -54.5 5 -54 C 14.5 -53.5 19.5 -44 19.5 -32.2 L 26.8 -29.5 C 28 -28.8 27.5 -26.6 24.5 -26.6 L -16.8 -26.2 C -19.5 -26.2 -20 -28.5 -17.5 -29.5 Z" fill="url(#pv-helmet-grad)" stroke="#23272e" stroke-width="1.6"/>
                      <!-- Rear Shell Cel-Shadow -->
                      <path d="M -17 -29.5 C -17 -44 -8 -52 2 -53.2 C -6 -48 -10 -39 -10 -29.5 Z" fill="#c98d04" opacity="0.38"/>
                      <!-- Molded Top Crown Rib -->
                      <path d="M -8 -51.5 C 0 -54.5 9 -52 14.5 -41.5 L 11.5 -39.5 C 7 -48.5 -0.5 -50.5 -7.5 -48.5 Z" fill="#fef08a" opacity="0.72" stroke="#c98d04" stroke-width="0.9"/>
                      <!-- Brim Groove & Side Slot Tabs -->
                      <path d="M -17.5 -29.2 L 20 -29.8" fill="none" stroke="#b57c04" stroke-width="1.35"/>
                      <path d="M -11 -29.5 L -11 -33.5 L -6 -33.5 L -6 -29.5 M 4 -29.6 L 4 -33.6 L 10 -33.6 L 10 -29.6" fill="none" stroke="#a16c03" stroke-width="1.15" opacity="0.85"/>
                      <!-- Glossy Specular Highlight -->
                      <path d="M -4 -47 C 2 -49 8 -47 12 -41" fill="none" stroke="#fef9c3" stroke-width="1.8" opacity="0.85"/>
                    </g>
                  </g>

                  <!-- FRONT ARM (seamless shoulder + elbow + royal blue stripe + sculpted glove) -->
                  <g id="pv-s-f-upperarm" transform="translate(-2, -76) rotate(4)">
                    <!-- Seamless Deltoid Shoulder & Upper Arm Sleeve -->
                    <path d="M -10.5 0 C -10.5 -10 10.5 -10 10.5 0 L 9.2 46 C 9.2 53 -9 53 -9 46 Z" fill="url(#pv-suit-grad)"/>
                    <!-- Subtle Back Cel-Shadow -->
                    <path d="M -10.5 0 L -9 46 L -4.5 46 L -5.5 0 Z" fill="#b3bcc9" opacity="0.5"/>
                    <!-- Royal Blue Outer Sleeve Racing Stripe -->
                    <path d="M -3.2 -7.5 C -1 -8 1.5 -8 3.2 -7.5 L 2.8 46 L -2.6 46 Z" fill="url(#pv-blue-trim)"/>
                    <path d="M -3.2 -7.5 L -2.6 46 M 3.2 -7.5 L 2.8 46" fill="none" stroke="#23272e" stroke-width="0.95" opacity="0.75"/>
                    <!-- Outer Sleeve Outline + Natural Shoulder Seam Arc -->
                    <path d="M -10.5 0 C -10.5 -9.5 10.5 -9.5 10.5 0 M -10.5 0 L -9 46 M 10.5 0 L 9.2 46" fill="none" stroke="#23272e" stroke-width="1.55"/>
                    <!-- Fabric Crease near Elbow -->
                    <path d="M -7 38 Q 0 41 6.5 38" fill="none" stroke="#7d8796" stroke-width="0.95" opacity="0.65"/>

                    <!-- Front Forearm + Cuff + Articulated Work Glove -->
                    <g id="pv-s-f-forearm" transform="translate(0, 46) rotate(-6)">
                      <!-- Seamless Elbow Cap & Tapered Forearm -->
                      <path d="M -9 0 C -9 -7.5 9.2 -7.5 9.2 0 L 7.4 33.5 L -7.4 33.5 Z" fill="url(#pv-suit-grad)"/>
                      <path d="M -9 0 L -7.4 33.5 L -3.5 33.5 L -4.5 0 Z" fill="#b3bcc9" opacity="0.48"/>
                      <!-- Continuous Royal Blue Stripe -->
                      <path d="M -2.6 -1 L 2.8 -1 L 2.2 33.5 L -2.2 33.5 Z" fill="url(#pv-blue-trim)"/>
                      <path d="M -2.6 0 L -2.2 33.5 M 2.8 0 L 2.2 33.5" fill="none" stroke="#23272e" stroke-width="0.95" opacity="0.75"/>
                      <!-- Outer Forearm Outline (open at elbow for seamless bend!) -->
                      <path d="M -9 0 L -7.4 33.5 M 9.2 0 L 7.4 33.5" fill="none" stroke="#23272e" stroke-width="1.55"/>
                      <!-- Royal Blue Elastic Wrist Cuff -->
                      <path d="M -7.8 33 L 7.8 33 L 7.4 39.5 L -7.4 39.5 Z" fill="url(#pv-blue-trim)" stroke="#23272e" stroke-width="1.45"/>

                      <!-- Sculpted Tan Leather Protective Work Glove -->
                      <g>
                        <path d="M -8 39.5 L 8 39.5 L 9.2 45 C 10.8 49.5 12.2 53.5 10.8 55.6 C 9.4 56.8 7.8 55 6.8 52.8 L 6.4 60.5 C 6.2 63 4 63.5 2.7 61.8 L 2.2 55.5 L 1.6 62.6 C 1.3 64.8 -1.2 65 -2 62.8 L -2.3 56.2 L -3.1 61.8 C -3.6 63.6 -5.8 63.4 -6.3 61.2 L -6.8 53.5 L -8.6 46.5 Z" fill="url(#pv-glove-grad)" stroke="#23272e" stroke-width="1.5"/>
                        <!-- Leather Shading & Wrist Gather Lines -->
                        <path d="M -7.2 44.5 Q 0 46.2 7.5 44.5" fill="none" stroke="#855c1d" stroke-width="1.1" opacity="0.8"/>
                        <path d="M -6.5 49 Q 0 50.5 6.5 49" fill="none" stroke="#9e7029" stroke-width="0.9" opacity="0.65"/>
                        <!-- Finger Separator Lines -->
                        <path d="M 2.3 53.5 L 2.2 58.5 M -2.2 54 L -2.3 59.5" fill="none" stroke="#785219" stroke-width="1.15"/>
                      </g>
                    </g>
                  </g>
                </g>

              </g>
            </g>
          </g>

          <!-- ==================== FRONT-VIEW NUCARE WORKER RIG (LEAN LEFT / RIGHT) ==================== -->
          <g id="pv-rig-front" class="pv-rig pv-rig-hidden" stroke-linecap="round" stroke-linejoin="round">

            <!-- 1. ANKLE-PIVOTED LEGS (boots stay 100% planted on floor while hips sway smoothly) -->
            <g id="pv-f-legs">
              <!-- Left Leg (pivoted at left ankle (257, 376), extends upward 154px to hip y=222) -->
              <g id="pv-f-l-leg" transform="translate(257, 376) rotate(0)">
                <path d="M -5 -156 L 21 -156 L 17 -78 L 11 0 L -11 0 C -13 -34 -12 -66 -10 -80 C -11 -110 -9 -136 -5 -156 Z" fill="url(#pv-suit-front-grad)" stroke="#23272e" stroke-width="1.6"/>
                <!-- Left Leg Cel-Shadow -->
                <path d="M -5 -156 L 1 -156 C -1 -128 -2 -100 -2 -78 L -4 0 L -11 0 C -13 -34 -12 -66 -10 -80 C -11 -110 -9 -136 -5 -156 Z" fill="#b3bcc9" opacity="0.45"/>
                <!-- Left Outer Cargo Pocket -->
                <path d="M -9.5 -134 L -14.5 -132 L -15 -108 C -15 -106 -13.5 -105 -11.5 -105 L -8 -105 Z" fill="#d5dce5" stroke="#23272e" stroke-width="1.35"/>
                <path d="M -9.5 -134 L -15 -132 L -15.3 -124.5 L -9 -124.5 Z" fill="url(#pv-blue-trim)" stroke="#23272e" stroke-width="1.3"/>
                <!-- Left Knee Pad Panel -->
                <path d="M -10.5 -90 L 16.5 -90 L 15 -58 L -11 -58 Z" fill="url(#pv-kneepad-grad)" stroke="#23272e" stroke-width="1.35"/>
                <!-- Left Dual Lime Reflective Bands -->
                <path d="M -11.2 -42 L 13.8 -42 L 13.4 -36.5 L -11.1 -36.5 Z" fill="url(#pv-lime-grad)" stroke="#23272e" stroke-width="1.1"/>
                <path d="M -11.1 -33 L 13.2 -33 L 12.8 -27.5 L -11 -27.5 Z" fill="url(#pv-lime-grad)" stroke="#23272e" stroke-width="1.1"/>
                <!-- Left Trouser Ankle Folds -->
                <path d="M -8 -9 Q 0 -6 8 -9 M -6 -4 Q 1 -1.5 9 -4.5" fill="none" stroke="#64748b" stroke-width="1" opacity="0.7"/>
              </g>

              <!-- Right Leg (pivoted at right ankle (303, 376), extends upward 154px to hip y=222) -->
              <g id="pv-f-r-leg" transform="translate(303, 376) rotate(0)">
                <path d="M -21 -156 L 5 -156 C 9 -136 11 -110 10 -80 C 12 -66 13 -34 11 0 L -11 0 L -17 -78 Z" fill="url(#pv-suit-front-grad)" stroke="#23272e" stroke-width="1.6"/>
                <!-- Right Leg Cel-Shadow -->
                <path d="M -21 -156 L -14 -156 L -11 -78 L -6 0 L -11 0 L -17 -78 Z" fill="#b3bcc9" opacity="0.4"/>
                <!-- Right Outer Cargo Pocket -->
                <path d="M 9.5 -134 L 14.5 -132 L 15 -108 C 15 -106 13.5 -105 11.5 -105 L 8 -105 Z" fill="#d5dce5" stroke="#23272e" stroke-width="1.35"/>
                <path d="M 9.5 -134 L 15 -132 L 15.3 -124.5 L 9 -124.5 Z" fill="url(#pv-blue-trim)" stroke="#23272e" stroke-width="1.3"/>
                <!-- Right Knee Pad Panel -->
                <path d="M -16.5 -90 L 10.5 -90 L 11 -58 L -15 -58 Z" fill="url(#pv-kneepad-grad)" stroke="#23272e" stroke-width="1.35"/>
                <!-- Right Dual Lime Reflective Bands -->
                <path d="M -13.8 -42 L 11.2 -42 L 11.1 -36.5 L -13.4 -36.5 Z" fill="url(#pv-lime-grad)" stroke="#23272e" stroke-width="1.1"/>
                <path d="M -13.2 -33 L 11.1 -33 L 11 -27.5 L -12.8 -27.5 Z" fill="url(#pv-lime-grad)" stroke="#23272e" stroke-width="1.1"/>
                <!-- Right Trouser Ankle Folds -->
                <path d="M -8 -9 Q 0 -6 8 -9 M -9 -4.5 Q -1 -1.5 6 -4" fill="none" stroke="#64748b" stroke-width="1" opacity="0.7"/>
              </g>

              <!-- STATIONARY PLANTED CHARCOAL SAFETY BOOTS (soles locked flat on FLOOR_Y = 396) -->
              <g id="pv-f-boots">
                <!-- Left Boot at (257, 376) -> sole bottom at y=396 -->
                <g transform="translate(257, 376)">
                  <path d="M -11.5 -1.5 L 11 -1.5 L 12.2 12 C 12.6 15.5 8 17 -1 17 C -11.5 17 -17 15.5 -15.5 11.5 Z" fill="url(#pv-boot-grad)" stroke="#1a1d22" stroke-width="1.6"/>
                  <path d="M -5.5 2 L 3.5 5 M 3.5 2 L -5.5 5 M -6 6 L 4 9 M 4 6 L -6 9" fill="none" stroke="#181a1f" stroke-width="1.3"/>
                  <path d="M -15.5 16.2 L 11.8 16.2" fill="none" stroke="#d16434" stroke-width="2.1"/>
                  <path d="M -15.8 16.8 L 12 16.8 C 12 19 8.5 20 -1 20 C -11 20 -16 19 -15.8 16.8 Z" fill="#202227" stroke="#14161a" stroke-width="1.35"/>
                </g>
                <!-- Right Boot at (303, 376) -> sole bottom at y=396 -->
                <g transform="translate(303, 376)">
                  <path d="M -11 -1.5 L 11.5 -1.5 L 15.5 11.5 C 17 15.5 11.5 17 1 17 C -8 17 -12.6 15.5 -12.2 12 Z" fill="url(#pv-boot-grad)" stroke="#1a1d22" stroke-width="1.6"/>
                  <path d="M -3.5 2 L 5.5 5 M 5.5 2 L -3.5 5 M -4 6 L 6 9 M 6 6 L -4 9" fill="none" stroke="#181a1f" stroke-width="1.3"/>
                  <path d="M -11.8 16.2 L 15.5 16.2" fill="none" stroke="#d16434" stroke-width="2.1"/>
                  <path d="M -12 16.8 L 15.8 16.8 C 16 19 11 20 1 20 C -8.5 20 -12 19 -12 16.8 Z" fill="#202227" stroke="#14161a" stroke-width="1.35"/>
                </g>
              </g>
            </g>

            <!-- 2. PELVIS + LATERALLY ARTICULATED UPPER BODY (tracks exact top of ankle-pivoted legs) -->
            <g id="pv-front-root" transform="translate(280, 222) rotate(0)">
              <!-- Rounded Pelvis Waist Under-Bridge & Fly Seam -->
              <path d="M -29 8 C -30 -12 -18 -20 0 -20 C 18 -20 30 -12 29 8 Z" fill="url(#pv-suit-front-grad)"/>
              <path d="M -28 -4 L 28 -4 L 28 12 L 0 21 L -28 12 Z" fill="url(#pv-suit-front-grad)"/>
              <path d="M -28 -4 L -28 12 M 28 -4 L 28 12" fill="none" stroke="#23272e" stroke-width="1.6"/>
              <path d="M 0 -2 L 0 18 L 3.5 15.5" fill="none" stroke="#475569" stroke-width="1.2"/>
              <path d="M -26 2 Q -21 9 -15 12 M 26 2 Q 21 9 15 12" fill="none" stroke="#475569" stroke-width="1.15"/>

              <!-- LATERALLY ARTICULATED UPPER BODY -->
              <g id="pv-f-torso" transform="translate(0, -4) rotate(0)">
                <!-- Broad Athletic Jacket Body (smooth rounded shoulders + curved waist overlap) -->
                <path d="M -28 1 L -34 -74 C -34 -85 -18 -92 0 -92 C 18 -92 34 -85 34 -74 L 28 1 Q 0 6 -28 1 Z" fill="url(#pv-suit-front-grad)" stroke="#23272e" stroke-width="1.6"/>
                <!-- Subtle Side Cel-Shading -->
                <path d="M -28 1 L -34 -74 L -26 -74 L -21 1 Z" fill="#aeb7c5" opacity="0.45"/>
                <path d="M 28 1 L 34 -74 L 26 -74 L 21 1 Z" fill="#aeb7c5" opacity="0.35"/>
                <!-- Shoulder Yoke Accent Stripes (Royal Blue) -->
                <path d="M -33.5 -74 C -32 -83 -20 -90 -11 -91 L -10 -86 C -18 -85 -27 -79 -30 -72 Z" fill="url(#pv-blue-trim)"/>
                <path d="M 33.5 -74 C 32 -83 20 -90 11 -91 L 10 -86 C 18 -85 27 -79 30 -72 Z" fill="url(#pv-blue-trim)"/>

                <!-- Center Storm-Flap & Zipper Placket -->
                <path d="M -3.8 -88 L 3.8 -88 L 3.8 1 L -3.8 1 Z" fill="url(#pv-blue-trim)"/>
                <path d="M -3.8 -88 L -3.8 1 M 3.8 -88 L 3.8 1" fill="none" stroke="#23272e" stroke-width="1.15"/>
                <path d="M -1.4 -87 L 1.4 -87 L 1.4 -7 L -1.4 -7 Z" fill="#cfd6e1" opacity="0.9"/>

                <!-- Royal Blue Waistband (gently contoured curve) -->
                <path d="M -29 -8.5 Q 0 -6 29 -8.5 L 28.5 1.5 Q 0 5 -28.5 1.5 Z" fill="url(#pv-blue-trim)" stroke="#23272e" stroke-width="1.5"/>

                <!-- Stand-Up Blue Collar with Natural V-Neck Opening -->
                <path d="M -15 -88 C -15 -97 -11 -100 -6 -100 L 0 -88 L 6 -100 C 11 -100 15 -97 15 -88 L 12 -85 L 0 -84 L -12 -85 Z" fill="url(#pv-blue-trim)" stroke="#23272e" stroke-width="1.5"/>

                <!-- Right Chest Pocket (viewer left) -->
                <g transform="translate(-23.5, -64)">
                  <line x1="-2" y1="-1" x2="17.5" y2="-1" stroke="url(#pv-blue-trim)" stroke-width="2.6"/>
                  <path d="M 0 0 L 15.5 0 L 14.6 15 C 14.4 16.8 13.1 17.5 11.2 17.5 L 4.3 17.5 C 2.4 17.5 1.1 16.8 0.9 15 Z" fill="#e2e7ee" stroke="#23272e" stroke-width="1.2"/>
                  <path d="M 0 0 L 15.5 0 L 15 4.8 L 7.8 7.8 L 0.5 4.8 Z" fill="#d1d8e2" stroke="#23272e" stroke-width="1.15"/>
                  <circle cx="7.8" cy="4.6" r="1.05" fill="#475569"/>
                </g>

                <!-- Left Chest NuCare Brand Logo + Pocket + Clipped Radio/Dosimeter (viewer right) -->
                <g transform="translate(8, -64)">
                  <!-- NuCare Mini N Icon + Wordmark (positioned cleanly inside chest, never covered by sleeve) -->
                  <g transform="translate(-3.5, -14.5)">
                    <rect x="0" y="0" width="6.5" height="6.5" rx="1.2" fill="#ffffff" stroke="#94a3b8" stroke-width="0.6"/>
                    <path d="M 1.4 5.1 L 1.4 1.3 L 4.8 5.1 L 4.8 1.3" fill="none" stroke="#0295d6" stroke-width="1.15"/>
                    <path d="M 3.7 2.2 L 5.1 1.1" fill="none" stroke="#84cc16" stroke-width="1.15"/>
                    <text x="7.8" y="5.0" font-family="Plus Jakarta Sans, sans-serif" font-size="4.4" font-weight="800" fill="#475569" letter-spacing="0.05">NUCARE</text>
                  </g>
                  <line x1="-2" y1="-1" x2="17.5" y2="-1" stroke="url(#pv-blue-trim)" stroke-width="2.6"/>
                  <path d="M 0 0 L 15.5 0 L 14.6 15 C 14.4 16.8 13.1 17.5 11.2 17.5 L 4.3 17.5 C 2.4 17.5 1.1 16.8 0.9 15 Z" fill="#e2e7ee" stroke="#23272e" stroke-width="1.2"/>
                  <!-- Clipped Radio / Dosimeter -->
                  <g transform="translate(2.5, -1)">
                    <path d="M 1.5 -9 L 3.3 -9 L 3.8 1 L 1 1 Z" fill="#272a30" stroke="#181a1f" stroke-width="0.9"/>
                    <rect x="0" y="0" width="10.5" height="17" rx="2.5" fill="#353a42" stroke="#181a1f" stroke-width="1.3"/>
                    <rect x="2" y="2.8" width="6.5" height="4.5" rx="0.9" fill="#1e242c" stroke="#525a66" stroke-width="0.5"/>
                    <circle cx="3.3" cy="10.5" r="0.8" fill="#64748b"/>
                    <circle cx="5.3" cy="10.5" r="0.8" fill="#64748b"/>
                    <circle cx="7.3" cy="10.5" r="0.8" fill="#64748b"/>
                    <circle cx="4.3" cy="13" r="0.8" fill="#64748b"/>
                    <circle cx="6.3" cy="13" r="0.8" fill="#64748b"/>
                    <circle id="pv-f-imu-led" cx="7" cy="4.4" r="1.4" fill="#10b981"/>
                  </g>
                </g>

                <!-- Angled Lower Slash Pockets -->
                <path d="M -21 -34 L -17.8 -33 L -13.5 -19 L -16.8 -20 Z" fill="url(#pv-blue-trim)" stroke="#23272e" stroke-width="1.1"/>
                <path d="M 21 -34 L 17.8 -33 L 13.5 -19 L 16.8 -20 Z" fill="url(#pv-blue-trim)" stroke="#23272e" stroke-width="1.1"/>

                <!-- Subtle Jacket Creases -->
                <path d="M -22 -14 Q -14 -16 -7 -13 M 22 -14 Q 14 -16 7 -13" fill="none" stroke="#7d8796" stroke-width="0.95" opacity="0.6"/>

                <!-- Lumbar Lateral Flexion Glow (Detail Mode) -->
                <g class="pv-detail-el">
                  <circle id="pv-f-lumbar-glow" cx="0" cy="-4" r="11" fill="#a855f7" opacity="0.28" filter="url(#pv-glow)"/>
                  <circle id="pv-f-lumbar-dot" cx="0" cy="-4" r="4" fill="#a855f7" stroke="#ffffff" stroke-width="1.5"/>
                </g>

                <!-- LEFT ARM (viewer left — tucked seamless shoulder cap & elbow + leather glove) -->
                <g id="pv-f-l-upperarm" transform="translate(-33, -74) rotate(6)">
                  <path d="M -9.2 0 C -9.2 -9.5 9.2 -9.5 9.2 0 L 8.2 46 C 8.2 52 -8.2 52 -8.2 46 Z" fill="url(#pv-suit-front-grad)"/>
                  <!-- Outer Royal Blue Stripe -->
                  <path d="M -9.2 0 C -9.2 -4.5 -6.8 -8 -4.2 -8.5 L -3.8 46 L -8.2 46 Z" fill="url(#pv-blue-trim)"/>
                  <!-- Outer Shoulder Cap + Side Strokes Only (no inner armpit cutoff line!) -->
                  <path d="M -9.2 0 C -9.2 -8.5 -1 -9.5 4.5 -7 M -9.2 0 L -8.2 46 M 9.2 2 L 8.2 46" fill="none" stroke="#23272e" stroke-width="1.55"/>
                  <g id="pv-f-l-forearm" transform="translate(0, 46) rotate(-4)">
                    <path d="M -8.2 0 C -8.2 -7 8.2 -7 8.2 0 L 6.6 33.5 L -6.6 33.5 Z" fill="url(#pv-suit-front-grad)"/>
                    <path d="M -8.2 0 L -3.8 0 L -3.3 33.5 L -6.6 33.5 Z" fill="url(#pv-blue-trim)"/>
                    <path d="M -8.2 0 L -6.6 33.5 M 8.2 0 L 6.6 33.5" fill="none" stroke="#23272e" stroke-width="1.55"/>
                    <path d="M -7.1 33 L 7.1 33 L 6.7 39.2 L -6.7 39.2 Z" fill="url(#pv-blue-trim)" stroke="#23272e" stroke-width="1.4"/>
                    <!-- Left Leather Work Glove (thumb on inner right side) -->
                    <path d="M -7.2 39.2 L 7.2 39.2 L 8.2 45.5 C 9.6 49.5 11 53 9.6 55 C 8.3 56 6.8 54.5 5.8 52 L 5.4 59.5 C 5.2 61.8 3.2 62.2 2.1 60.5 L 1.7 54.8 L 1.1 61.8 C 0.8 63.8 -1.4 64 -2.2 61.8 L -2.5 55.5 L -3.3 60.8 C -3.8 62.5 -5.8 62.2 -6.2 60 L -6.8 52.5 L -8 45.5 Z" fill="url(#pv-glove-grad)" stroke="#23272e" stroke-width="1.45"/>
                    <path d="M -6.3 44.5 Q 0 46 6.6 44.5" fill="none" stroke="#855c1d" stroke-width="1"/>
                  </g>
                </g>

                <!-- RIGHT ARM (viewer right — tucked seamless shoulder + NuCare Sleeve Patch!) -->
                <g id="pv-f-r-upperarm" transform="translate(33, -74) rotate(-6)">
                  <path d="M -9.2 0 C -9.2 -9.5 9.2 -9.5 9.2 0 L 8.2 46 C 8.2 52 -8.2 52 -8.2 46 Z" fill="url(#pv-suit-front-grad)"/>
                  <!-- Outer Royal Blue Stripe -->
                  <path d="M 9.2 0 C 9.2 -4.5 6.8 -8 4.2 -8.5 L 3.8 46 L 8.2 46 Z" fill="url(#pv-blue-trim)"/>
                  <!-- Outer Shoulder Cap + Side Strokes Only -->
                  <path d="M 9.2 0 C 9.2 -8.5 1 -9.5 -4.5 -7 M -9.2 2 L -8.2 46 M 9.2 0 L 8.2 46" fill="none" stroke="#23272e" stroke-width="1.55"/>
                  <!-- NuCare Shoulder Patch (matches reference lean_left/lean_right!) -->
                  <g transform="translate(2.5, 12)">
                    <path d="M -3.5 -5 L 5.5 -5 L 5.5 4 L 1 7.5 L -3.5 4 Z" fill="#ffffff" stroke="#475569" stroke-width="0.9"/>
                    <path d="M -1.4 2.8 L -1.4 -2.4 L 3.4 2.8 L 3.4 -2.4" fill="none" stroke="#0295d6" stroke-width="1.25"/>
                    <path d="M 2 -1.2 L 3.8 -2.6" fill="none" stroke="#84cc16" stroke-width="1.25"/>
                  </g>
                  <g id="pv-f-r-forearm" transform="translate(0, 46) rotate(4)">
                    <path d="M -8.2 0 C -8.2 -7 8.2 -7 8.2 0 L 6.6 33.5 L -6.6 33.5 Z" fill="url(#pv-suit-front-grad)"/>
                    <path d="M 8.2 0 L 3.8 0 L 3.3 33.5 L 6.6 33.5 Z" fill="url(#pv-blue-trim)"/>
                    <path d="M -8.2 0 L -6.6 33.5 M 8.2 0 L 6.6 33.5" fill="none" stroke="#23272e" stroke-width="1.55"/>
                    <path d="M -7.1 33 L 7.1 33 L 6.7 39.2 L -6.7 39.2 Z" fill="url(#pv-blue-trim)" stroke="#23272e" stroke-width="1.4"/>
                    <!-- Right Leather Work Glove (mirrored: thumb on inner left side) -->
                    <path d="M 7.2 39.2 L -7.2 39.2 L -8.2 45.5 C -9.6 49.5 -11 53 -9.6 55 C -8.3 56 -6.8 54.5 -5.8 52 L -5.4 59.5 C -5.2 61.8 -3.2 62.2 -2.1 60.5 L -1.7 54.8 L -1.1 61.8 C -0.8 63.8 1.4 64 2.2 61.8 L 2.5 55.5 L 3.3 60.8 C 3.8 62.5 5.8 62.2 6.2 60 L 6.8 52.5 L 8 45.5 Z" fill="url(#pv-glove-grad)" stroke="#23272e" stroke-width="1.45"/>
                    <path d="M -6.6 44.5 Q 0 46 6.3 44.5" fill="none" stroke="#855c1d" stroke-width="1"/>
                  </g>
                </g>

                <!-- FRONT-VIEW HEAD + SCULPTED FACE + HARD HAT -->
                <g id="pv-f-head" transform="translate(0, -94) rotate(0)">
                  <!-- Neck -->
                  <path d="M -8 4 L -7.5 -12 L 7.5 -12 L 8 4 L 0 9 Z" fill="url(#pv-skin-grad)" stroke="#23272e" stroke-width="1.5"/>
                  <path d="M -7 -10 Q 0 -4 7 -10 L 7 -12 L -7 -12 Z" fill="#b87854" opacity="0.6"/>

                  <!-- Ears -->
                  <path d="M -13.5 -24.5 C -16.2 -24.5 -16.8 -17.5 -13.2 -16 Z" fill="#dfa37e" stroke="#23272e" stroke-width="1.3"/>
                  <path d="M 13.5 -24.5 C 16.2 -24.5 16.8 -17.5 13.2 -16 Z" fill="#dfa37e" stroke="#23272e" stroke-width="1.3"/>

                  <!-- Sculpted Athletic Face & Jawline -->
                  <path d="M -13.5 -29 C -13.5 -38 13.5 -38 13.5 -29 L 13 -19 C 12.6 -13 7.5 -8.5 3 -7.2 C 1 -6.6 -1 -6.6 -3 -7.2 C -7.5 -8.5 -12.6 -13 -13 -19 Z" fill="url(#pv-skin-grad)" stroke="#23272e" stroke-width="1.55"/>
                  <!-- Forehead Shadow under Brim -->
                  <path d="M -13.2 -29 L 13.2 -29 L 13.2 -26.2 Q 0 -24.5 -13.2 -26.2 Z" fill="#b87854" opacity="0.35"/>

                  <!-- Hair Peeking at Temples -->
                  <path d="M -13.8 -28 L -10.5 -28 C -10.8 -24.5 -11.8 -22.5 -13.5 -21.5 Z" fill="#473931" stroke="#23272e" stroke-width="1.1"/>
                  <path d="M 13.8 -28 L 10.5 -28 C 10.8 -24.5 11.8 -22.5 13.5 -21.5 Z" fill="#473931" stroke="#23272e" stroke-width="1.1"/>

                  <!-- Detailed Eyes & Eyebrows -->
                  <path d="M -9.2 -25.8 Q -5.8 -27.2 -2.4 -25.5" fill="none" stroke="#362a23" stroke-width="1.55"/>
                  <path d="M 2.4 -25.5 Q 5.8 -27.2 9.2 -25.8" fill="none" stroke="#362a23" stroke-width="1.55"/>
                  <path d="M -8.4 -22.5 Q -5.6 -24.2 -2.8 -22.5 Q -5.6 -21.2 -8.4 -22.5 Z" fill="#ffffff" stroke="#23272e" stroke-width="0.9"/>
                  <path d="M 2.8 -22.5 Q 5.6 -24.2 8.4 -22.5 Q 5.6 -21.2 2.8 -22.5 Z" fill="#ffffff" stroke="#23272e" stroke-width="0.9"/>
                  <circle cx="-5.5" cy="-22.5" r="1.35" fill="#1e2228"/>
                  <circle cx="5.5" cy="-22.5" r="1.35" fill="#1e2228"/>

                  <!-- Nose Bridge & Calm Mouth -->
                  <path d="M 0 -22 L 0.6 -17.2 Q 0 -16.4 -1.2 -17" fill="none" stroke="#a86d4d" stroke-width="1.05"/>
                  <path d="M -3.8 -13.2 Q 0 -11.6 3.8 -13.2" fill="none" stroke="#8f573b" stroke-width="1.2"/>
                  <path d="M -1.6 -11.2 Q 0 -10.6 1.6 -11.2" fill="none" stroke="#b87854" stroke-width="0.85" opacity="0.8"/>

                  <!-- Sculpted Front Yellow Safety Hard Hat -->
                  <g>
                    <path d="M -18 -29 C -18 -47 -10.5 -54.5 0 -54.5 C 10.5 -54.5 18 -47 18 -29 Z" fill="url(#pv-helmet-grad)" stroke="#23272e" stroke-width="1.6"/>
                    <!-- Side Shading on Dome -->
                    <path d="M 10 -51.5 C 15.5 -46 18 -38 18 -29 L 12.5 -29 C 12.5 -38 11 -45 8 -50 Z" fill="#c98d04" opacity="0.35"/>
                    <!-- Molded Center Crown Rib -->
                    <path d="M -4.2 -54 C -1.5 -55 1.5 -55 4.2 -54 L 5.4 -29.5 L -5.4 -29.5 Z" fill="#fef08a" opacity="0.65" stroke="#c98d04" stroke-width="1"/>
                    <!-- Side Rib Lines -->
                    <path d="M -11 -49.5 C -12.5 -43 -13 -36 -13 -29.5 M 11 -49.5 C 12.5 -43 13 -36 13 -29.5" fill="none" stroke="#b57c04" stroke-width="1" opacity="0.7"/>
                    <!-- Contoured Visor Brim -->
                    <path d="M -21 -29.5 C -12 -31.8 12 -31.8 21 -29.5 C 22.5 -27.2 19.5 -25.2 15.5 -25.5 C 6 -26.6 -6 -26.6 -15.5 -25.5 C -19.5 -25.2 -22.5 -27.2 -21 -29.5 Z" fill="#f5c518" stroke="#23272e" stroke-width="1.55"/>
                    <path d="M -14 -28.6 Q 0 -30.2 14 -28.6" fill="none" stroke="#fef9c3" stroke-width="1.3" opacity="0.8"/>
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
      fLLeg: q('pv-f-l-leg'),
      fRLeg: q('pv-f-r-leg'),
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
        this.standupStart = null;
        this.standupElapsed = this.standupDuration;
      } else if (this.animMode === 'standup') {
        // Capture current live pose so DA4 rises smoothly from wherever the worker currently is
        this.standupStart = { ...this.sideCurrent };
        const depthRatio = Math.max(0, Math.min(1, ((this.sideCurrent.thighBackDeg || 0) - 4) / 74));
        this.standupDepthRatio = depthRatio;
        this.standupDuration = 0.35 + depthRatio * 0.45; // ~0.80s natural stand-up from deep squat
        this.standupElapsed = 0;
      } else {
        this.standupStart = null;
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
    if (this.activeView === 'side') {
      const cur = this.sideCurrent;

      if (this.animMode === 'walk') {
        const smoothFactor = 1 - Math.exp(-12.5 * dt);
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

        const desired = {
          footX: 280,
          shinTiltDeg: 4,
          thighBackDeg: 6,
          hipX: 280,
          hipY: 226 - bob,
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

        for (const k of Object.keys(cur)) {
          cur[k] += (desired[k] - cur[k]) * smoothFactor;
        }
      } else if (this.animMode === 'standup' && this.standupStart) {
        // Dedicated DA4 biomechanical stand-up curve (quintic smootherstep + natural forward weight-shift arch)
        // Recomputes exact grounded hip & leg kinematics every frame so boots stay 100% locked on FLOOR_Y.
        this.standupElapsed = Math.min(this.standupDuration, this.standupElapsed + dt);
        const u = this.standupDuration > 0 ? (this.standupElapsed / this.standupDuration) : 1;
        const e = u * u * u * (u * (u * 6 - 15) + 10); // quintic smootherstep (0 jerk at start & end)
        const eLeg = Math.pow(e, 0.92);                // hips & knees drive slightly ahead of spine extension
        const weightShift = Math.sin(Math.PI * Math.pow(u, 0.85)) * 14 * this.standupDepthRatio;

        const s0 = this.standupStart;
        const s1 = this.sideTarget;
        const lerp = (a, b, t) => a + (b - a) * t;

        cur.footX = lerp(s0.footX, s1.footX, e);
        cur.shinTiltDeg = lerp(s0.shinTiltDeg, s1.shinTiltDeg, eLeg);
        cur.thighBackDeg = lerp(s0.thighBackDeg, s1.thighBackDeg, eLeg);
        cur.torsoAngle = lerp(s0.torsoAngle, s1.torsoAngle, e) + weightShift;
        cur.headAngle = lerp(s0.headAngle, s1.headAngle, e) - weightShift * 0.45;
        cur.fUpperArm = lerp(s0.fUpperArm, s1.fUpperArm, e) - weightShift * 0.85;
        cur.fForearm = lerp(s0.fForearm, s1.fForearm, e);
        cur.bUpperArm = lerp(s0.bUpperArm, s1.bUpperArm, e) - weightShift * 0.7;
        cur.bForearm = lerp(s0.bForearm, s1.bForearm, e);

        this._applyGroundedLegKinematics(cur);
      } else {
        // Grounded Side-View interpolation: interpolate kinematic parameters (footX, shinTiltDeg, thighBackDeg)
        // and recompute hipX/hipY every frame so boots NEVER sink below FLOOR_Y or bounce mid-transition!
        const tgt = this.sideTarget;
        const isDeepVertical = (this.posture === 'FULL_SQUAT' || Math.abs((tgt.thighBackDeg || 0) - (cur.thighBackDeg || 0)) > 25);
        const kLegs = isDeepVertical ? 8.2 : 10.5;
        const kUpper = isDeepVertical ? 8.8 : 11.0;
        const fLegs = 1 - Math.exp(-kLegs * dt);
        const fUpper = 1 - Math.exp(-kUpper * dt);

        cur.footX += (tgt.footX - cur.footX) * fLegs;
        cur.shinTiltDeg += (tgt.shinTiltDeg - cur.shinTiltDeg) * fLegs;
        cur.thighBackDeg += (tgt.thighBackDeg - cur.thighBackDeg) * fLegs;
        cur.torsoAngle += (tgt.torsoAngle - cur.torsoAngle) * fUpper;
        cur.headAngle += (tgt.headAngle - cur.headAngle) * fUpper;
        cur.fUpperArm += (tgt.fUpperArm - cur.fUpperArm) * fUpper;
        cur.fForearm += (tgt.fForearm - cur.fForearm) * fUpper;
        cur.bUpperArm += (tgt.bUpperArm - cur.bUpperArm) * fUpper;
        cur.bForearm += (tgt.bForearm - cur.bForearm) * fUpper;

        this._applyGroundedLegKinematics(cur);
      }

      // 180° turn animation (DA1 / DA6)
      if (this.animMode === 'turn') {
        this.turnPhase += dt * 2.2;
        const targetFlip = Math.cos(this.turnPhase);
        const clampedFlip = targetFlip >= 0 ? Math.max(0.22, targetFlip) : Math.min(-0.22, targetFlip);
        this.sideFacingScale += (clampedFlip - this.sideFacingScale) * (1 - Math.exp(-10 * dt));
      } else {
        this.turnPhase = 0;
        this.sideFacingScale += (1 - this.sideFacingScale) * (1 - Math.exp(-10 * dt));
      }
    } else {
      // Front view interpolation (LEAN_LEFT / LEAN_RIGHT) with staggered biomechanical follow-through:
      // Pelvis/legs lead slightly -> Torso leans smoothly -> Head & arms settle naturally behind
      const cur = this.frontCurrent;
      const tgt = this.frontTarget;
      const kLeg = 1 - Math.exp(-9.0 * dt);
      const kTorso = 1 - Math.exp(-7.8 * dt);
      const kFollow = 1 - Math.exp(-6.5 * dt);

      cur.legLean += (tgt.legLean - cur.legLean) * kLeg;
      cur.torsoTilt += (tgt.torsoTilt - cur.torsoTilt) * kTorso;
      cur.headTilt += (tgt.headTilt - cur.headTilt) * kFollow;
      cur.lUpperArm += (tgt.lUpperArm - cur.lUpperArm) * kFollow;
      cur.lForearm += (tgt.lForearm - cur.lForearm) * kFollow;
      cur.rUpperArm += (tgt.rUpperArm - cur.rUpperArm) * kFollow;
      cur.rForearm += (tgt.rForearm - cur.rForearm) * kFollow;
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
      e.sHead.setAttribute('transform', `translate(2, -94) rotate(${(s.headAngle - breath * 0.4).toFixed(2)})`);

      e.sFThigh.setAttribute('transform', `translate(0, 0) rotate(${s.fThigh.toFixed(2)})`);
      e.sFShin.setAttribute('transform', `translate(0, 78) rotate(${s.fShin.toFixed(2)})`);
      e.sFFoot.setAttribute('transform', `translate(0, 76) rotate(${s.fFoot.toFixed(2)})`);

      // Subtle 2.5D perspective offset for back leg in static poses; centered hip during walking
      const backLegOffsetX = isWalk ? 0 : 6;
      const backLegOffsetY = isWalk ? 0 : -3;
      e.sBThigh.setAttribute('transform', `translate(${backLegOffsetX}, ${backLegOffsetY}) rotate(${s.bThigh.toFixed(2)})`);
      e.sBShin.setAttribute('transform', `translate(0, 78) rotate(${s.bShin.toFixed(2)})`);
      e.sBFoot.setAttribute('transform', `translate(0, 76) rotate(${s.bFoot.toFixed(2)})`);

      e.sFUpperArm.setAttribute('transform', `translate(-2, -76) rotate(${(s.fUpperArm + breath * 0.8).toFixed(2)})`);
      e.sFForearm.setAttribute('transform', `translate(0, 46) rotate(${s.fForearm.toFixed(2)})`);

      e.sBUpperArm.setAttribute('transform', `translate(3, -76) rotate(${(s.bUpperArm - breath * 0.6).toFixed(2)})`);
      e.sBForearm.setAttribute('transform', `translate(0, 46) rotate(${s.bForearm.toFixed(2)})`);

      // Dynamic floor shadow tracks center of gravity
      const shadowCx = s.hipX + Math.sin(torsoBreath * Math.PI / 180) * 30;
      const shadowRx = 52 + Math.abs(Math.sin(torsoBreath * Math.PI / 180)) * 24;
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
      // FRONT VIEW RENDER (Planted boots + ankle-pivoted leg sway + seamless curved torso lean)
      const f = this.frontCurrent;
      const legRad = f.legLean * Math.PI / 180;
      const legLen = 154; // ankle (376) -> hip (222)
      const hipX = 280 + legLen * Math.sin(legRad);
      const hipY = 376 - legLen * Math.cos(legRad) + breath * 0.7;

      const tiltBreath = f.torsoTilt + breath * 0.55;
      const worldSpineTilt = f.legLean + tiltBreath;

      if (e.fLLeg) e.fLLeg.setAttribute('transform', `translate(257, 376) rotate(${f.legLean.toFixed(2)})`);
      if (e.fRLeg) e.fRLeg.setAttribute('transform', `translate(303, 376) rotate(${f.legLean.toFixed(2)})`);

      e.frontRoot.setAttribute('transform', `translate(${hipX.toFixed(2)}, ${hipY.toFixed(2)}) rotate(${f.legLean.toFixed(2)})`);
      e.fTorso.setAttribute('transform', `translate(0, -4) rotate(${tiltBreath.toFixed(2)})`);
      e.fHead.setAttribute('transform', `translate(0, -94) rotate(${(f.headTilt - breath * 0.35).toFixed(2)})`);

      e.fLUpperArm.setAttribute('transform', `translate(-33, -74) rotate(${(f.lUpperArm + breath * 0.75).toFixed(2)})`);
      e.fLForearm.setAttribute('transform', `translate(0, 46) rotate(${f.lForearm.toFixed(2)})`);
      e.fRUpperArm.setAttribute('transform', `translate(33, -74) rotate(${(f.rUpperArm - breath * 0.75).toFixed(2)})`);
      e.fRForearm.setAttribute('transform', `translate(0, 46) rotate(${f.rForearm.toFixed(2)})`);

      if (e.shadow) {
        const cogShift = (hipX - 280) + Math.sin(worldSpineTilt * Math.PI / 180) * 18;
        e.shadow.setAttribute('cx', (280 + cogShift).toFixed(1));
        e.shadow.setAttribute('rx', (58 + Math.abs(Math.sin(worldSpineTilt * Math.PI / 180)) * 12).toFixed(1));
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
      e.angleVal.textContent = `${displayDeg > 0 && this.activeView === 'front' ? '+' : ''}${displayDeg}°`;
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
