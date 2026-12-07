import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import {
  addDaysToDateString,
  getISTDateString,
  isPastISTDate,
  parseKannadaDateTime,
} from './src/lib/kannadaDateParser.ts';
import { buildSeedDoctors, buildSeedSlots, SEED_DEPARTMENTS } from './src/lib/hospitalSeedData.ts';

test('Kannada natural-language date extraction in Asia/Kolkata', () => {
  // Fixed reference: 2026-12-06 04:30 UTC => 2026-12-06 10:00 IST (Sunday)
  const ref = new Date('2026-12-06T04:30:00Z');
  const today = getISTDateString(ref);
  assert.equal(today, '2026-12-06');

  const resToday = parseKannadaDateTime('ಇಂದು ಬೆಳಿಗ್ಗೆ 10 ಗಂಟೆಗೆ', ref);
  assert.equal(resToday.date, '2026-12-06');
  assert.equal(resToday.time, '10:00');
  assert.equal(resToday.period, 'morning');

  const resTomorrow = parseKannadaDateTime('ನಾಳೆ ಬೆಳಿಗ್ಗೆ 11:30ಕ್ಕೆ', ref);
  assert.equal(resTomorrow.date, addDaysToDateString(today, 1));
  assert.equal(resTomorrow.time, '11:30');
  assert.equal(resTomorrow.period, 'morning');

  const resDayAfter = parseKannadaDateTime('ನಾಡಿದ್ದು ಸಂಜೆ 5 ಗಂಟೆ', ref);
  assert.equal(resDayAfter.date, addDaysToDateString(today, 2));
  assert.equal(resDayAfter.time, '17:00');
  assert.equal(resDayAfter.period, 'evening');

  const resNextMonday = parseKannadaDateTime('ಮುಂದಿನ ಸೋಮವಾರ ಮಧ್ಯಾಹ್ನ 2 ಗಂಟೆ', ref);
  assert.equal(resNextMonday.date, '2026-12-07');
  assert.equal(resNextMonday.time, '14:00');
  assert.equal(resNextMonday.period, 'afternoon');
});

test('Past-date rejection in Asia/Kolkata', () => {
  const ref = new Date('2026-12-06T04:30:00Z');
  assert.equal(isPastISTDate('2026-12-05', ref), true);
  assert.equal(isPastISTDate('2026-12-06', ref), false);
  assert.equal(isPastISTDate('2026-12-07', ref), false);
});

test('Seeded hospital catalog contains 8 departments and 16 doctors with valid slots', () => {
  assert.equal(SEED_DEPARTMENTS.length, 8);
  const doctors = buildSeedDoctors(new Date('2026-12-06T04:30:00Z'));
  assert.equal(doctors.length, 16);
  const slots = buildSeedSlots(doctors);
  assert.ok(slots.length >= 400);
  for (const s of slots) {
    assert.match(s.slotId, /^[a-zA-Z0-9_\-]+$/);
    assert.equal(s.isBooked, false);
    assert.equal(s.isBlocked, false);
  }
});

test('Firestore security rules enforce Dirty Dozen invariants', () => {
  const rules = fs.readFileSync(path.resolve(process.cwd(), 'firestore.rules'), 'utf-8');
  assert.match(rules, /allow read, write: if false;/);
  assert.match(rules, /request\.auth\.token\.email_verified == true/);
  assert.match(rules, /request\.auth\.token\.email == 'sirib1809@gmail\.com'/);
  assert.match(rules, /getAfter\(\/databases\/\$\(database\)\/documents\/availability_slots/);
  assert.match(rules, /existsAfter\(\/databases\/\$\(database\)\/documents\/appointments/);
  assert.match(rules, /existing\(\)\.status == 'confirmed'/);
  assert.match(rules, /incoming\(\)\.createdAt == request\.time/);
  assert.match(rules, /incoming\(\)\.updatedAt == request\.time/);
  assert.match(rules, /data\.keys\(\)\.hasOnly\(/);
});

test('API key protection: SARVAM_API_KEY never appears in client src/ code', () => {
  const srcDir = path.resolve(process.cwd(), 'src');
  const stack = [srcDir];
  while (stack.length > 0) {
    const dir = stack.pop()!;
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        if (entry.name !== 'assets') stack.push(full);
      } else if (/\.(ts|tsx)$/.test(entry.name)) {
        const content = fs.readFileSync(full, 'utf-8');
        assert.equal(
          content.includes('SARVAM_API_KEY'),
          false,
          `SARVAM_API_KEY must never appear in frontend file: ${full}`
        );
      }
    }
  }
});
