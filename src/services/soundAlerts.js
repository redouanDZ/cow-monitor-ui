/**
 * 🔊 CowMonitor Audio & Haptic Feedback System
 * --------------------------------------------
 * تشغيل مؤثرات صوتية احترافية عبر Web Audio API مع دعم الاهتزاز (Haptics)
 * للتنبيهات الحرجة، مع احترام سياسة تفاعل المستخدم وخيارات كتم الصوت في الإعدادات.
 */

class SoundAlerts {
  constructor() {
    this.ctx = null;
    this.userHasInteracted = false;
    
    // Load persisted sound mode from localStorage ('all' | 'vibrate_only' | 'muted')
    let savedMode = 'all';
    try {
      savedMode = localStorage.getItem('cowmonitor_sound_mode') || 'all';
    } catch {
      savedMode = 'all';
    }
    this.mode = savedMode;

    // Listen for first user interaction to unlock Web Audio context safely
    if (typeof window !== 'undefined') {
      const markInteracted = () => {
        this.userHasInteracted = true;
        if (this.ctx && this.ctx.state === 'suspended') {
          this.ctx.resume().catch(() => {});
        }
        window.removeEventListener('pointerdown', markInteracted);
        window.removeEventListener('keydown', markInteracted);
        window.removeEventListener('click', markInteracted);
      };

      window.addEventListener('pointerdown', markInteracted, { passive: true });
      window.addEventListener('keydown', markInteracted, { passive: true });
      window.addEventListener('click', markInteracted, { passive: true });
    }
  }

  setMode(newMode) {
    if (['all', 'vibrate_only', 'muted'].includes(newMode)) {
      this.mode = newMode;
      try {
        localStorage.setItem('cowmonitor_sound_mode', newMode);
      } catch {
        // LocalStorage fallback
      }
    }
  }

  getMode() {
    return this.mode;
  }

  isSoundEnabled() {
    return this.mode === 'all' && this.userHasInteracted;
  }

  isVibrationEnabled() {
    return this.mode === 'all' || this.mode === 'vibrate_only';
  }

  init() {
    if (!this.ctx && typeof window !== 'undefined' && this.userHasInteracted) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (AudioCtx) {
        this.ctx = new AudioCtx();
      }
    }
  }

  // صوت قراءة القرط بالكاميرا (Success Beep)
  playScanBeep() {
    if (!this.isSoundEnabled()) return;
    try {
      this.init();
      if (!this.ctx) return;
      if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});

      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();

      osc.type = 'sine';
      osc.frequency.setValueAtTime(880, this.ctx.currentTime); // Note A5
      osc.frequency.exponentialRampToValueAtTime(1760, this.ctx.currentTime + 0.12);

      gain.gain.setValueAtTime(0.2, this.ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.01, this.ctx.currentTime + 0.12);

      osc.connect(gain);
      gain.connect(this.ctx.destination);

      osc.start();
      osc.stop(this.ctx.currentTime + 0.12);
    } catch {
      // Audio autoplay policy fallback
    }
  }

  // صوت إنذار طبي حرج (الحمى أو الخطر) مع اهتزاز مادي للموبايل
  playCriticalAlert() {
    // 1. Physical Haptic Vibration for critical alerts (Accessible alternative to audio)
    if (this.isVibrationEnabled() && typeof navigator !== 'undefined' && 'vibrate' in navigator) {
      try {
        navigator.vibrate([250, 100, 250, 100, 450]);
      } catch {
        // Ignore haptic failures
      }
    }

    // 2. Audio Feedback (only if sound is enabled and user has interacted)
    if (!this.isSoundEnabled()) return;
    try {
      this.init();
      if (!this.ctx) return;
      if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});

      const now = this.ctx.currentTime;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();

      osc.type = 'triangle';
      osc.frequency.setValueAtTime(520, now);
      osc.frequency.setValueAtTime(780, now + 0.15);
      osc.frequency.setValueAtTime(520, now + 0.3);

      gain.gain.setValueAtTime(0.3, now);
      gain.gain.exponentialRampToValueAtTime(0.01, now + 0.45);

      osc.connect(gain);
      gain.connect(this.ctx.destination);

      osc.start();
      osc.stop(now + 0.45);
    } catch {
      // Ignore audio error
    }
  }
}

export const sound = new SoundAlerts();
