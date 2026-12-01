import crypto from 'node:crypto';

// No 0/O/1/I so codes are easy to read aloud and type.
const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export function randomCode(len = 6) {
  const bytes = crypto.randomBytes(len);
  let s = '';
  for (let i = 0; i < len; i++) s += CODE_ALPHABET[bytes[i] % CODE_ALPHABET.length];
  return s;
}

export const randomId = () => crypto.randomBytes(6).toString('base64url');

export function shuffle(arr) {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

export const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

// Removes control characters (incl. bidi overrides) and collapses whitespace.
const CONTROL_CHARS = /[\u0000-\u001f\u007f-\u009f​-‏‪-‮⁦-⁩﻿]/g;

export function cleanText(input, maxLen) {
  if (typeof input !== 'string') return '';
  return input.replace(CONTROL_CHARS, '').replace(/\s+/g, ' ').trim().slice(0, maxLen);
}

export function sanitizeName(input) {
  const name = cleanText(input, 20);
  return name.length ? name : 'Player';
}

/**
 * Canonical form used for guess matching: lowercase, accents stripped and only
 * letters/digits kept, so "Ice-Cream!" == "ice cream" == "icecream".
 * Unicode aware, so custom words in other scripts still compare correctly.
 */
export function normalizeGuess(s) {
  return String(s)
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]/gu, '');
}

/** Levenshtein distance with an early exit once every cell exceeds `max`. */
export function levenshtein(a, b, max = Infinity) {
  if (a === b) return 0;
  const A = [...a];
  const B = [...b];
  if (Math.abs(A.length - B.length) > max) return max + 1;
  let prev = Array.from({ length: B.length + 1 }, (_, j) => j);
  for (let i = 1; i <= A.length; i++) {
    const cur = [i];
    let rowMin = i;
    for (let j = 1; j <= B.length; j++) {
      const cost = A[i - 1] === B[j - 1] ? 0 : 1;
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + cost);
      if (cur[j] < rowMin) rowMin = cur[j];
    }
    if (rowMin > max) return max + 1;
    prev = cur;
  }
  return prev[B.length];
}

/** Characters that are shown in the word blanks from the start (not guessable). */
export const isVisibleChar = (ch) => ch === ' ' || ch === '-' || ch === "'";

/** Custom words: letters, digits, spaces, hyphens, apostrophes. 2-32 chars. */
export function sanitizeWord(input) {
  const w = cleanText(input, 32).replace(/[^\p{L}\p{N} '\-]/gu, '').replace(/\s+/g, ' ').trim();
  return normalizeGuess(w).length >= 2 ? w : null;
}
