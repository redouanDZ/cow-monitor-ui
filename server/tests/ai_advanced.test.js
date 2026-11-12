import {
  calculateZScore,
  analyzeEstrus,
  predictHealthRisks,
  predictCalvingOnset,
  detectEarlyLameness,
  runComprehensiveAIDiagnostic,
  calculateTHI
} from '../ai/predictiveEngine.js';

console.log('🧪 [CowMonitor AI & Machine Learning Test Suite] Running Production Tests...\n');

let passed = 0;
let failed = 0;

function assert(condition, message) {
  if (condition) {
    console.log(`  ✅ PASSED: ${message}`);
    passed++;
  } else {
    console.error(`  ❌ FAILED: ${message}`);
    failed++;
  }
}

try {
  // Test 1: Z-Score Standardized Normalization
  const z1 = calculateZScore(245, 100, 18); // Activity spike
  assert(z1 > 7.0, `Z-Score correctly scales extreme activity spike (Z = ${z1})`);

  const zZero = calculateZScore(100, 100, 0); // Zero division guard
  assert(zZero === 0, 'Z-Score division by zero handled safely without NaN');

  // Test 2: Estrus & Golden Insemination Window Detection
  const baseline = {
    meanTemp: 38.5,
    stdTemp: 0.25,
    meanActivity: 100.0,
    stdActivity: 18.0,
    meanRumination: 480.0,
    stdRumination: 35.0
  };

  const estrusCow = {
    id: 'cow-1088',
    name: 'شمس',
    temperature: 38.9,
    activity_index: 230, // Spike > 2.0 Z
    rumination: 320,     // Drop < -1.2 Z
    status: 'estrus'
  };

  const estrusResult = analyzeEstrus(estrusCow, baseline);
  assert(estrusResult.isEstrus === true, 'Accurately detected estrus on simultaneous activity spike & rumination drop');
  assert(estrusResult.estrusProbability >= 85, `High estrus probability score: ${estrusResult.estrusProbability}%`);
  assert(estrusResult.inseminationWindow.conceptionRate === 92, 'Identified Golden Peak Insemination Window (92% conception)');
  assert(estrusResult.timingUrgency === 'optimal_now', 'Correct urgency flag: optimal_now');

  // Test 3: Pre-Clinical Sickness & Subclinical Mastitis Early Warning (24-48h lead time)
  const sickCow = {
    id: 'cow-1015',
    name: 'وردة',
    temperature: 39.4, // Slight fever
    activity_index: 55,  // Lethargy
    rumination: 260,    // Severe drop (-6.2 Z)
    status: 'lactating'
  };

  const healthResult = predictHealthRisks(sickCow, baseline);
  assert(healthResult.riskScore >= 70, `High Health Deficit Risk Score: ${healthResult.riskScore}/100`);
  assert(healthResult.riskLevel.includes('حرج'), 'Risk level categorized as Critical');
  assert(healthResult.predictionLeadTime.includes('24-36'), 'Provides 24-36h pre-symptomatic veterinary lead-time');
  assert(healthResult.indicators.length >= 2, 'Detailed biometric evidence indicators surfaced');

  // Test 4: Calving Hypothermia Prediction
  const pregnantCow = {
    id: 'cow-1090',
    name: 'بركة',
    temperature: 37.95, // Dropped 0.55°C from 38.5°C baseline
    activity_index: 155, // Restless bouts
    rumination: 420,
    status: 'pregnant',
    status_label: 'حامل (أيام أخيرة)'
  };

  const calvingResult = predictCalvingOnset(pregnantCow, baseline);
  assert(calvingResult.isCalvingImminent === true, 'Detected imminent calving via core hypothermia & restlessness');
  assert(calvingResult.calvingProbability >= 90, `Calving probability: ${calvingResult.calvingProbability}%`);
  assert(calvingResult.hoursEstimate.includes('6 إلى 16'), 'Identified delivery window within 6 to 16 hours');

  // Test 5: Early Lameness Locomotion Scorer
  const lameCow = {
    id: 'cow-1033',
    name: 'ريحانة',
    temperature: 38.5,
    activity_index: 48, // Severe movement drop (Z < -2.5)
    rumination: 470,    // Still eating normally (Rules out systemic infection)
    status: 'lactating'
  };

  const lamenessResult = detectEarlyLameness(lameCow, baseline);
  assert(lamenessResult.isLame === true, 'Detected early lameness based on gait drop with preserved rumination');
  assert(lamenessResult.lamenessScore >= 75, `Lameness risk score: ${lamenessResult.lamenessScore}`);

  // Test 6: Master Pipeline Integration
  const fullDiagnostic = runComprehensiveAIDiagnostic(estrusCow);
  assert(fullDiagnostic.estrus && fullDiagnostic.health && fullDiagnostic.calving && fullDiagnostic.lameness, 'Master AI Diagnostic pipeline returns complete multi-model synthesis');

  // Test 7: Dynamic THI Calculation
  const thiCritical = calculateTHI(36, 60);
  assert(thiCritical.thiIndex > 78, `THI Critical Index calculated accurately: ${thiCritical.thiIndex}`);
  assert(thiCritical.milkLossEstimateLiters > 3.0, `Milk yield loss calculated: ${thiCritical.milkLossEstimateLiters} L/day`);

  console.log(`\n🏁 [Results] ${passed} passed, ${failed} failed.`);
  if (failed > 0) process.exit(1);
} catch (err) {
  console.error('Fatal AI test error:', err);
  process.exit(1);
}

