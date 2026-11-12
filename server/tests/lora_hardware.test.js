import { decodeLoRaBinaryPayload } from '../routes/telemetry.js';

console.log('🧪 [CowMonitor LoRa Hardware Test Suite] Running Unit & Integration Tests...\n');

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
  // Test 1: Encode and Decode a legitimate 12-byte binary packet
  // Device ID 0x9A4B -> ESP32-CM-9A4B
  // Temp: 38.65°C -> 3865 centi-degrees
  // Activity: 180
  // Rumination: 480 mins
  // Battery: 92%
  // Flags: 0x01
  const buf = Buffer.alloc(12);
  buf.writeUInt32LE(0x9A4B, 0);
  buf.writeUInt16LE(3865, 4);
  buf.writeUInt16LE(180, 6);
  buf.writeUInt16LE(480, 8);
  buf.writeUInt8(92, 10);
  buf.writeUInt8(0x01, 11);

  const hexString = buf.toString('hex');
  const decoded = decodeLoRaBinaryPayload(hexString);

  assert(decoded.deviceId === 'ESP32-CM-9A4B', `Decoded deviceId matches: ${decoded.deviceId}`);
  assert(decoded.temperature === 38.65, `Decoded temperature matches: ${decoded.temperature}°C`);
  assert(decoded.activityIndex === 180, `Decoded activityIndex matches: ${decoded.activityIndex}`);
  assert(decoded.ruminationMinutes === 480, `Decoded rumination matches: ${decoded.ruminationMinutes} min`);
  assert(decoded.battery === 92, `Decoded battery matches: ${decoded.battery}%`);
  assert(decoded.flags === 1, `Decoded flags match: ${decoded.flags}`);

  // Test 2: Base64 format decoding (standard in The Things Network / ChirpStack)
  const base64String = buf.toString('base64');
  const decodedBase64 = decodeLoRaBinaryPayload(base64String);
  assert(decodedBase64.temperature === 38.65, `Base64 binary decoded correctly: ${decodedBase64.temperature}°C`);

  // Test 3: Truncated buffer error handling
  let caughtError = false;
  try {
    decodeLoRaBinaryPayload('010203'); // Only 3 bytes
  } catch {
    caughtError = true;
  }
  assert(caughtError, 'Rejects truncated/corrupted LoRa binary payload');

  console.log(`\n🏁 [Results] ${passed} passed, ${failed} failed.`);
  if (failed > 0) process.exit(1);
} catch (err) {
  console.error('Fatal test error:', err);
  process.exit(1);
}
