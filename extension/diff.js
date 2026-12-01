/**
 * Word-level and line-level LCS diff utility for EasyWatch.
 * Zero external dependencies.
 */

const MAX_DP_CELLS = 200000;

/**
 * Split a line into word and whitespace tokens so spacing is preserved.
 * @param {string} text
 * @returns {string[]}
 */
export function tokenizeWords(text) {
  const str = String(text ?? '');
  if (!str) return [];
  return str.match(/\S+|\s+/g) || [];
}

/**
 * Compute an LCS-based diff over two token arrays.
 * Trims common prefix/suffix first for O(1) fast path on small edits.
 * @param {string[]} a
 * @param {string[]} b
 * @returns {Array<{ type: 'equal'|'remove'|'add', value: string }>}
 */
export function diffTokens(a, b) {
  const ops = [];
  let start = 0;
  const minLen = Math.min(a.length, b.length);
  while (start < minLen && a[start] === b[start]) {
    start++;
  }

  let endA = a.length - 1;
  let endB = b.length - 1;
  while (endA >= start && endB >= start && a[endA] === b[endB]) {
    endA--;
    endB--;
  }

  for (let i = 0; i < start; i++) {
    ops.push({ type: 'equal', value: a[i] });
  }

  const midA = a.slice(start, endA + 1);
  const midB = b.slice(start, endB + 1);
  const m = midA.length;
  const n = midB.length;

  if (m === 0 && n > 0) {
    for (let j = 0; j < n; j++) {
      ops.push({ type: 'add', value: midB[j] });
    }
  } else if (n === 0 && m > 0) {
    for (let i = 0; i < m; i++) {
      ops.push({ type: 'remove', value: midA[i] });
    }
  } else if (m > 0 && n > 0) {
    if (m * n > MAX_DP_CELLS) {
      for (let i = 0; i < m; i++) {
        ops.push({ type: 'remove', value: midA[i] });
      }
      for (let j = 0; j < n; j++) {
        ops.push({ type: 'add', value: midB[j] });
      }
    } else {
      const cols = n + 1;
      const dp = new Int32Array((m + 1) * cols);

      for (let i = m - 1; i >= 0; i--) {
        const rowOffset = i * cols;
        const nextRowOffset = (i + 1) * cols;
        for (let j = n - 1; j >= 0; j--) {
          if (midA[i] === midB[j]) {
            dp[rowOffset + j] = 1 + dp[nextRowOffset + (j + 1)];
          } else {
            const down = dp[nextRowOffset + j];
            const right = dp[rowOffset + (j + 1)];
            dp[rowOffset + j] = down >= right ? down : right;
          }
        }
      }

      let i = 0;
      let j = 0;
      while (i < m && j < n) {
        if (midA[i] === midB[j]) {
          ops.push({ type: 'equal', value: midA[i] });
          i++;
          j++;
        } else if (dp[(i + 1) * cols + j] >= dp[i * cols + (j + 1)]) {
          ops.push({ type: 'remove', value: midA[i] });
          i++;
        } else {
          ops.push({ type: 'add', value: midB[j] });
          j++;
        }
      }
      while (i < m) {
        ops.push({ type: 'remove', value: midA[i++] });
      }
      while (j < n) {
        ops.push({ type: 'add', value: midB[j++] });
      }
    }
  }

  for (let k = endA + 1; k < a.length; k++) {
    ops.push({ type: 'equal', value: a[k] });
  }

  return ops;
}

/**
 * Compute a word-level LCS diff on two strings directly.
 * @param {string} beforeText
 * @param {string} afterText
 * @returns {Array<{ type: 'equal'|'remove'|'add', value: string }>}
 */
export function diffWords(beforeText, afterText) {
  return diffTokens(tokenizeWords(beforeText), tokenizeWords(afterText));
}

/**
 * Split text into lines, preserving at least one line for non-empty input.
 * @param {string} text
 * @returns {string[]}
 */
function splitLines(text) {
  const s = String(text ?? '');
  if (s === '') return [];
  return s.split(/\r?\n/);
}

/**
 * Compute structured line-by-line + word-level diff for side-by-side and inline views.
 * @param {string} beforeText
 * @param {string} afterText
 * @returns {{
 *   rows: Array<{
 *     kind: 'equal'|'change'|'remove'|'add',
 *     oldLineNum: number|null,
 *     newLineNum: number|null,
 *     leftTokens: Array<{ type: 'equal'|'remove'|'add', value: string }>,
 *     rightTokens: Array<{ type: 'equal'|'remove'|'add', value: string }>,
 *     inlineTokens: Array<{ type: 'equal'|'remove'|'add', value: string }>
 *   }>,
 *   removedWords: number,
 *   addedWords: number
 * }}
 */
export function computeDiff(beforeText, afterText) {
  const beforeLines = splitLines(beforeText);
  const afterLines = splitLines(afterText);
  const lineOps = diffTokens(beforeLines, afterLines);

  const rows = [];
  let oldNum = 1;
  let newNum = 1;
  let removedWords = 0;
  let addedWords = 0;

  let idx = 0;
  while (idx < lineOps.length) {
    const op = lineOps[idx];
    if (op.type === 'equal') {
      const tok = [{ type: 'equal', value: op.value }];
      rows.push({
        kind: 'equal',
        oldLineNum: oldNum++,
        newLineNum: newNum++,
        leftTokens: tok,
        rightTokens: tok,
        inlineTokens: tok
      });
      idx++;
      continue;
    }

    const removedBlock = [];
    while (idx < lineOps.length && lineOps[idx].type === 'remove') {
      removedBlock.push(lineOps[idx].value);
      idx++;
    }
    const addedBlock = [];
    while (idx < lineOps.length && lineOps[idx].type === 'add') {
      addedBlock.push(lineOps[idx].value);
      idx++;
    }

    const paired = Math.min(removedBlock.length, addedBlock.length);
    for (let p = 0; p < paired; p++) {
      const wordOps = diffWords(removedBlock[p], addedBlock[p]);
      for (const w of wordOps) {
        if (w.type === 'remove' && w.value.trim()) removedWords++;
        if (w.type === 'add' && w.value.trim()) addedWords++;
      }
      rows.push({
        kind: 'change',
        oldLineNum: oldNum++,
        newLineNum: newNum++,
        leftTokens: wordOps.filter((t) => t.type !== 'add'),
        rightTokens: wordOps.filter((t) => t.type !== 'remove'),
        inlineTokens: wordOps
      });
    }

    for (let r = paired; r < removedBlock.length; r++) {
      const toks = tokenizeWords(removedBlock[r]).map((v) => ({ type: 'remove', value: v }));
      for (const w of toks) {
        if (w.value.trim()) removedWords++;
      }
      rows.push({
        kind: 'remove',
        oldLineNum: oldNum++,
        newLineNum: null,
        leftTokens: toks.length ? toks : [{ type: 'remove', value: '' }],
        rightTokens: [],
        inlineTokens: toks.length ? toks : [{ type: 'remove', value: '' }]
      });
    }

    for (let a = paired; a < addedBlock.length; a++) {
      const toks = tokenizeWords(addedBlock[a]).map((v) => ({ type: 'add', value: v }));
      for (const w of toks) {
        if (w.value.trim()) addedWords++;
      }
      rows.push({
        kind: 'add',
        oldLineNum: null,
        newLineNum: newNum++,
        leftTokens: [],
        rightTokens: toks.length ? toks : [{ type: 'add', value: '' }],
        inlineTokens: toks.length ? toks : [{ type: 'add', value: '' }]
      });
    }
  }

  return { rows, removedWords, addedWords };
}
