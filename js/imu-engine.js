/**
 * IMU Posture Recognition Engine
 * Real-time signal processing, kinematic tilt estimation, and rule/heuristic based activity classification.
 */

class IMUEngine {
  constructor() {
    // Sensor Placement Preset: 'chest' (default), 'waist', 'thigh', 'wrist'
    this.placement = 'chest';

    // Raw & Filtered Sensor Data
    this.raw = {
      ax: 0, ay: 9.81, az: 0,
      gx: 0, gy: 0, gz: 0,
      pitch: 0, roll: 0, yaw: 0
    };

    this.filtered = {
      ax: 0, ay: 9.81, az: 0,
      gx: 0, gy: 0, gz: 0,
      pitch: 0, roll: 0, yaw: 0,
      magnitude: 9.81,
      dynMagnitude: 0
    };

    // Low-pass filter factor (0 < alpha < 1)
    this.alpha = 0.25;

    // Movement History for Frequency & Feature extraction
    this.historyLength = 40;
    this.magHistory = [];
    this.timeHistory = [];

    // Step Counting variables
    this.stepCount = 0;
    this.lastStepTime = 0;
    this.stepThreshold = 1.6; // m/s^2 deviation
    this.stepCooldown = 320;  // ms between steps min
    this.isPeakCandidate = false;

    // Fall Detection State Machine
    this.fallState = 'NORMAL'; // 'NORMAL', 'IMPACT_DETECTED', 'FALLEN'
    this.fallImpactTimestamp = 0;
    this.impactThreshold = 24.0; // ~2.5g in m/s^2

    // Current Classification State: 'STANDING', 'WAIST_BENT_45', 'WAIST_BENT_90', 'FULL_SQUAT'
    this.currentPosture = 'STANDING';
    this.confidence = 96;
    this.postureStartTime = Date.now();
    this.postureDurations = {
      STANDING: 0,
      WAIST_BENT_45: 0,
      WAIST_BENT_90: 0,
      FULL_SQUAT: 0
    };
    this.lastUpdate = Date.now();

    // Callbacks
    this.onPostureChange = null;
    this.onStep = null;
    this.onFallAlert = null;
  }

  setPlacement(mode) {
    this.placement = mode;
  }

  resetStats() {
    this.stepCount = 0;
    this.postureDurations = {
      STANDING: 0,
      WAIST_BENT_45: 0,
      WAIST_BENT_90: 0,
      FULL_SQUAT: 0
    };
    this.postureStartTime = Date.now();
  }

  /**
   * Process raw sensor packet.
   * Acceleration is expected in m/s^2 (1g = 9.81 m/s^2).
   * Gyroscope is expected in deg/s.
   */
  update(data) {
    const now = Date.now();
    const dt = Math.min((now - this.lastUpdate) / 1000, 0.1);
    this.lastUpdate = now;

    // Copy raw data
    this.raw = { ...this.raw, ...data };

    // Apply Low-pass filtering (Exponential Moving Average)
    const a = this.alpha;
    this.filtered.ax = (1 - a) * this.filtered.ax + a * (this.raw.ax || 0);
    this.filtered.ay = (1 - a) * this.filtered.ay + a * (this.raw.ay || 0);
    this.filtered.az = (1 - a) * this.filtered.az + a * (this.raw.az || 0);

    this.filtered.gx = (1 - a) * this.filtered.gx + a * (this.raw.gx || 0);
    this.filtered.gy = (1 - a) * this.filtered.gy + a * (this.raw.gy || 0);
    this.filtered.gz = (1 - a) * this.filtered.gz + a * (this.raw.gz || 0);

    // Compute total acceleration magnitude
    const ax = this.filtered.ax;
    const ay = this.filtered.ay;
    const az = this.filtered.az;
    const mag = Math.sqrt(ax * ax + ay * ay + az * az);
    this.filtered.magnitude = mag;

    // Dynamic acceleration magnitude (without static gravity 9.81)
    const dynMag = Math.abs(mag - 9.81);
    this.filtered.dynMagnitude = dynMag;

    // Estimate orientation angles if not directly supplied by sensor/phone
    if (this.raw.pitch !== undefined && this.raw.roll !== undefined) {
      // Direct angles supplied (e.g. from BNO055 / DMP / Phone DeviceOrientation)
      this.filtered.pitch = (1 - a) * this.filtered.pitch + a * this.raw.pitch;
      this.filtered.roll = (1 - a) * this.filtered.roll + a * this.raw.roll;
      this.filtered.yaw = (1 - a) * this.filtered.yaw + a * (this.raw.yaw || 0);
    } else {
      // Kinematic tilt calculation from gravity vector
      // Assume Y is vertical (upward) or Z is vertical depending on placement
      let estPitch = 0;
      let estRoll = 0;

      if (this.placement === 'chest' || this.placement === 'waist') {
        // Y-axis aligns with spine upward, Z-axis points front, X-axis points right
        // Forward tilt (pitch) = angle around X-axis
        estPitch = Math.atan2(az, Math.sqrt(ax * ax + ay * ay)) * (180 / Math.PI);
        // Lateral tilt (roll) = angle around Z-axis
        estRoll = Math.atan2(ax, Math.sqrt(ay * ay + az * az)) * (180 / Math.PI);
      } else {
        estPitch = Math.atan2(ax, Math.sqrt(ay * ay + az * az)) * (180 / Math.PI);
        estRoll = Math.atan2(ay, Math.sqrt(ax * ax + az * az)) * (180 / Math.PI);
      }

      this.filtered.pitch = (1 - a) * this.filtered.pitch + a * estPitch;
      this.filtered.roll = (1 - a) * this.filtered.roll + a * estRoll;
      this.filtered.yaw = this.filtered.yaw + (this.filtered.gy || 0) * dt;
    }

    // Update history buffer for statistical variance
    this.magHistory.push(dynMag);
    this.timeHistory.push(now);
    if (this.magHistory.length > this.historyLength) {
      this.magHistory.shift();
      this.timeHistory.shift();
    }

    // Compute standard deviation / energy of dynamic movement
    let sum = 0;
    for (let i = 0; i < this.magHistory.length; i++) {
      sum += this.magHistory[i];
    }
    const meanDyn = sum / (this.magHistory.length || 1);
    let variance = 0;
    for (let i = 0; i < this.magHistory.length; i++) {
      variance += Math.pow(this.magHistory[i] - meanDyn, 2);
    }
    const stdDyn = Math.sqrt(variance / (this.magHistory.length || 1));

    // Gyroscope total rate
    const gyroTotal = Math.sqrt(
      this.filtered.gx * this.filtered.gx +
      this.filtered.gy * this.filtered.gy +
      this.filtered.gz * this.filtered.gz
    );

    // 1. Check Steps
    this.detectStep(dynMag, now);

    // 2. Check Fall State
    this.detectFall(mag, dynMag, gyroTotal, now);

    // 3. Classify Posture
    const prevPosture = this.currentPosture;
    const classified = this.classifyPosture(dynMag, stdDyn, gyroTotal);

    // Accumulate durations
    if (this.postureDurations[this.currentPosture] !== undefined) {
      this.postureDurations[this.currentPosture] += dt;
    }

    if (classified.posture !== prevPosture) {
      this.currentPosture = classified.posture;
      this.confidence = classified.confidence;
      this.postureStartTime = now;
      if (this.onPostureChange) {
        this.onPostureChange(this.currentPosture, this.confidence);
      }
    } else {
      this.confidence = classified.confidence;
    }

    return {
      posture: this.currentPosture,
      confidence: this.confidence,
      filtered: this.filtered,
      stepCount: this.stepCount,
      fallState: this.fallState,
      stdDyn: stdDyn,
      durations: this.postureDurations
    };
  }

  detectStep(dynMag, now) {
    // Peak detection with hysteresis & cooldown
    if (dynMag > this.stepThreshold && !this.isPeakCandidate) {
      this.isPeakCandidate = true;
    } else if (this.isPeakCandidate && dynMag < this.stepThreshold * 0.6) {
      if (now - this.lastStepTime > this.stepCooldown) {
        this.stepCount++;
        this.lastStepTime = now;
        if (this.onStep) this.onStep(this.stepCount);
      }
      this.isPeakCandidate = false;
    }
  }

  detectFall(mag, dynMag, gyroTotal, now) {
    if (mag > this.impactThreshold || (mag > 18.0 && gyroTotal > 240)) {
      this.fallState = 'IMPACT_DETECTED';
      this.fallImpactTimestamp = now;
    }

    if (this.fallState === 'IMPACT_DETECTED') {
      const elapsed = now - this.fallImpactTimestamp;
      if (elapsed > 600 && elapsed < 3500) {
        // If after impact, the person is motionless and lying down
        const pitchAbs = Math.abs(this.filtered.pitch);
        const rollAbs = Math.abs(this.filtered.roll);
        const isHorizontal = pitchAbs > 55 || rollAbs > 55;
        const isMotionless = dynMag < 1.4;

        if (isHorizontal && isMotionless) {
          this.fallState = 'FALLEN';
          if (this.onFallAlert) this.onFallAlert('EMERGENCY_FALL');
        }
      } else if (elapsed >= 3500) {
        if (this.fallState === 'IMPACT_DETECTED') {
          this.fallState = 'NORMAL';
        }
      }
    }
  }

  classifyPosture(dynMag, stdDyn, gyroTotal) {
    const pitch = this.filtered.pitch;
    const pitchAbs = Math.abs(pitch);

    // 1. Waist bent 90 degrees forward (Deep stooping, upper torso near horizontal / >= 68°)
    if (pitchAbs >= 68) {
      const conf = Math.min(99, Math.round(92 + Math.min(pitchAbs - 68, 7)));
      return { posture: 'WAIST_BENT_90', confidence: conf };
    }

    // 2. Waist bent 45 degrees forward (Moderate stoop around 45°: 32° to 67°)
    if (pitchAbs >= 32 && pitchAbs < 68) {
      const angleDev = Math.abs(pitchAbs - 45);
      const conf = Math.max(82, Math.min(99, 100 - Math.round(angleDev)));
      return { posture: 'WAIST_BENT_45', confidence: conf };
    }

    // 3. Full Squat (Deep functional squat, mild torso incline: 12° to 31°)
    if (pitchAbs >= 12 && pitchAbs < 32) {
      const conf = Math.max(85, Math.min(98, 95 - Math.round(Math.abs(pitchAbs - 20))));
      return { posture: 'FULL_SQUAT', confidence: conf };
    }

    // 4. Standing upright (Torso vertical, tilt < 12°)
    return { posture: 'STANDING', confidence: 96 };
  }

  resetFall() {
    this.fallState = 'NORMAL';
    this.fallImpactTimestamp = 0;
  }
}

// Export for module or browser window
if (typeof window !== 'undefined') {
  window.IMUEngine = IMUEngine;
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = IMUEngine;
}
