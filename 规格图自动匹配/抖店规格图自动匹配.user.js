// ==UserScript==
// @name         抖店规格图自动匹配
// @namespace    local.douyin.spec-image
// @version      0.2.0
// @description  跨店铺规格图匹配：按当前图片顺序选择首个可用规格，不绑定店铺、商品或规格名称，完成后停在面板供检查。
// @match        https://fxg.jinritemai.com/ffa/g/create*
// @run-at       document-idle
// @grant        none
// @noframes
// ==/UserScript==

(() => {
  'use strict';
  if (window.__specImageMatcher) return;
  const visible = el => !!el && el.isConnected && el.getClientRects().length > 0 && getComputedStyle(el).visibility !== 'hidden' && getComputedStyle(el).display !== 'none';
  const all = (root, selector) => [...root.querySelectorAll(selector)];
  const labels = row => all(row, '.ecom-g-select-selection-item-content').map(el => el.textContent.trim());
  const rows = drawer => all(drawer, 'tbody tr[data-row-key]').filter(row => row.querySelector('[role="combobox"]'));
  const findDrawer = () => {
    const found = all(document, '.ecom-g-drawer-open').filter(el => visible(el) && el.querySelector('.ecom-g-drawer-title')?.textContent.trim() === '规格图设置');
    return found.length === 1 ? found[0] : null;
  };
  let running = false, stopped = false, auto = false, status, startButton, ui;
  const attempted = new WeakMap();
  const say = text => { if (status) status.textContent = text; };
  const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
  async function wait(check, message, guard = () => {}, timeout = 8000) {
    const end = Date.now() + timeout;
    while (Date.now() < end) {
      if (stopped) throw Error('已停止，可再次点击继续匹配');
      guard();
      const value = check();
      if (value) return value;
      await sleep(100);
    }
    throw Error(message);
  }
  const signature = drawer => JSON.stringify(rows(drawer).map(row => [row.dataset.rowKey, row.querySelector('img')?.getAttribute('src')]));
  const ready = drawer => {
    const list = rows(drawer);
    return list.length > 0 && !all(drawer, '.ecom-g-spin-spinning, .ecom-g-upload-list-item-uploading, .ecom-g-zform-item-explain-error').some(visible) && list.every(row => {
      const img = row.querySelector('img');
      return img?.complete && img.naturalWidth > 0;
    });
  };
  async function run() {
    if (running) return;
    const drawer = findDrawer();
    if (!drawer) return;
    running = true; stopped = false;
    if (startButton) startButton.disabled = true;
    let done = 0;
    const url = location.href;
    let expected;
    const guard = () => {
      if (findDrawer() !== drawer || location.href !== url) throw Error('页面或规格图面板已变化，已停止');
      if (expected && signature(drawer) !== expected) throw Error('图片列表发生变化，已停止，请检查后重新开始');
    };
    try {
      say('等待图片加载完成…');
      let last = '', since = Date.now();
      await wait(() => {
        const current = signature(drawer);
        if (current !== last || !ready(drawer)) { last = current; since = Date.now(); return false; }
        return Date.now() - since >= 1000;
      }, '图片尚未就绪或有上传错误，请处理后重试', guard, 30000);
      expected = signature(drawer);
      const list = rows(drawer);
      if (list.some(row => !row.querySelector('.ecom-g-select-selector') || !row.querySelector('[role="combobox"]')?.getAttribute('aria-controls'))) {
        throw Error('当前店铺的规格控件结构不兼容，已停止');
      }
      const used = new Set(list.flatMap(labels));
      for (let i = 0; i < list.length; i++) {
        guard();
        if (stopped) throw Error('已停止，可再次点击继续匹配');
        const row = list[i];
        if (labels(row).length) continue;
        row.scrollIntoView({block: 'center'});
        const input = row.querySelector('[role="combobox"]');
        const selector = row.querySelector('.ecom-g-select-selector');
        if (!selector || input.disabled) throw Error(`第 ${i + 1} 行下拉框不可用`);
        if (input.getAttribute('aria-expanded') !== 'true') selector.dispatchEvent(new MouseEvent('mousedown', {bubbles: true, button: 0}));
        const dropdown = await wait(() => {
          const box = document.getElementById(input.getAttribute('aria-controls'))?.closest('.ecom-g-select-dropdown');
          return visible(box) && box;
        }, `第 ${i + 1} 行下拉框未打开`, guard);
        const holder = dropdown.querySelector('.rc-virtual-list-holder');
        if (holder) { holder.scrollTop = 0; holder.dispatchEvent(new Event('scroll', {bubbles: true})); }
        await sleep(120);
        guard();
        if (stopped) throw Error('已停止，可再次点击继续匹配');
        const option = all(dropdown, '.ecom-g-select-item-option').find(el => !el.classList.contains('ecom-g-select-item-option-disabled') && el.getAttribute('aria-disabled') !== 'true' && el.getAttribute('aria-selected') !== 'true');
        if (!option) throw Error(`第 ${i + 1} 行没有可选规格，已停止`);
        const label = option.getAttribute('title') || option.textContent.trim();
        if (!label || used.has(label)) throw Error(`第 ${i + 1} 行首项重复或无名称，已停止`);
        if (labels(row).length) throw Error('检测到手动选择，已停止，请重新开始');
        option.click();
        await wait(() => { const got = labels(row); return got.length === 1 && got[0] === label; }, `第 ${i + 1} 行选择后回读失败`, guard);
        used.add(label); done++;
        input.dispatchEvent(new KeyboardEvent('keydown', {key: 'Escape', code: 'Escape', keyCode: 27, which: 27, bubbles: true}));
        say(`已匹配 ${done} 张；进度 ${i + 1}/${list.length}`);
      }
      say(`完成：本次匹配 ${done} 张，共 ${list.length} 张已选。请检查后手动点“确定”。`);
    } catch (error) {
      auto = false;
      const checkbox = ui?.getElementById('spec-image-auto-toggle');
      if (checkbox) checkbox.checked = false;
      say(`${error.message}（本次已匹配 ${done} 张）`);
    } finally {
      attempted.set(drawer, signature(drawer));
      running = false;
      if (startButton) startButton.disabled = false;
    }
  }
  function mount() {
    const drawer = findDrawer();
    if (!drawer) return;
    if (!drawer.querySelector('#spec-image-matcher-panel')) {
      const panel = document.createElement('div');
      panel.id = 'spec-image-matcher-panel';
      ui = panel.attachShadow({mode: 'open'});
      ui.innerHTML = `<style>
        :host{display:block;margin-bottom:16px;color:#24344a;font:13px/1.6 "Microsoft YaHei",sans-serif}
        *{box-sizing:border-box}section{background:#f5f8fc;border:1px solid #b7cbe4;border-radius:10px;overflow:hidden}
        .body{padding:16px 18px}header{display:flex;gap:12px;align-items:center;justify-content:space-between}
        h2{margin:0;color:#183e76;font-size:18px;font-weight:700;line-height:1.5}.badge{color:#53627a;font-size:12px;white-space:nowrap;background:#eaf0f8;padding:3px 9px;border-radius:4px}
        p{color:#53627a;margin:6px 0 14px;font-size:12px}.summary{display:flex;gap:18px;flex-wrap:wrap;padding:10px 0;border-top:1px solid #dce5ef;border-bottom:1px solid #dce5ef;color:#607289}
        .summary b{font-family:Consolas,monospace;font-size:16px;color:#24344a;margin-left:6px}.summary .done b{color:#166b66}
        .actions{display:flex;gap:8px;margin:14px 0}button{font:inherit;cursor:pointer;border:1px solid #c4d2e4;background:#fff;border-radius:6px;padding:8px 16px;color:#24344a;line-height:1.5}
        button:hover{background:#edf4fc}button.primary{background:#166b66;border-color:#166b66;color:#fff;font-weight:600}button.primary:hover{background:#125954}button:disabled{opacity:.45;cursor:not-allowed}
        button:focus-visible,input:focus-visible{outline:3px solid #8dbbdc;outline-offset:3px}
        .auto{display:flex;align-items:center;justify-content:space-between;gap:12px;cursor:pointer}.auto strong{font-weight:500}.auto small{display:block;color:#607289;font-size:11px}
        input{appearance:none;flex:none;position:relative;width:34px;height:20px;margin:0;border-radius:12px;background:#b6c3d3;cursor:pointer}input:before{content:"";position:absolute;width:14px;height:14px;left:3px;top:3px;background:white;border-radius:50%}input:checked{background:#166b66}input:checked:before{left:17px}
        .status{border-top:1px solid #dce5ef;border-left:3px solid #166b66;padding:10px 15px;background:#eaf1fb;font-size:12px;overflow-wrap:anywhere;color:#36536e}
        @media(max-width:420px){.body{padding:12px}.badge{display:none}.summary{gap:12px}h2{font-size:16px}}
      </style><section aria-label="规格图自动匹配"><div class="body"><header><h2>规格图自动匹配</h2><span class="badge" id="badge">就绪</span></header><p>按图片顺序选择首个可用规格，已选行自动跳过。</p><div class="summary"><span>规格图<b id="total">0</b></span><span class="done">已匹配<b id="done">0</b></span><span>待匹配<b id="remaining">0</b></span></div><div class="actions"><button type="button" class="primary" id="start">匹配剩余规格</button><button type="button" id="stop" disabled>停止</button></div><label class="auto"><span><strong>上传后自动匹配</strong><small>本页有效 · 开启后立即处理剩余图片</small></span><input type="checkbox" role="switch" id="spec-image-auto-toggle" aria-label="上传后自动匹配"></label></div><div class="status" id="status" role="status" aria-live="polite">请确认图片顺序与规格顺序一致，再开始匹配。</div></section>`;
      startButton = ui.getElementById('start'); startButton.onclick = run;
      ui.getElementById('stop').onclick = () => { stopped = true; auto = false; ui.getElementById('spec-image-auto-toggle').checked = false; say('正在停止…'); };
      const check = ui.getElementById('spec-image-auto-toggle'); check.checked = auto;
      check.onchange = () => { auto = check.checked; if (auto) { attempted.delete(drawer); run(); } };
      status = ui.getElementById('status');
      drawer.querySelector('.ecom-g-drawer-body').prepend(panel);
    }
    if (ui) {
      const list = rows(drawer), done = list.filter(row => labels(row).length).length;
      ui.getElementById('total').textContent = list.length;
      ui.getElementById('done').textContent = done;
      ui.getElementById('remaining').textContent = list.length - done;
      ui.getElementById('stop').disabled = !running;
      ui.getElementById('badge').textContent = running ? '匹配中' : done === list.length && list.length ? '待检查' : '就绪';
      if (!running && done === list.length && list.length && !status.textContent.includes('本次')) say('全部规格已选好，请检查图片对应关系后点击下方“确定”。');
    }
    if (auto && !running && rows(drawer).some(row => !labels(row).length) && attempted.get(drawer) !== signature(drawer)) run();
  }
  const timer = setInterval(mount, 700);
  window.__specImageMatcher = {run, stop: () => { stopped = true; auto = false; }, destroy: () => { stopped = true; auto = false; clearInterval(timer); document.getElementById('spec-image-matcher-panel')?.remove(); delete window.__specImageMatcher; }};
  mount();
})();
