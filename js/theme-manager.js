/**
 * Theme Manager
 * Always enforces Light Mode (pure white/clean background) as requested.
 */

class ThemeManager {
  constructor(storageKey = 'imu_theme_mode') {
    this.storageKey = storageKey;
    this.theme = 'light';
  }

  getInitialTheme() {
    return 'light';
  }

  init(toggleButtonId = 'btn-toggle-theme') {
    // Light mode is permanently enforced
    this.apply('light');
  }

  toggle() {
    this.apply('light');
    return 'light';
  }

  apply(theme = 'light') {
    this.theme = 'light';
    try {
      localStorage.setItem(this.storageKey, 'light');
    } catch (e) {}

    const htmlEl = document.documentElement;
    const bodyEl = document.body;

    if (htmlEl) {
      htmlEl.classList.remove('dark');
      htmlEl.classList.add('light');
    }
    if (bodyEl) {
      bodyEl.classList.add('light-theme');
    }

    if (window.lucide && typeof window.lucide.createIcons === 'function') {
      lucide.createIcons();
    }

    window.dispatchEvent(new CustomEvent('themechange', { detail: { theme: 'light' } }));
  }

  isLight() {
    return true;
  }
}

if (typeof window !== 'undefined') {
  window.ThemeManager = ThemeManager;
  window.toggleTheme = () => 'light';
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = ThemeManager;
}
