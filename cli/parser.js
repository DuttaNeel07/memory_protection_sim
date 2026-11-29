/**
 * @file parser.js
 * @description Command-line tokenizer, numeric address parser (hex/dec),
 * permission string parser, and Levenshtein suggestion helper.
 * 
 * DESIGN PRINCIPLES:
 * - Pure functions with zero side-effects.
 * - Robust parsing for hex (0x1A2B), decimal (6699), quoted strings, and permission masks (r-x).
 * - Levenshtein distance for friendly "did you mean" CLI suggestions.
 */

/**
 * Tokenizes a command line string into arguments, supporting single/double quotes
 * and inline comments (# comment).
 * 
 * @param {string} input 
 * @returns {string[]} Array of token strings
 */
export function tokenize(input) {
  if (!input || typeof input !== 'string') return [];

  const tokens = [];
  let current = '';
  let inDoubleQuote = false;
  let inSingleQuote = false;
  let escaped = false;

  for (let i = 0; i < input.length; i++) {
    const char = input[i];

    if (escaped) {
      current += char;
      escaped = false;
      continue;
    }

    if (char === '\\') {
      escaped = true;
      continue;
    }

    // Comment handling: # starts a comment unless inside quotes
    if (char === '#' && !inDoubleQuote && !inSingleQuote) {
      break; // Ignore the remainder of the line
    }

    if (char === '"' && !inSingleQuote) {
      inDoubleQuote = !inDoubleQuote;
      continue;
    }

    if (char === "'" && !inDoubleQuote) {
      inSingleQuote = !inSingleQuote;
      continue;
    }

    if (/\s/.test(char) && !inDoubleQuote && !inSingleQuote) {
      if (current.length > 0) {
        tokens.push(current);
        current = '';
      }
    } else {
      current += char;
    }
  }

  if (current.length > 0) {
    tokens.push(current);
  }

  return tokens;
}

/**
 * Parses an address string represented in hexadecimal (e.g. '0x1A2B', '0x1000')
 * or decimal (e.g. '6699', '4096').
 * 
 * @param {string} str 
 * @returns {{ ok: boolean, value?: number, isHex?: boolean, error?: string }}
 */
export function parseAddress(str) {
  if (typeof str !== 'string' || str.trim() === '') {
    return { ok: false, error: 'Address must be a non-empty string' };
  }

  const s = str.trim();

  // Hexadecimal check (0x... or 0X...)
  if (/^0x[0-9a-fA-F]+$/i.test(s)) {
    const val = parseInt(s, 16);
    if (!Number.isSafeInteger(val) || val < 0) {
      return { ok: false, error: `Hex address out of safe range: ${s}` };
    }
    return { ok: true, value: val, isHex: true };
  }

  // Decimal check
  if (/^\d+$/.test(s)) {
    const val = parseInt(s, 10);
    if (!Number.isSafeInteger(val) || val < 0) {
      return { ok: false, error: `Decimal address out of safe range: ${s}` };
    }
    return { ok: true, value: val, isHex: false };
  }

  return { ok: false, error: `Invalid address format '${str}'. Use hex (0x1000) or decimal (4096).` };
}

/**
 * Parses a permission string into read/write/execute boolean flags.
 * Accepts formats like 'rwx', 'r-x', 'rw-', 'r--', '---' (case-insensitive).
 * 
 * @param {string} str 
 * @returns {{ ok: boolean, read?: boolean, write?: boolean, execute?: boolean, mask?: string, error?: string }}
 */
export function parsePermissions(str) {
  if (typeof str !== 'string' || str.trim() === '') {
    return { ok: false, error: 'Permission mask must be a 3-character string like rwx or r-x' };
  }

  const s = str.trim().toLowerCase();
  if (s.length !== 3) {
    return { ok: false, error: `Permission string '${str}' must be exactly 3 characters (e.g. 'rwx', 'r-x', 'rw-')` };
  }

  const rChar = s[0];
  const wChar = s[1];
  const xChar = s[2];

  if ((rChar !== 'r' && rChar !== '-') ||
      (wChar !== 'w' && wChar !== '-') ||
      (xChar !== 'x' && xChar !== '-')) {
    return { ok: false, error: `Invalid permission characters in '${str}'. Expected format: [r|-][w|-][x|-]` };
  }

  const read = rChar === 'r';
  const write = wChar === 'w';
  const execute = xChar === 'x';
  const mask = `${rChar}${wChar}${xChar}`;

  return { ok: true, read, write, execute, mask };
}

/**
 * Parses access type string into normalized 'READ' | 'WRITE' | 'EXECUTE'.
 * Accepts 'r', 'read', 'w', 'write', 'x', 'exec', 'execute' (case-insensitive).
 * 
 * @param {string} str 
 * @returns {'READ'|'WRITE'|'EXECUTE'|null}
 */
export function parseAccessType(str) {
  if (!str || typeof str !== 'string') return null;
  const s = str.trim().toLowerCase();
  if (s === 'r' || s === 'read') return 'READ';
  if (s === 'w' || s === 'write') return 'WRITE';
  if (s === 'x' || s === 'exec' || s === 'execute') return 'EXECUTE';
  return null;
}

/**
 * Parses a positive integer (e.g. PID, page count, frame count).
 * 
 * @param {string} str 
 * @param {number} [min=0] 
 * @param {number} [max=Infinity] 
 * @returns {{ ok: boolean, value?: number, error?: string }}
 */
export function parsePositiveInt(str, min = 0, max = Infinity) {
  if (typeof str !== 'string' || !/^\d+$/.test(str.trim())) {
    return { ok: false, error: `'${str}' is not a valid non-negative integer` };
  }
  const val = parseInt(str.trim(), 10);
  if (val < min || val > max) {
    return { ok: false, error: `Value ${val} must be between ${min} and ${max}` };
  }
  return { ok: true, value: val };
}

/**
 * Computes Levenshtein edit distance between two strings.
 * 
 * @param {string} a 
 * @param {string} b 
 * @returns {number}
 */
export function levenshteinDistance(a, b) {
  if (a === b) return 0;
  if (a.length === 0) return b.length;
  if (b.length === 0) return a.length;

  const matrix = [];
  for (let i = 0; i <= b.length; i++) {
    matrix[i] = [i];
  }
  for (let j = 0; j <= a.length; j++) {
    matrix[0][j] = j;
  }

  for (let i = 1; i <= b.length; i++) {
    for (let j = 1; j <= a.length; j++) {
      if (b.charAt(i - 1) === a.charAt(j - 1)) {
        matrix[i][j] = matrix[i - 1][j - 1];
      } else {
        matrix[i][j] = Math.min(
          matrix[i - 1][j - 1] + 1, // substitution
          matrix[i][j - 1] + 1,     // insertion
          matrix[i - 1][j] + 1      // deletion
        );
      }
    }
  }

  return matrix[b.length][a.length];
}

/**
 * Finds the closest matching command within maxDistance (default 2).
 * 
 * @param {string} candidate 
 * @param {string[]} validCommands 
 * @param {number} [maxDistance=2] 
 * @returns {string|null}
 */
export function findClosestCommand(candidate, validCommands, maxDistance = 2) {
  if (!candidate || !Array.isArray(validCommands)) return null;

  let bestMatch = null;
  let bestDist = maxDistance + 1;

  for (const cmd of validCommands) {
    const dist = levenshteinDistance(candidate.toLowerCase(), cmd.toLowerCase());
    if (dist < bestDist) {
      bestDist = dist;
      bestMatch = cmd;
    }
  }

  return (bestDist <= maxDistance) ? bestMatch : null;
}
