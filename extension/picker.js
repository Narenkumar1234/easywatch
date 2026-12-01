(() => {
  if (window.__ewPicker && typeof window.__ewPicker.destroy === 'function') {
    window.__ewPicker.destroy();
  }

  let destroyed = false;
  let currentEl = null;
  let lockedEl = null;
  let childStack = [];
  let confirmOpen = false;

  const host = document.createElement('div');
  host.setAttribute('data-ew-picker', '1');
  host.style.cssText =
    'position:fixed;inset:0;z-index:2147483647;pointer-events:none;';
  const shadow = host.attachShadow({ mode: 'closed' });

  const style = document.createElement('style');
  style.textContent = `
    :host { all: initial; }
    * { box-sizing: border-box; }
    .box {
      position: fixed;
      border: 2px solid #2F5BEA;
      background: rgba(47, 91, 234, 0.10);
      border-radius: 3px;
      pointer-events: none;
      display: none;
    }
    .tag-label {
      position: fixed;
      display: none;
      align-items: center;
      gap: 6px;
      padding: 3px 7px;
      border-radius: 4px;
      background: #101828;
      color: #FFFFFF;
      font-family: ui-monospace, "JetBrains Mono", Menlo, Consolas, monospace;
      font-size: 11px;
      line-height: 14px;
      white-space: nowrap;
      max-width: 340px;
      overflow: hidden;
      text-overflow: ellipsis;
      pointer-events: none;
      box-shadow: 0 2px 8px rgba(16, 24, 40, 0.22);
    }
    .tag-name {
      color: #93C5FD;
      font-weight: 600;
    }
    .tag-dim {
      color: #98A2B3;
    }
    .toolbar {
      position: fixed;
      left: 50%;
      bottom: 20px;
      transform: translateX(-50%);
      display: flex;
      align-items: center;
      gap: 10px;
      padding: 8px 12px;
      border-radius: 6px;
      border: 1px solid #30363D;
      background: #101828;
      color: #F9FAFB;
      font-family: Inter, -apple-system, "Segoe UI", system-ui, sans-serif;
      font-size: 12px;
      line-height: 16px;
      pointer-events: auto;
      box-shadow: 0 6px 20px rgba(0, 0, 0, 0.28);
      white-space: nowrap;
    }
    .toolbar-title {
      font-weight: 500;
      color: #FFFFFF;
    }
    .sep {
      width: 1px;
      height: 16px;
      background: #344054;
    }
    .key-btn {
      display: inline-flex;
      align-items: center;
      gap: 4px;
      padding: 2px 6px;
      border-radius: 4px;
      border: 1px solid #344054;
      background: #1D2939;
      color: #E4E7EC;
      font-size: 11px;
      cursor: pointer;
    }
    .key-btn:hover {
      background: #344054;
      color: #FFFFFF;
    }
    .kbd {
      font-family: ui-monospace, "JetBrains Mono", Menlo, Consolas, monospace;
      font-size: 10px;
      color: #98A2B3;
    }
    .whole-link {
      border: none;
      background: transparent;
      color: #8EA7FF;
      font-size: 12px;
      font-weight: 500;
      cursor: pointer;
      padding: 2px 4px;
    }
    .whole-link:hover {
      text-decoration: underline;
      color: #B7C4FF;
    }
    .popover {
      position: fixed;
      width: 288px;
      display: none;
      flex-direction: column;
      gap: 8px;
      padding: 12px;
      border-radius: 6px;
      border: 1px solid #D0D5DD;
      background: #FFFFFF;
      color: #101828;
      font-family: Inter, -apple-system, "Segoe UI", system-ui, sans-serif;
      font-size: 13px;
      line-height: 18px;
      pointer-events: auto;
      box-shadow: 0 8px 24px rgba(16, 24, 40, 0.16);
    }
    .pop-head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      padding: 5px 8px;
      border-radius: 4px;
      background: #F6F7F9;
      border: 1px solid #E4E7EC;
    }
    .pop-label {
      font-size: 11px;
      color: #475467;
      font-weight: 500;
      white-space: nowrap;
    }
    .pop-sel {
      font-family: ui-monospace, "JetBrains Mono", Menlo, Consolas, monospace;
      font-size: 11px;
      color: #2F5BEA;
      font-weight: 600;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .pop-preview-wrap {
      display: flex;
      flex-direction: column;
      gap: 3px;
    }
    .pop-cap {
      font-size: 11px;
      color: #667085;
    }
    .pop-preview {
      font-family: ui-monospace, "JetBrains Mono", Menlo, Consolas, monospace;
      font-size: 12px;
      line-height: 16px;
      color: #101828;
      background: #F6F7F9;
      border: 1px solid #E4E7EC;
      border-radius: 4px;
      padding: 6px 8px;
      max-height: 68px;
      overflow: hidden;
      word-break: break-word;
    }
    .pop-actions {
      display: flex;
      align-items: center;
      gap: 8px;
      padding-top: 2px;
    }
    .btn-primary {
      flex: 1;
      height: 30px;
      border: none;
      border-radius: 4px;
      background: #2F5BEA;
      color: #FFFFFF;
      font-size: 12px;
      font-weight: 600;
      cursor: pointer;
    }
    .btn-primary:hover {
      background: #2449C7;
    }
    .btn-secondary {
      height: 30px;
      padding: 0 10px;
      border: 1px solid #D0D5DD;
      border-radius: 4px;
      background: #FFFFFF;
      color: #101828;
      font-size: 12px;
      font-weight: 500;
      cursor: pointer;
    }
    .btn-secondary:hover {
      background: #F6F7F9;
    }
  `;

  const box = document.createElement('div');
  box.className = 'box';

  const tagLabel = document.createElement('div');
  tagLabel.className = 'tag-label';

  const toolbar = document.createElement('div');
  toolbar.className = 'toolbar';
  toolbar.innerHTML = `
    <span class="toolbar-title">Click the part you want to watch</span>
    <span class="sep"></span>
    <button type="button" class="key-btn" data-act="parent"><span class="kbd">↑</span> Parent</button>
    <button type="button" class="key-btn" data-act="child"><span class="kbd">↓</span> Child</button>
    <button type="button" class="key-btn" data-act="cancel"><span class="kbd">Esc</span> Cancel</button>
    <span class="sep"></span>
    <button type="button" class="whole-link" data-act="whole">Watch whole page instead</button>
  `;

  const popover = document.createElement('div');
  popover.className = 'popover';
  popover.innerHTML = `
    <div class="pop-head">
      <span class="pop-label">Selected</span>
      <span class="pop-sel" data-el="sel"></span>
    </div>
    <div class="pop-preview-wrap">
      <span class="pop-cap">Current value</span>
      <div class="pop-preview" data-el="preview"></div>
    </div>
    <div class="pop-actions">
      <button type="button" class="btn-primary" data-act="confirm">Watch this</button>
      <button type="button" class="btn-secondary" data-act="repick">Pick again</button>
    </div>
  `;

  const popSelEl = popover.querySelector('[data-el="sel"]');
  const popPreviewEl = popover.querySelector('[data-el="preview"]');

  shadow.append(style, box, tagLabel, toolbar, popover);
  document.documentElement.appendChild(host);

  function isAutoGeneratedId(id) {
    if (!id) return true;
    if (/^(:r[\w-]+:|ember\d+|react-|yui_|uid-?\d|ext-gen)/i.test(id)) return true;
    if (/^[0-9a-f]{8}-[0-9a-f]{4}-/i.test(id)) return true;
    if (/\d{5,}/.test(id)) return true;
    if (id.length > 20 && /\d/.test(id) && /[A-Z]/.test(id) && /[a-z]/.test(id)) return true;
    return false;
  }

  function isStableClass(cls) {
    if (!cls || cls.length > 40) return false;
    if (/^(active|hover|focus|selected|open|closed|visible|hidden|disabled|ng-|css-|sc-|jsx-)/i.test(cls)) {
      return false;
    }
    if (/\d{4,}/.test(cls)) return false;
    return /^[a-zA-Z_-][a-zA-Z0-9_-]*$/.test(cls);
  }

  function buildShortLabel(el) {
    if (!el || el.nodeType !== 1) return '';
    const tag = el.tagName.toLowerCase();
    if (el.id && !isAutoGeneratedId(el.id)) {
      return `${tag}#${el.id}`;
    }
    const classes = Array.from(el.classList || []).filter(isStableClass).slice(0, 2);
    if (classes.length) {
      return `${tag}.${classes.join('.')}`;
    }
    return tag;
  }

  function isUnique(selector) {
    try {
      return document.querySelectorAll(selector).length === 1;
    } catch {
      return false;
    }
  }

  function nthOfTypeSegment(el) {
    const tag = el.tagName.toLowerCase();
    const parent = el.parentElement;
    if (!parent) return tag;
    const sameTagSiblings = Array.from(parent.children).filter(
      (c) => c.tagName === el.tagName
    );
    if (sameTagSiblings.length <= 1) return tag;
    const idx = sameTagSiblings.indexOf(el) + 1;
    return `${tag}:nth-of-type(${idx})`;
  }

  function buildUniqueSelector(el) {
    if (!el || el.nodeType !== 1) return '';
    if (el === document.body) return 'body';
    if (el === document.documentElement) return 'html';

    if (el.id && !isAutoGeneratedId(el.id)) {
      const idSel = `#${CSS.escape(el.id)}`;
      if (isUnique(idSel)) return idSel;
    }

    const parts = [];
    let node = el;
    while (node && node.nodeType === 1 && node !== document.documentElement) {
      if (node.id && !isAutoGeneratedId(node.id)) {
        const anchor = `#${CSS.escape(node.id)}`;
        if (isUnique(anchor)) {
          parts.unshift(anchor);
          const candidate = parts.join(' > ');
          if (isUnique(candidate)) return candidate;
        }
      }

      const tag = node.tagName.toLowerCase();
      const classes = Array.from(node.classList || [])
        .filter(isStableClass)
        .slice(0, 2)
        .map((c) => `.${CSS.escape(c)}`);

      let seg = classes.length ? `${tag}${classes.join('')}` : tag;

      // Test if seg alone + current tail is already unique
      const testWithClass = [seg, ...parts].join(' > ');
      if (classes.length && isUnique(testWithClass)) {
        return testWithClass;
      }

      // Disambiguate among siblings if needed
      const parent = node.parentElement;
      if (parent) {
        const matchingSibs = Array.from(parent.children).filter((c) => {
          try {
            return c.matches(seg);
          } catch {
            return c.tagName === node.tagName;
          }
        });
        if (matchingSibs.length > 1) {
          seg = nthOfTypeSegment(node);
        }
      }

      parts.unshift(seg);
      const joined = parts.join(' > ');
      if (isUnique(joined)) return joined;

      if (node === document.body) break;
      node = node.parentElement;
    }

    // Fallback: explicit nth-of-type path from body
    const fallback = [];
    let cur = el;
    while (cur && cur.nodeType === 1 && cur !== document.documentElement) {
      if (cur === document.body) {
        fallback.unshift('body');
        break;
      }
      fallback.unshift(nthOfTypeSegment(cur));
      cur = cur.parentElement;
    }
    return fallback.join(' > ');
  }

  function getPreviewText(el) {
    if (!el) return '';
    return String(el.innerText ?? el.textContent ?? '')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 500);
  }

  function updateHighlight(el) {
    if (!el || el.nodeType !== 1 || el === document.documentElement) {
      box.style.display = 'none';
      tagLabel.style.display = 'none';
      return;
    }
    const rect = el.getBoundingClientRect();
    box.style.display = 'block';
    box.style.left = `${rect.left}px`;
    box.style.top = `${rect.top}px`;
    box.style.width = `${Math.max(2, rect.width)}px`;
    box.style.height = `${Math.max(2, rect.height)}px`;

    const tag = el.tagName.toLowerCase();
    const label = buildShortLabel(el);
    const rest = label.startsWith(tag) ? label.slice(tag.length) : label;
    const w = Math.round(rect.width);
    const h = Math.round(rect.height);

    tagLabel.innerHTML = '';
    const tSpan = document.createElement('span');
    tSpan.className = 'tag-name';
    tSpan.textContent = tag;
    tagLabel.appendChild(tSpan);
    if (rest) {
      const rSpan = document.createElement('span');
      rSpan.textContent = rest;
      tagLabel.appendChild(rSpan);
    }
    const dSpan = document.createElement('span');
    dSpan.className = 'tag-dim';
    dSpan.textContent = `| ${w}×${h}`;
    tagLabel.appendChild(dSpan);

    tagLabel.style.display = 'inline-flex';
    const labelRect = tagLabel.getBoundingClientRect();
    const top = rect.top >= labelRect.height + 6 ? rect.top - labelRect.height - 4 : rect.bottom + 4;
    const left = Math.min(
      Math.max(4, rect.left),
      Math.max(4, window.innerWidth - labelRect.width - 4)
    );
    tagLabel.style.top = `${Math.max(4, top)}px`;
    tagLabel.style.left = `${left}px`;
  }

  function positionPopover(el) {
    const rect = el.getBoundingClientRect();
    popover.style.display = 'flex';
    const popRect = popover.getBoundingClientRect();
    let top = rect.bottom + 8;
    if (top + popRect.height > window.innerHeight - 68) {
      top = rect.top - popRect.height - 8;
    }
    if (top < 8) {
      top = Math.max(8, Math.min(window.innerHeight - popRect.height - 68, rect.top + 8));
    }
    const left = Math.min(
      Math.max(8, rect.left),
      Math.max(8, window.innerWidth - popRect.width - 8)
    );
    popover.style.top = `${top}px`;
    popover.style.left = `${left}px`;
  }

  function openConfirm(el) {
    if (!el || el.nodeType !== 1) return;
    lockedEl = el;
    currentEl = el;
    confirmOpen = true;
    updateHighlight(el);

    const shortLabel = buildShortLabel(el);
    const preview = getPreviewText(el);
    popSelEl.textContent = shortLabel;
    popPreviewEl.textContent = preview || '(empty)';
    positionPopover(el);
  }

  function closeConfirm() {
    confirmOpen = false;
    lockedEl = null;
    popover.style.display = 'none';
  }

  function confirmPick(el) {
    const target = el || lockedEl || currentEl;
    if (!target) return;
    const selector = buildUniqueSelector(target);
    const label = buildShortLabel(target) || selector;
    const preview = getPreviewText(target);
    chrome.runtime
      .sendMessage({
        type: 'ew-picked',
        mode: 'element',
        selector,
        label,
        preview,
        url: location.href,
        title: document.title
      })
      .catch(() => {});
    destroy();
  }

  function pickWholePage() {
    const preview = String(document.body?.innerText ?? '')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 500);
    chrome.runtime
      .sendMessage({
        type: 'ew-picked',
        mode: 'page',
        selector: '',
        label: 'Whole page',
        preview,
        url: location.href,
        title: document.title
      })
      .catch(() => {});
    destroy();
  }

  function moveParent() {
    const base = lockedEl || currentEl;
    if (!base) return;
    const parent = base.parentElement;
    if (!parent || parent === document.documentElement) return;
    childStack.push(base);
    currentEl = parent;
    if (confirmOpen) {
      openConfirm(parent);
    } else {
      updateHighlight(parent);
    }
  }

  function moveChild() {
    const base = lockedEl || currentEl;
    if (!base) return;
    const child = childStack.pop() || base.firstElementChild;
    if (!child) return;
    currentEl = child;
    if (confirmOpen) {
      openConfirm(child);
    } else {
      updateHighlight(child);
    }
  }

  function elementAtPoint(x, y) {
    const list = document.elementsFromPoint(x, y);
    for (const el of list) {
      if (el !== host && !host.contains(el) && el !== document.documentElement) {
        return el;
      }
    }
    return null;
  }

  function onMouseMove(e) {
    if (destroyed || confirmOpen) return;
    const el = elementAtPoint(e.clientX, e.clientY);
    if (el && el !== currentEl) {
      currentEl = el;
      childStack = [];
      updateHighlight(el);
    }
  }

  function onClick(e) {
    if (destroyed) return;
    if (e.target === host) return; // Click inside shadow DOM controls
    e.preventDefault();
    e.stopPropagation();
    const el = elementAtPoint(e.clientX, e.clientY) || currentEl;
    if (el) {
      childStack = [];
      openConfirm(el);
    }
  }

  function onKeyDown(e) {
    if (destroyed) return;
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      destroy();
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      e.stopPropagation();
      moveParent();
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      e.stopPropagation();
      moveChild();
    } else if (e.key === 'Enter') {
      e.preventDefault();
      e.stopPropagation();
      if (confirmOpen) {
        confirmPick(lockedEl);
      } else if (currentEl) {
        openConfirm(currentEl);
      }
    }
  }

  function onScrollOrResize() {
    if (destroyed) return;
    const target = lockedEl || currentEl;
    if (target) {
      updateHighlight(target);
      if (confirmOpen) positionPopover(target);
    }
  }

  toolbar.addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-act]');
    if (!btn) return;
    e.stopPropagation();
    const act = btn.dataset.act;
    if (act === 'parent') moveParent();
    else if (act === 'child') moveChild();
    else if (act === 'cancel') destroy();
    else if (act === 'whole') pickWholePage();
  });

  popover.addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-act]');
    if (!btn) return;
    e.stopPropagation();
    const act = btn.dataset.act;
    if (act === 'confirm') confirmPick(lockedEl);
    else if (act === 'repick') closeConfirm();
  });

  document.addEventListener('mousemove', onMouseMove, true);
  document.addEventListener('click', onClick, true);
  document.addEventListener('keydown', onKeyDown, true);
  window.addEventListener('scroll', onScrollOrResize, true);
  window.addEventListener('resize', onScrollOrResize, true);

  function destroy() {
    if (destroyed) return;
    destroyed = true;
    document.removeEventListener('mousemove', onMouseMove, true);
    document.removeEventListener('click', onClick, true);
    document.removeEventListener('keydown', onKeyDown, true);
    window.removeEventListener('scroll', onScrollOrResize, true);
    window.removeEventListener('resize', onScrollOrResize, true);
    host.remove();
    if (window.__ewPicker && window.__ewPicker.destroy === destroy) {
      delete window.__ewPicker;
    }
  }

  // Test/automation hooks in isolated world
  window.__ewPicker = {
    select(el) {
      if (!el || destroyed) return;
      childStack = [];
      openConfirm(el);
    },
    pick(el) {
      if (!el || destroyed) return;
      confirmPick(el);
    },
    getCurrent() {
      return lockedEl || currentEl;
    },
    _debugState() {
      const boxRect = box.getBoundingClientRect();
      const confirmBtn = popover.querySelector('[data-act="confirm"]');
      const confirmBtnRect = confirmBtn ? confirmBtn.getBoundingClientRect() : null;
      return {
        boxVisible: box.style.display !== 'none',
        boxRect: { left: boxRect.left, top: boxRect.top, width: boxRect.width, height: boxRect.height },
        tagLabelText: tagLabel.textContent,
        confirmOpen,
        popSelText: popSelEl.textContent,
        popPreviewText: popPreviewEl.textContent,
        confirmBtnRect: confirmBtnRect
          ? {
              left: confirmBtnRect.left,
              top: confirmBtnRect.top,
              width: confirmBtnRect.width,
              height: confirmBtnRect.height
            }
          : null
      };
    },
    destroy
  };
})();
