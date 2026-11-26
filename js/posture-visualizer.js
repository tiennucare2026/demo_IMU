/**
 * Posture Illustration Visualizer
 * Professional medical & biomechanical 2D posture display with instant preloading,
 * smooth cross-fade animation, and ergonomic annotation tags.
 */

class PostureVisualizer {
  constructor(imgId = 'posture-illustration-img', tagId = null, descId = null) {
    this.imgId = imgId;
    this.tagId = tagId;
    this.descId = descId;

    this.posture = null;
    this.theme = 'light';
    this.fadeTimeout = null;

    // Cache DOM Elements
    this.imgEl = document.getElementById(imgId);
    this.tagEl = tagId ? document.getElementById(tagId) : null;
    this.descEl = descId ? document.getElementById(descId) : null;

    // Preload all posture illustrations into browser cache
    this.preloadPostureImages();

    // Listen for global theme changes
    window.addEventListener('themechange', (e) => {
      this.setTheme(e.detail.theme);
    });
  }

  preloadPostureImages() {
    const configs = window.POSTURE_CONFIGS || {};
    this.preloadedImages = {};
    for (const key of Object.keys(configs)) {
      if (configs[key]?.image) {
        const img = new Image();
        img.src = configs[key].image;
        this.preloadedImages[key] = img;
      }
    }
  }

  setPosture(newPosture, force = false) {
    if (!newPosture) return;
    const key = newPosture.toUpperCase();
    if (!force && this.posture === key) return;
    this.posture = key;

    const configs = window.POSTURE_CONFIGS || {};
    const info = configs[key] || configs[newPosture] || configs.STANDING || {
      image: 'assets/postures/standing.jpg',
      tagEn: 'Standing Upright',
      tagKo: '서 있는 상태',
      descEn: 'Natural upright posture, balanced center of gravity.',
      descKo: '자연스러운 기립 자세, 균형 잡힌 무게중심.',
      tagClassLight: 'bg-emerald-50 text-emerald-700 border-emerald-300'
    };

    const imgEl = this.imgEl || document.getElementById(this.imgId);
    this.imgEl = imgEl;

    if (imgEl && info.image) {
      if (this.fadeTimeout) clearTimeout(this.fadeTimeout);

      if (force) {
        imgEl.setAttribute('data-active-src', info.image);
        imgEl.src = info.image;
        imgEl.style.opacity = '1';
        imgEl.style.transform = 'scale(1)';
      } else {
        // Fast, fluid transition: zero opacity dip delay + micro-scale bounce
        const currentSrc = imgEl.getAttribute('data-active-src');
        if (currentSrc !== info.image) {
          imgEl.setAttribute('data-active-src', info.image);
          imgEl.src = info.image;
          imgEl.style.opacity = '1';
          imgEl.style.transform = 'scale(0.985)';

          this.fadeTimeout = setTimeout(() => {
            if (imgEl) {
              imgEl.style.transform = 'scale(1)';
            }
          }, 60);
        }
      }
    }

    const isKo = (window.currentLang === 'ko');

    const tagEl = this.tagEl || (this.tagId ? document.getElementById(this.tagId) : null);
    this.tagEl = tagEl;
    if (tagEl) {
      tagEl.innerText = isKo ? (info.tagKo || info.tagEn) : info.tagEn;
      const isLight = document.documentElement.classList.contains('light');
      const badgeCls = isLight ? (info.tagClassLight || '') : (info.tagClassDark || '');
      tagEl.className = `text-xs px-3 py-1 rounded-full font-semibold border transition-all ${badgeCls}`;
    }

    const descEl = this.descEl || (this.descId ? document.getElementById(this.descId) : null);
    this.descEl = descEl;
    if (descEl) {
      descEl.innerText = isKo ? (info.descKo || info.descEn) : info.descEn;
    }
  }

  setSensorAngles(pitch, roll, yaw) {
    // Backward compatibility hook for telemetry
  }

  setTheme(theme) {
    this.theme = theme;
    // Refresh tag classes
    this.setPosture(this.posture, true);
  }

  resetCamera() {}
}

// Export as PostureVisualizer and backward-compatible alias
if (typeof window !== 'undefined') {
  window.PostureVisualizer = PostureVisualizer;
  window.Avatar3DVisualizer = PostureVisualizer;
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = PostureVisualizer;
}
