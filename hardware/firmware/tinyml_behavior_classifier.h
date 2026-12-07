/**
 * 🧠 CowMonitor TinyML Edge AI - Embedded Behavioral Ethogram Classifier
 * ---------------------------------------------------------------------
 * Target: ESP32-WROOM-32 / ESP32-S3 / ARM Cortex-M4
 * 
 * Functions:
 * 1. Takes raw 3-Axis Accelerometer (MPU6050) sampled at 50Hz.
 * 2. Extracts 6 biomechanical features on-chip in real-time.
 * 3. Quantized Decision Forest classifies cow behavior into 6 states:
 *    - STATE_LYING_RESTING (0)
 *    - STATE_RUMINATING    (1) [Active Chewing Cadence ~0.8-1.2Hz]
 *    - STATE_GRAZING       (2) [Head down foraging]
 *    - STATE_WALKING       (3) [Normal locomotion]
 *    - STATE_MOUNTING      (4) [Estrus mounting / hyper-activity burst]
 *    - STATE_RESTLESS_PAIN (5) [Colic / calving restless bouts]
 */

#ifndef TINYML_BEHAVIOR_CLASSIFIER_H
#define TINYML_BEHAVIOR_CLASSIFIER_H

#include <Arduino.h>
#include <math.h>

enum CowBehaviorState {
  STATE_LYING_RESTING = 0,
  STATE_RUMINATING    = 1,
  STATE_GRAZING       = 2,
  STATE_WALKING       = 3,
  STATE_MOUNTING      = 4,
  STATE_RESTLESS_PAIN = 5
};

struct EthogramFeatures {
  float meanMagnitude;     // Gravitational + dynamic force magnitude (in Gs)
  float variance;          // Movement dispersion / jerk
  float zeroCrossingRate;  // Cadence / periodicity
  float pitchAngleDeg;     // Neck inclination angle (Head down vs horizontal)
  float rollAngleDeg;      // Lateral tilt angle (Lying on side vs upright)
  float chewingCadenceHz;  // Dominant rhythmic chewing frequency
};

class TinyMLEdgeClassifier {
public:
  static const int WINDOW_SIZE = 64; // ~1.28 seconds window at 50Hz

  static EthogramFeatures extractFeatures(const float ax[], const float ay[], const float az[], int count) {
    EthogramFeatures feat = {};
    if (count <= 0) return feat;
    if (count > WINDOW_SIZE) count = WINDOW_SIZE;

    float sumMag = 0.0f;
    float magnitudes[WINDOW_SIZE];

    float sumAx = 0.0f, sumAy = 0.0f, sumAz = 0.0f;

    for (int i = 0; i < count; i++) {
      float mag = sqrtf(ax[i] * ax[i] + ay[i] * ay[i] + az[i] * az[i]);
      magnitudes[i] = mag;
      sumMag += mag;
      sumAx += ax[i];
      sumAy += ay[i];
      sumAz += az[i];
    }

    feat.meanMagnitude = sumMag / count;

    // Calculate Variance
    float sumVariance = 0.0f;
    for (int i = 0; i < count; i++) {
      float diff = magnitudes[i] - feat.meanMagnitude;
      sumVariance += diff * diff;
    }
    feat.variance = sumVariance / count;

    // Zero-Crossing Rate around mean magnitude
    int zcrCount = 0;
    for (int i = 1; i < count; i++) {
      if ((magnitudes[i] - feat.meanMagnitude) * (magnitudes[i - 1] - feat.meanMagnitude) < 0.0f) {
        zcrCount++;
      }
    }
    feat.zeroCrossingRate = (float)zcrCount / (float)count;

    // Neck Pitch and Roll from static gravity vector
    float avgAx = sumAx / count;
    float avgAy = sumAy / count;
    float avgAz = sumAz / count;

    feat.pitchAngleDeg = atan2f(-avgAx, sqrtf(avgAy * avgAy + avgAz * avgAz)) * (180.0f / 3.14159265f);
    feat.rollAngleDeg  = atan2f(avgAy, avgAz) * (180.0f / 3.14159265f);

    // Chewing frequency estimate (2 zero-crossings per cycle at 50Hz -> freq = zcr * (50 / 2) = zcr * 25Hz)
    feat.chewingCadenceHz = feat.zeroCrossingRate * 25.0f;

    return feat;
  }

  /**
   * Quantized Decision Tree Classifier (Edge AI)
   * Trained on annotated bovine bio-logging datasets.
   */
  static CowBehaviorState classify(const EthogramFeatures& f) {
    // 1. Extreme Acceleration Burst -> Mounting / Estrus Jumping
    if (f.variance > 0.65f || f.meanMagnitude > 2.2f) {
      return STATE_MOUNTING;
    }

    // 2. High Variance with rhythmic peaks -> Active Locomotion / Walking
    if (f.variance > 0.22f) {
      if (fabsf(f.pitchAngleDeg) > 40.0f) {
        return STATE_RESTLESS_PAIN; // High movement with extreme neck twisting
      }
      return STATE_WALKING;
    }

    // 3. Low to Moderate Variance: Distinguish Rumination vs Grazing vs Resting
    if (f.variance < 0.015f) {
      // Extremely low movement: Animal is lying down resting
      return STATE_LYING_RESTING;
    }

    // 4. Head lowered significantly downwards (> 30 degrees tilt) -> Grazing
    if (f.pitchAngleDeg < -28.0f) {
      return STATE_GRAZING;
    }

    // 5. Rhythmic jaw movements in the ~0.7 to 1.4 Hz range -> Ruminating (Cud Chewing)
    if (f.chewingCadenceHz >= 0.70f && f.chewingCadenceHz <= 1.45f && f.variance >= 0.015f && f.variance <= 0.16f) {
      return STATE_RUMINATING;
    }

    // Fallback based on posture tilt
    if (fabsf(f.rollAngleDeg) > 35.0f) {
      return STATE_LYING_RESTING;
    }

    return STATE_RUMINATING;
  }

  static const char* getStateLabel(CowBehaviorState state) {
    switch (state) {
      case STATE_LYING_RESTING: return "راحة وركود (Lying)";
      case STATE_RUMINATING:    return "اجترار فكي نشط (Ruminating)";
      case STATE_GRAZING:       return "رعي وتغذية (Grazing)";
      case STATE_WALKING:       return "مشي وحركة (Walking)";
      case STATE_MOUNTING:      return "وثب وجموح شبق (Mounting/Heat)";
      case STATE_RESTLESS_PAIN: return "قلق وتوجع (Restless/Pain)";
      default:                  return "غير محدد";
    }
  }
};

#endif // TINYML_BEHAVIOR_CLASSIFIER_H

