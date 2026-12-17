// ==UserScript==
// @name         抖店规格图快速删除
// @namespace    local.doudian.spec-image-cleaner
// @version      1.4.1
// @description  按配置编号智能替换规格图，支持文件夹及多选图片，保留批量上传和删除，备份并重建商品 SKU，核对新 SKUID。提交商品由用户操作。
// @match        https://fxg.jinritemai.com/ffa/g/create*
// @run-at       document-idle
// @grant        none
// @sandbox      raw
// @inject-into  page
// @noframes
// @license      MIT
// ==/UserScript==

(function install(skuTask) {
  'use strict';
  const KEY = 'ddSpecImageCleaner';
  const VERSION = '1.4.1';
  // 旧版先在同一窗口启动时仍需接管删除入口，避免复用旧版确认框。
  if (!skuTask && window[KEY] && !/^1\.(?:[012]\.\d+|3\.[0123]|4\.0(?:-beta\.[12])?)$/.test(window[KEY].version)) return;
  const GROUP = '[id^="skuValue-"]';
  const WRAPPER = '[class*="styles-module_imgWrapper"]';
  const HEADER = '[class*="style_skuNameBox"]';
  const HOST = 'ddsic-toolbar';
  let busy = false;
  let stopped = false;
  let timer = 0;
  let activeDialog = null;
  const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
  const visible = el => !!el?.isConnected && el.getClientRects().length > 0 &&
    getComputedStyle(el).visibility !== 'hidden' && getComputedStyle(el).display !== 'none';
  const text = el => el?.textContent?.trim() || '';
  const images = group => [...group.querySelectorAll(WRAPPER)].filter(el => el.querySelector('picture img'));
  const valueRows = group => [...group.children].filter(row => row.querySelector('input[type="file"]'));
  const rowName = row => row.querySelector('input[type="text"]')?.value?.trim() || '（未命名规格值）';
  const rowImage = row => row.querySelector('picture img');
  const srcOf = img => (img?.getAttribute('src') || '').replace(/^https?:/, '');
  const groupBox = group => group.closest('[class*="style_contentBox"]');
  const header = group => groupBox(group)?.querySelector(HEADER);
  const name = group => group.id.slice('skuValue-'.length) || '当前规格';
  const groupNames = group => [...group.querySelectorAll('input[type="text"]')].map(el => el.value);
  const collator = new Intl.Collator('zh-CN', { numeric: true, sensitivity: 'base' });
  const sortFiles = files => [...files].sort((a, b) => collator.compare(a.name, b.name));
  const isImageFile = file => /^image\//.test(file.type) || /\.(avif|bmp|gif|jpe?g|png|webp)$/i.test(file.name);
  const imageKey = wrapper => {
    const src = wrapper.querySelector('picture img')?.getAttribute('src') || '';
    return src.replace(/^https?:/, '').replace(/~tplv-.*$/, '');
  };
  function imageOwner(element) {
    // 只读取组件归属，确保浮层属于目标图片；不直接写组件状态。
    const key = Object.keys(element || {}).find(key => key.startsWith('__reactFiber'));
    for (let fiber = key && element[key], depth = 0; fiber && depth < 55; fiber = fiber.return, depth++) {
      const props = fiber.memoizedProps;
      if (typeof props?.url === 'string' && typeof props.onDelete === 'function' &&
          Object.prototype.hasOwnProperty.call(props, 'imgList')) return fiber;
    }
    return null;
  }
  // 扩展隔离环境能看到 DOM，但可能看不到页面绑定的 React 属性。
  // 仅在网页中同步核对两个节点，不传递商品数据，也不在网页脚本中点击。
  function checkInPage(wrapper, action) {
    const mark = 'data-ddsic-' + crypto.randomUUID();
    const script = document.createElement('script');
    try {
      wrapper.setAttribute(mark, 'image');
      action.setAttribute(mark, 'action');
      script.textContent = `(() => {
        ${imageOwner.toString()}
        ${matchesOwner.toString()}
        const image = document.querySelector('[${mark}="image"]');
        const action = document.querySelector('[${mark}="action"]');
        document.currentScript.dataset.result = matchesOwner(image, action) ? 'match' : 'reject';
      })();`;
      document.head.append(script);
      if (!script.dataset.result) throw new Error('无法在网页中核验图片归属，请检查脚本执行环境后刷新。');
      return script.dataset.result === 'match';
    } finally {
      script.remove();
      wrapper.removeAttribute(mark);
      action.removeAttribute(mark);
    }
  }
  function sameImageOwner(wrapper, action) {
    return Object.getOwnPropertyNames(wrapper).some(key => key.startsWith('__reactFiber'))
      ? matchesOwner(wrapper, action) : checkInPage(wrapper, action);
  }
  function matchesOwner(wrapper, action) {
    const owner = imageOwner(wrapper);
    const actionOwner = imageOwner(action);
    if (!owner || !actionOwner || owner.memoizedProps.disabled || actionOwner.memoizedProps.disabled) return false;
    return owner === actionOwner || owner.alternate === actionOwner || actionOwner.alternate === owner;
  }
  const locked = group => {
    if (!group?.isConnected) return true;
    // 活动锁定的是规格名称/规格值；规格图的上传、替换和删除有独立状态。
    return images(group).some(wrapper => imageOwner(wrapper)?.memoizedProps.disabled === true);
  };

  const style = document.createElement('style');
  style.id = 'ddsic-style';
  style.textContent = `
    .${HOST}{display:flex;flex-wrap:wrap;align-items:center;gap:8px;margin:6px 0 4px;flex-shrink:0;font:12px/1.5 -apple-system,BlinkMacSystemFont,"Segoe UI","Microsoft YaHei",sans-serif}
    .${HOST} button{appearance:none;background:transparent;border:0;border-radius:4px;color:#df3045;cursor:pointer;font:inherit;white-space:nowrap;padding:4px 6px}
    .${HOST} button:hover{background:#fff0f2;color:#c51e35}
    .${HOST} button:is(.ddsic-upload,.ddsic-update,.ddsic-smart){color:#1966ff}
    .${HOST} button:is(.ddsic-upload,.ddsic-update,.ddsic-smart):hover{background:#eef4ff;color:#0b57e0}
    .${HOST} button:focus-visible{outline:2px solid #1966ff;outline-offset:2px}
    .${HOST} button[aria-disabled="true"]{color:#969ba3;cursor:not-allowed}
    .${HOST} button[aria-disabled="true"]:hover{background:transparent;color:#969ba3}
    .${HOST} .ddsic-count{color:#858b94;font-size:11px;white-space:nowrap}
    #ddsic-dialog{border:0;border-radius:12px;padding:0;width:420px;max-width:calc(100vw - 32px);box-shadow:0 16px 56px #0003;color:#252a34;font:14px/1.7 -apple-system,BlinkMacSystemFont,"Segoe UI","Microsoft YaHei",sans-serif}
    #ddsic-dialog::backdrop{background:#0005}
    #ddsic-dialog .ddsic-body{padding:22px 24px 18px}
    #ddsic-dialog h3{margin:0 0 12px;font-size:17px;font-weight:600}
    #ddsic-dialog p{margin:8px 0;white-space:pre-line;overflow-wrap:anywhere}
    #ddsic-dialog .ddsic-note{color:#7c828c;font-size:12px}
    #ddsic-dialog .ddsic-footer{display:flex;justify-content:flex-end;gap:10px;border-top:1px solid #edf0f3;padding:12px 20px}
    #ddsic-dialog button{border:1px solid #dcdfe5;border-radius:6px;background:#fff;color:#333;padding:6px 16px;cursor:pointer;font:inherit}
    #ddsic-dialog button.ddsic-danger{background:#e3384f;border-color:#e3384f;color:#fff}
    #ddsic-dialog button.ddsic-primary{background:#1966ff;border-color:#1966ff;color:#fff}
    #ddsic-dialog button:disabled{opacity:.55;cursor:default}
    #ddsic-dialog progress{display:block;width:100%;height:8px;accent-color:#e3384f;margin:16px 0}
    #ddsic-dialog :is(button,.ddsic-check):focus-visible{outline:2px solid #1966ff;outline-offset:2px}
    #ddsic-dialog .ddsic-selection{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:4px 12px;margin-top:10px;color:#535b68;font-size:13px}
    #ddsic-dialog .ddsic-selection button{border:0;color:#1557cb;padding:6px 8px;min-height:44px}
    #ddsic-dialog .ddsic-list{max-height:min(280px,40vh);overflow:auto;border:1px solid #e4e7ec;border-radius:8px;background:#f7f8fa}
    #ddsic-dialog .ddsic-choice{box-sizing:border-box;display:flex;align-items:center;gap:10px;min-height:44px;padding:6px 10px;cursor:pointer}
    #ddsic-dialog .ddsic-list .ddsic-choice+.ddsic-choice{border-top:1px solid #e4e7ec}
    #ddsic-dialog .ddsic-choice:hover{background:#eef4ff}
    #ddsic-dialog .ddsic-check{appearance:auto;width:16px;height:16px;margin:0;flex:none;accent-color:#1966ff;cursor:pointer}
    #ddsic-dialog .ddsic-choice span{min-width:0;overflow-wrap:anywhere}
    #ddsic-dialog .ddsic-file{display:block;color:#535b68;font-size:12px}
    #ddsic-dialog .ddsic-file:empty{display:none}
    #ddsic-toast{position:fixed;z-index:2147483647;top:84px;left:50%;transform:translateX(-50%);max-width:calc(100vw - 32px);background:#fff;border:1px solid #e4e7ec;box-shadow:0 4px 24px #0002;padding:10px 18px;border-radius:8px;color:#333;font:13px/1.6 "Microsoft YaHei",sans-serif;white-space:pre-line}
  `;
  if (!skuTask) (document.head || document.documentElement).append(style);

  function toast(message) {
    document.getElementById('ddsic-toast')?.remove();
    const el = document.createElement('div');
    el.id = 'ddsic-toast';
    el.role = 'status';
    el.textContent = message;
    document.body.append(el);
    setTimeout(() => el.remove(), 5500);
  }

  function closeDialog() {
    activeDialog?.close();
    activeDialog?.remove();
    activeDialog = null;
  }

  function createDialog(title, message, note) {
    closeDialog();
    const dialog = document.createElement('dialog');
    dialog.id = 'ddsic-dialog';
    dialog.setAttribute('aria-labelledby', 'ddsic-dialog-title');
    dialog.innerHTML = '<div class="ddsic-body"><h3 id="ddsic-dialog-title"></h3><p class="ddsic-message"></p><p class="ddsic-note"></p></div><div class="ddsic-footer"></div>';
    dialog.querySelector('h3').textContent = title;
    dialog.querySelector('.ddsic-message').textContent = message;
    dialog.querySelector('.ddsic-note').textContent = note;
    document.body.append(dialog);
    activeDialog = dialog;
    dialog.showModal();
    return dialog;
  }

  function chooseImageRows(group, targets, files = null) {
    return new Promise(resolve => {
      const dialog = files
        ? createDialog('批量上传规格图', `请在「${name(group)}」勾选 ${files.length} 个规格值。图片按文件名排序，从上到下对应所选规格值。`,
          '已有规格图会被替换。需要保存时，请手动提交商品。')
        : createDialog('批量删除规格图', `请选择「${name(group)}」中要删除图片的规格值。`,
          '需要保存时，请手动提交商品。');
      const list = document.createElement('div');
      list.className = 'ddsic-list';
      const options = targets.map((target, index) => {
        const label = document.createElement('label');
        label.className = 'ddsic-choice';
        const checkbox = document.createElement('input');
        checkbox.type = 'checkbox';
        checkbox.className = 'ddsic-check';
        checkbox.checked = !!files && index < files.length;
        const caption = document.createElement('span');
        caption.textContent = target.label;
        const fileLabel = files && document.createElement('small');
        if (fileLabel) {
          fileLabel.className = 'ddsic-file';
          caption.append(fileLabel);
        }
        label.append(checkbox, caption);
        list.append(label);
        return { target, checkbox, fileLabel };
      });

      const controls = document.createElement('div');
      controls.className = 'ddsic-selection';
      const summary = document.createElement('span');
      summary.role = 'status';
      const selectAll = !files || files.length === targets.length ? document.createElement('input') : null;
      if (selectAll) {
        selectAll.type = 'checkbox';
        selectAll.className = 'ddsic-check';
        const label = document.createElement('label');
        label.className = 'ddsic-choice';
        label.append(selectAll, '全选');
        controls.append(label);
        selectAll.onchange = () => {
          for (const { checkbox } of options) checkbox.checked = selectAll.checked;
          updateSelection();
        };
      } else {
        const clear = document.createElement('button');
        clear.type = 'button';
        clear.textContent = '清空选择';
        controls.append(clear);
        clear.onclick = () => {
          for (const { checkbox } of options) checkbox.checked = false;
          updateSelection();
        };
      }
      controls.append(summary);
      dialog.querySelector('.ddsic-body').append(controls, list);

      const cancel = document.createElement('button');
      cancel.type = 'button';
      cancel.textContent = '取消';
      const confirm = document.createElement('button');
      confirm.type = 'button';
      confirm.className = files ? 'ddsic-primary' : 'ddsic-danger';
      const selected = () => options.filter(({ checkbox }) => checkbox.checked);
      function updateSelection() {
        let count = 0;
        for (const { checkbox, fileLabel } of options) {
          if (fileLabel) fileLabel.textContent = checkbox.checked ? files[count]?.name || '' : '';
          if (checkbox.checked) count++;
        }
        if (selectAll) {
          selectAll.checked = count === targets.length;
          selectAll.indeterminate = count > 0 && count < targets.length;
        }
        summary.textContent = files ? `已选 ${count} 项，需选 ${files.length} 项` : `已选 ${count} / ${targets.length} 项`;
        confirm.disabled = files ? count !== files.length : count === 0;
        confirm.textContent = files ? `上传 ${files.length} 张` : count ? `删除 ${count} 张` : '删除所选';
      }
      const onCancel = event => { event.preventDefault(); finish(null); };
      const finish = result => {
        dialog.removeEventListener('cancel', onCancel);
        if (!result || files) closeDialog();
        resolve(result);
      };
      list.onchange = updateSelection;
      cancel.onclick = () => finish(null);
      confirm.onclick = () => finish(selected().map(({ target }) => target));
      dialog.addEventListener('cancel', onCancel, { once: true });
      dialog.querySelector('.ddsic-footer').append(cancel, confirm);
      updateSelection();
      cancel.focus();
    });
  }

  function pickFiles(folder = false, smart = false) {
    return new Promise(resolve => {
      const input = document.createElement('input');
      input.type = 'file';
      input.accept = 'image/*';
      input.multiple = true;
      if (folder) input.webkitdirectory = true;
      input.style.cssText = 'position:fixed;left:-9999px;top:0;';
      document.body.append(input);
      let settled = false;
      const finish = files => {
        if (settled) return;
        settled = true;
        window.removeEventListener('focus', onFocus);
        input.remove();
        resolve(files);
      };
      const onFocus = () => setTimeout(() => finish([...(input.files || [])]), 300);
      // 选图阶段不触发商品表单的 change 处理。
      input.addEventListener('change', event => { event.stopPropagation(); finish([...(input.files || [])]); }, { once: true });
      input.addEventListener('cancel', () => finish([]), { once: true });

      // Chrome 返回焦点时文件目录可能仍在枚举，必须等 change 或 cancel。
      if (smart) {
        const waiting = createDialog('正在读取图片', '等待浏览器返回选择结果…', '选择文件夹时请在浏览器确认框中允许读取。此时不会上传到抖店。');
        const cancel = document.createElement('button');
        cancel.type = 'button';
        cancel.textContent = '取消';
        cancel.onclick = () => finish([]);
        waiting.oncancel = event => { event.preventDefault(); finish([]); };
        waiting.querySelector('.ddsic-footer').append(cancel);
        waiting.append(input);
      } else window.addEventListener('focus', onFocus, { once: true });
      input.click();
    });
  }

  function visiblePopovers() {
    return [...document.querySelectorAll('.ecom-g-popover')].filter(visible);
  }

  function leave(wrapper) {
    if (!wrapper?.isConnected) return;
    wrapper.dispatchEvent(new MouseEvent('mouseout', { bubbles: true, relatedTarget: document.body }));
    wrapper.dispatchEvent(new MouseEvent('mouseleave', { bubbles: false, relatedTarget: document.body }));
  }

  async function waitUntil(probe, timeout, allowStop, timeoutMessage) {
    const end = Date.now() + timeout;
    while (Date.now() < end) {
      if (allowStop && stopped) throw new Error('操作已停止。');
      const result = probe();
      if (result) return result;
      await sleep(40);
    }
    throw new Error(timeoutMessage);
  }

  async function removeOne(group, resolveWrapper) {
    if (locked(group)) throw new Error('规格图已被平台锁定，无法继续删除。');
    const wrapper = resolveWrapper();
    const oldKey = imageKey(wrapper);
    const beforeCount = images(group).length;
    if (!oldKey) throw new Error('无法识别规格图，已停止。');
    for (const other of document.querySelectorAll(`${WRAPPER}.ecom-g-popover-open`)) leave(other);
    wrapper.dispatchEvent(new MouseEvent('mouseover', { bubbles: true, relatedTarget: document.body }));
    wrapper.dispatchEvent(new MouseEvent('mouseenter', { bubbles: false, relatedTarget: document.body }));
    let action;
    try {
      action = await waitUntil(() => {
        if (!wrapper.classList.contains('ecom-g-popover-open')) return null;
        // 图片菜单可能不提供“预览”。只查找属于当前图片的可用删除项，
        // 其他图片的浮层即使尚未关闭，也不参与匹配。
        const actions = new Set();
        for (const popover of visiblePopovers()) {
          for (const label of popover.querySelectorAll('[class*="styles-module_text"]')) {
            if (text(label) !== '删除') continue;
            const candidate = label.parentElement;
            if (!candidate || candidate.closest('[data-kora="删除规格值"]') ||
                candidate.closest('[disabled],[aria-disabled="true"]') || !sameImageOwner(wrapper, candidate)) continue;
            actions.add(candidate);
          }
        }
        return actions.size === 1 ? [...actions][0] : null;
      }, 3000, true, '规格图删除菜单未就绪或无法确认所属图片，已停止。请检查图片菜单后重试。');
      if (stopped) throw new Error('操作已停止。');
      if (locked(group) || !wrapper.isConnected || !group.contains(wrapper) || imageKey(wrapper) !== oldKey ||
          resolveWrapper() !== wrapper || !sameImageOwner(wrapper, action)) {
        throw new Error('页面内容已变化，已停止。请确认规格图后重试。');
      }
      action.click();
      // 已点击的删除先完成计数，再处理停止请求。
      await waitUntil(() => images(group).length === beforeCount - 1, 3000, false,
        '已点击删除，但规格图未清空，已停止。请检查剩余图片后重试。');
    } finally {
      leave(wrapper);
    }
  }

  async function uploadOne(group, row, file, label) {
    const input = row.querySelector('input[type="file"]');
    if (!input) throw new Error(`第 ${label} 个规格值找不到图片上传入口。`);
    const beforeName = rowName(row);
    const before = srcOf(rowImage(row));
    const transfer = new DataTransfer();
    transfer.items.add(file);
    input.files = transfer.files;
    input.dispatchEvent(new Event('change', { bubbles: true }));
    const end = Date.now() + 20000;
    while (Date.now() < end) {
      if (!row.isConnected || !group.contains(row) || rowName(row) !== beforeName) {
        throw new Error('页面内容已变化，已停止。');
      }
      const current = srcOf(rowImage(row));
      if (current && current !== before) return input;
      await sleep(120);
    }
    throw new Error(`第 ${label} 个规格值（${beforeName}）上传超时，请检查图片后重试。`);
  }

  // 只认明确的配置编号；文件排序、页面行号和型号数字均不能作为匹配依据。
  function configNumber(label) {
    const hits = [...label.normalize('NFKC').matchAll(/配置\s*[:#_-]?\s*([\d一二三四五六七八九十百]+)/g)];
    if (hits.length !== 1) return '';
    // 工作台也支持中文配置编号，按规范写法与数字对应。
    const digits = '零一二三四五六七八九';
    if (/^[一二三四五六七八九十百]+$/.test(hits[0][1])) {
      for (let n = 1; n <= 100; n++) {
        const cn = n === 100 ? '一百' : (n >= 20 ? digits[Math.floor(n / 10)] : '') +
          (n >= 10 ? '十' : '') + (n % 10 ? digits[n % 10] : '');
        if (cn === hits[0][1]) return String(n);
      }
      return '';
    }
    if (!/^[1-9]\d{0,5}$/.test(hits[0][1].replace(/^0+(?=\d)/, ''))) return '';
    return String(Number(hits[0][1]));
  }

  function planImages(files, rows) {
    const entries = sortFiles(files).map(file => {
      const base = file.name.normalize('NFKC').replace(/\.[^.]+$/, '');
      const number = configNumber(base);
      const prefix = base.match(/^(\d+)[ _-]+/);
      let reason = '';
      if (!number || !/^(?:\d+[ _-]+)?配置/.test(base)) reason = '没有明确配置编号';
      else if (prefix && Number(prefix[1]) !== Number(number)) reason = '序号与配置编号冲突';
      else if (!/\.(png|jpe?g|webp)$/i.test(file.name) || !file.size || file.size > 5242880) reason = '格式或大小不符';
      return { file, number, reason };
    });
    for (const entry of entries) {
      if (entry.reason) continue;
      const matches = rows.filter(row => row.number === entry.number);
      if (entries.filter(other => other.number === entry.number).length !== 1) entry.reason = '图片编号重复';
      else if (matches.length !== 1) entry.reason = matches.length ? '规格编号重复' : '没有对应规格';
      else if (matches[0].disabled) entry.reason = '上传入口已禁用';
      else entry.target = matches[0];
    }
    // 按配置号显示，避免带前缀与不带前缀的图片混排。
    return entries.sort((a, b) => (Number(a.number) || Infinity) - (Number(b.number) || Infinity));
  }

  // 预览和校验共用单路解码队列。离开视口的任务不再打开文件。
  let decodeTail = Promise.resolve();
  function decodeOne(getFile, use) {
    const task = decodeTail.then(async () => {
      const file = getFile();
      if (!file) return;
      let bitmap;
      try { bitmap = await createImageBitmap(file); }
      catch { throw Error('图片无法解码。'); }
      try { use(bitmap); }
      finally { bitmap.close(); }
    });
    decodeTail = task.catch(() => {});
    return task;
  }

  // 仅给可见行分配小画布。滚出或关闭弹窗时立即释放像素缓冲。
  function previewPool(list) {
    const pending = new Map();
    const files = new WeakMap();
    let closed = false;
    function release(canvas) {
      pending.delete(canvas);
      canvas.width = canvas.height = 0;
    }
    const observer = new IntersectionObserver(changes => {
      for (const { target: canvas, isIntersecting } of changes) {
        if (closed) return;
        if (!isIntersecting) { release(canvas); continue; }
        const token = {};
        pending.set(canvas, token);
        const active = () => !closed && canvas.isConnected && pending.get(canvas) === token;
        decodeOne(() => active() && files.get(canvas), bitmap => {
          if (!active()) return;
          canvas.width = canvas.height = 96;
          const scale = 96 / Math.max(bitmap.width, bitmap.height);
          const w = bitmap.width * scale, h = bitmap.height * scale;
          canvas.getContext('2d').drawImage(bitmap, (96 - w) / 2, (96 - h) / 2, w, h);
        }).catch(() => { if (active()) canvas.title = '预览失败，上传前将再次校验'; });
      }
    }, { root: list });
    return {
      add(file) {
        const canvas = document.createElement('canvas');
        canvas.width = canvas.height = 0;
        canvas.style.cssText = 'width:48px;height:48px;flex:none';
        files.set(canvas, file);
        observer.observe(canvas);
        return canvas;
      },
      close() {
        closed = true;
        observer.disconnect();
        for (const canvas of pending.keys()) release(canvas);
      }
    };
  }

  // 仅在换图已得到远端地址后清理本次写入，避免清空平台仍在处理或用户另选的文件。
  function releaseUploadedFile(input, file, src) {
    if (input?.files?.length === 1 && input.files[0] === file && /^(?:https?:)?\/\//i.test(src)) {
      input.value = '';
    }
  }

  // 文件先在本机预览，确认前不向商品页传递任何文件。
  function smartDialog(group, entries) {
    return new Promise(resolve => {
      const valid = entries?.filter(e => e.target);
      const dialog = createDialog('智能替换规格图 · ' + name(group),
        entries ? '匹配 ' + valid.length + ' 张，跳过 ' + (entries.length - valid.length) + ' 张'
          : '请选择单个商品目录、sku图 文件夹，或多选方图。',
        entries ? '请核对当前商品和规格。选择商品目录时只取 sku图 子目录，完成后请手动提交。'
          : '支持 2_配置2.png、配置12.jpg 等带配置编号的文件。每张不超过 5 MB。');
      let previews;
      const selected = new Set(valid);
      const finish = value => {
        previews?.close();
        selected.clear();
        closeDialog();
        resolve(value);
      };
      const action = (title, fn, primary) => {
        const button = document.createElement('button');
        button.type = 'button';
        if (primary) button.className = 'ddsic-primary';
        button.textContent = title;
        button.onclick = fn;
        dialog.querySelector('.ddsic-footer').append(button);
        return button;
      };
      dialog.oncancel = event => { event.preventDefault(); finish(null); };
      action('取消', () => finish(null));
      if (!entries) {
        action('选择图片', () => finish('files'));
        action('选择文件夹', () => finish('folder'), true);
        return;
      }
      const list = document.createElement('div');
      list.className = 'ddsic-list';
      dialog.querySelector('.ddsic-body').append(list);
      previews = previewPool(list);
      const confirm = action('', () => finish(valid.filter(e => selected.has(e))), true);
      const update = () => {
        confirm.textContent = '确认上传 ' + selected.size + ' 张';
        confirm.disabled = !selected.size;
      };
      for (const entry of entries) {
        const line = document.createElement('label');
        line.className = 'ddsic-choice';
        const desc = document.createElement('span');
        if (entry.target) {
          const box = document.createElement('input');
          box.type = 'checkbox';
          box.className = 'ddsic-check';
          box.checked = true;
          box.onchange = () => { if (box.checked) selected.add(entry); else selected.delete(entry); update(); };
          const thumb = previews.add(entry.file);
          line.append(box, thumb);
          desc.textContent = entry.file.name + ' → ' + (entry.target.src ? '替换 ' : '补图 ') + entry.target.label;
        } else {
          desc.textContent = '跳过 · ' + entry.file.name + ' · ' + entry.reason;
          desc.style.color = '#a84416';
        }
        line.append(desc);
        list.append(line);
      }
      update();
    });
  }

  async function smartRun(group) {
    if (busy || locked(group)) return;
    const url = location.href, id = group.id;
    const targets = valueRows(group).map((row, index) => ({
      index, label: rowName(row), number: configNumber(rowName(row)), src: srcOf(rowImage(row)),
      disabled: row.querySelector('input[type="file"]').matches(':disabled')
    }));
    // 每张上传前重新核对商品、规格顺序和旧图，避免页面变化导致错位。
    const check = () => {
      const rows = valueRows(group);
      if (location.href !== url || group.id !== id || locked(group) || rows.length !== targets.length ||
          rows.some((row, i) => rowName(row) !== targets[i].label)) throw Error('商品、规格或锁定状态变化，请重新匹配。');
      return rows;
    };
    busy = true;
    stopped = false;
    refresh();
    let done = 0, current = '';
    try {
      const mode = await smartDialog(group);
      if (!mode) return;
      const files = await pickFiles(mode === 'folder', true);
      if (!files.length) return;
      check();
      let images = files.filter(isImageFile);
      files.length = 0;
      if (!images.length) throw Error('未找到图片。');
      // 工作台单商品目录里长图和方图同名，只从唯一的 sku图 子目录取图。
      if (mode === 'folder') {
        const paths = images.map(f => f.webkitRelativePath.split('/'));
        if (paths.some(parts => parts.length !== 2)) {
          if (!paths.every(parts => parts.length === 3 && /^(sku图|配置图)$/i.test(parts[1])) ||
              new Set(paths.map(parts => parts[0])).size !== 1 ||
              new Set(paths.filter(parts => /^sku图$/i.test(parts[1])).map(parts => parts[1])).size !== 1)
            throw Error('包含其他子目录，请选择单个商品的 SKU 图文件夹。');
          images = images.filter((_, i) => /^sku图$/i.test(paths[i][1]));
        }
      }
      const plan = planImages(images, targets);
      images.length = 0;
      const chosen = await smartDialog(group, plan);
      plan.length = 0;
      if (!chosen?.length) return;
      const dialog = createDialog('正在替换规格图', '', '保留原规格，上传失败即停止。');
      const stop = document.createElement('button');
      stop.type = 'button';
      stop.textContent = '停止';
      stop.onclick = () => { stopped = true; stop.disabled = true; stop.textContent = '正在停止'; };
      dialog.oncancel = event => { event.preventDefault(); stop.click(); };
      dialog.querySelector('.ddsic-footer').append(stop);
      for (const entry of chosen) {
        const { file, target } = entry;
        entry.file = null;
        current = file.name;
        if (stopped) throw Error('已停止。');
        dialog.querySelector('.ddsic-message').textContent = '已完成 ' + done + ' / ' + chosen.length + ' · ' + current;
        await decodeOne(() => !stopped && file, bitmap => {
          if (bitmap.width !== bitmap.height) throw Error('抖店要求 1:1，请改选 sku图 文件夹中的方图。');
        });
        if (stopped) throw Error('已停止。');
        const row = check()[target.index];
        if (srcOf(rowImage(row)) !== target.src || row.querySelector('input[type="file"]').matches(':disabled'))
          throw Error('目标图或上传权限已变化。');
        // 使用抖店原生覆盖入口，禁止先清空旧图或重建 SKU。
        const input = await uploadOne(group, row, file, target.index + 1);
        await sleep(350);
        const after = srcOf(rowImage(check()[target.index]));
        if (!after || after === target.src) throw Error('未确认图片更新，请检查当前行。');
        releaseUploadedFile(input, file, after);
        done++;
      }
      toast('已更新 ' + done + ' 张规格图，请核对后手动提交商品。');
    } catch (error) {

      // 避免失败提示一闪而过，保留当前文件和失败阶段。
      await new Promise(resolve => {
        const dialog = createDialog('替换未完成', '已完成 ' + done + ' 张。' + current + ' ' + error.message, '请核对当前规格图，商品尚未提交。');
        const ok = document.createElement('button');
        ok.type = 'button';
        ok.className = 'ddsic-primary';
        ok.textContent = '知道了';
        ok.onclick = () => resolve();
        dialog.oncancel = event => { event.preventDefault(); resolve(); };
        dialog.querySelector('.ddsic-footer').append(ok);
      });
    } finally {
      closeDialog();
      busy = stopped = false;
      refresh();
    }
  }

  async function uploadRun(group) {
    if (busy) return;
    if (locked(group)) {
      toast('平台已锁定此商品的规格图，当前无法上传。');
      return;
    }
    const targets = valueRows(group).map((row, index) => ({ index, label: rowName(row) }));
    if (!targets.length) { toast('当前规格组没有可上传的规格值。'); return; }
    const startUrl = location.href;
    const groupId = group.id;
    const checkRows = () => {
      if (location.href !== startUrl || !group.isConnected || group.id !== groupId) {
        throw new Error('商品页面或规格组已变化，已停止。');
      }
      if (locked(group)) throw new Error('规格图已被平台锁定，无法继续上传。');
      const rows = valueRows(group);
      if (rows.length !== targets.length || rows.some((row, index) => rowName(row) !== targets[index].label)) {
        throw new Error('规格值列表已变化，已停止。');
      }
      return rows;
    };
    busy = true;
    stopped = false;
    refresh();
    let total = 0;
    let done = 0;
    let failure = '';
    try {
      const picked = await pickFiles();
      if (!picked.length) return;
      checkRows();
      const files = sortFiles(picked);
      picked.length = 0;
      const invalid = files.filter(file => !isImageFile(file) || file.size > 5 * 1024 * 1024);
      if (invalid.length) {
        toast(`有 ${invalid.length} 张图片格式不支持或超过 5MB：\n${invalid.slice(0, 3).map(file => file.name).join('\n')}${invalid.length > 3 ? '\n…' : ''}`);
        return;
      }
      if (files.length > targets.length) {
        toast(`已选择 ${files.length} 张图片，但「${name(group)}」只有 ${targets.length} 个规格值。`);
        return;
      }
      const selection = await chooseImageRows(group, targets, files);
      if (!selection) return;
      total = selection.length;
      const dialog = createDialog('正在上传规格图', `已上传 0 / ${total} 张`, '请保持页面打开。');
      const progress = document.createElement('progress');
      progress.max = total;
      progress.value = 0;
      dialog.querySelector('.ddsic-body').append(progress);
      const stop = document.createElement('button');
      stop.type = 'button';
      stop.textContent = '停止';
      stop.onclick = () => { stopped = true; stop.disabled = true; stop.textContent = '正在停止'; };
      dialog.addEventListener('cancel', event => { event.preventDefault(); stop.click(); });
      dialog.querySelector('.ddsic-footer').append(stop);
      for (const target of selection) {
        if (stopped) throw new Error('操作已停止。');
        const row = checkRows()[target.index];
        const input = await uploadOne(group, row, files[done], target.index + 1);
        releaseUploadedFile(input, files[done], srcOf(rowImage(row)));
        files[done] = null;
        done++;
        progress.value = done;
        dialog.querySelector('.ddsic-message').textContent = `已上传 ${done} / ${total} 张`;
        await sleep(100);
      }
    } catch (error) {
      failure = error instanceof Error ? error.message : String(error);
      console.warn('[抖店规格图快速删除]', failure);
    } finally {
      closeDialog();
      busy = false;
      stopped = false;
      refresh();
      if (failure) toast(total ? `已上传 ${done} / ${total} 张。\n${failure}` : failure);
      else if (done) toast(`已上传 ${done} 张规格图。需要保存时，请手动提交商品。`);
    }
  }

  async function deleteRun(group) {
    if (busy) return;
    if (locked(group)) {
      toast('平台已锁定此商品的规格图，当前无法删除。');
      return;
    }
    const imageTargets = () => {
      const rows = [...group.children];
      return images(group).map(wrapper => {
        const index = rows.findIndex(row => row.contains(wrapper));
        return { wrapper, index, key: imageKey(wrapper), label: rowName(rows[index]) };
      });
    };
    const targets = imageTargets();
    if (!targets.length) { toast('当前规格组没有已上传的规格图。'); return; }
    const startUrl = location.href;
    const groupId = group.id;
    const originalNames = JSON.stringify(groupNames(group));
    const remaining = [...targets];
    const checkImages = () => {
      if (location.href !== startUrl || !group.isConnected || group.id !== groupId ||
          JSON.stringify(groupNames(group)) !== originalNames) {
        throw new Error('商品页面或规格值列表已变化，已停止。');
      }
      const current = imageTargets();
      if (current.length !== remaining.length || current.some(({ index, key }, position) =>
        index !== remaining[position].index || key !== remaining[position].key)) {
        throw new Error('待处理的规格图发生变化，已停止。');
      }
      return current;
    };
    busy = true;
    stopped = false;
    refresh();
    let total = 0;
    let done = 0;
    let failure = '';
    try {
      const selection = await chooseImageRows(group, targets);
      if (!selection) return;
      total = selection.length;
      const dialog = activeDialog;
      dialog.querySelector('h3').textContent = '正在删除规格图';
      dialog.querySelector('.ddsic-message').textContent = `已删除 0 / ${total} 张`;
      dialog.querySelector('.ddsic-message').role = 'status';
      dialog.querySelector('.ddsic-note').textContent = '请保持页面打开。';
      dialog.querySelector('.ddsic-selection').remove();
      dialog.querySelector('.ddsic-list').remove();
      dialog.querySelector('.ddsic-footer').replaceChildren();
      const progress = document.createElement('progress');
      progress.max = total;
      progress.value = 0;
      dialog.querySelector('.ddsic-body').append(progress);
      const stop = document.createElement('button');
      stop.type = 'button';
      stop.textContent = '停止';
      stop.onclick = () => { stopped = true; stop.disabled = true; stop.textContent = '正在停止'; };
      dialog.addEventListener('cancel', event => { event.preventDefault(); stop.click(); });
      dialog.querySelector('.ddsic-footer').append(stop);
      stop.focus();
      for (const target of selection) {
        if (stopped) throw new Error('操作已停止。');
        const position = remaining.indexOf(target);
        await removeOne(group, () => checkImages()[position].wrapper);
        remaining.splice(position, 1);
        done++;
        checkImages();
        progress.value = done;
        dialog.querySelector('.ddsic-message').textContent = `已删除 ${done} / ${total} 张`;
        await sleep(60);
      }
    } catch (error) {
      failure = error instanceof Error ? error.message : String(error);
      console.warn('[抖店规格图快速删除]', failure);
    } finally {
      closeDialog();
      busy = false;
      stopped = false;
      refresh();
      if (failure) toast(total ? `已删除 ${done} / ${total} 张。\n${failure}` : failure);
      else if (done) toast(`已删除 ${done} 张规格图。需要保存时，请手动提交商品。`);
    }
  }

  const SKU_FIELDS = [
    'price', 'stock_info', 'step_stock_info', 'sku_status', 'code', 'spec_model_code',
    'supplier_id', 'custom_price_switch', 'barcodes', 'confirm_no_barcode', 'outer_sku_id',
    'weight', 'volume', 'suit_num', 'sku_renewal_promotion', 'origin_price', 'gold_process_charge',
    'imei_num', 'quantity_num', 'mobile_service_fee', 'time_card_fulfillment_total_times', 'time_card_price_per_time'
  ];
  const SKU_NOTE = '批量更新SKU';
  const REMOVE_SPEC = '[data-kora="删除规格值"]';
  const ADD_SPEC = '[class*="style_forCreate"] input[type="text"]';
  const isDisabled = el => !el || !!el.closest('[disabled],[aria-disabled="true"]');
  const specGroup = groupName => document.getElementById(`skuValue-${groupName}`);
  const specSwitch = groupName => header(specGroup(groupName))?.querySelector('[data-kora="添加规格图片"] [role="switch"]');
  const specRows = group => [...(group?.children || [])].filter(row => row.querySelector(REMOVE_SPEC));
  const skuProduct = () => new URL(location.href).searchParams.get('product_id') || '';
  const skuKey = productId => `ddsic:sku-update:${productId}`;
  const savedId = id => typeof id === 'string' && /^[1-9]\d{9,}$/.test(id) ? id : '';
  const scalarId = id => typeof id === 'string' || Number.isSafeInteger(id) ? String(id) : '';
  const skuIdOf = row => savedId(scalarId(row.sku_id ?? row.skuId));
  const asNumber = value => value == null || value === '' ? null : Number(value);
  const numericStock = value => Number.isSafeInteger(asNumber(value)) && asNumber(value) >= 0;
  const hasValue = value => value !== '' && value != null &&
    (typeof value !== 'object' || Object.values(value).some(hasValue));

  // 表单值由响应式代理提供，复制成普通数据后再保存或回填。
  function copyFormValue(value) {
    if (Array.isArray(value)) return Array.from(value, copyFormValue);
    if (value && typeof value === 'object') {
      return Object.fromEntries(Object.keys(value).map(key => [key, copyFormValue(value[key])]));
    }
    return value;
  }

  function getSkuEditor(productId) {
    const fibers = new Set();
    const roots = new Set();
    for (const group of document.querySelectorAll(GROUP)) {
      if (!visible(group)) continue;
      const anchors = [group, group.querySelector('input[type="text"]'), group.querySelector(REMOVE_SPEC), header(group)];
      for (const anchor of anchors) {
        if (!anchor) continue;
        const key = Object.getOwnPropertyNames(anchor).find(name => name.startsWith('__reactFiber$'));
        for (let fiber = anchor[key], depth = 0; fiber && depth < 150; fiber = fiber.return, depth++) {
          if (fibers.has(fiber)) break;
          fibers.add(fiber);
          const form = fiber.memoizedProps?.form;
          const address = form?.address?.string;
          if (typeof address === 'string' && /^spec_detail(?:\/|$)/.test(address) &&
              typeof form.root?.nodeArray === 'function') roots.add(form.root);
        }
      }
    }
    if (!roots.size) return null;
    const originals = new Map();
    for (const fiber of fibers) {
      for (let hook = fiber.memoizedState, index = 0; hook && index < 150; hook = hook.next, index++) {
        const editor = hook.memoizedState?.[1]?.[1];
        const original = editor?.originData;
        if (roots.has(editor?.form) && !originals.has(editor.form) && scalarId(original?.product_id) === productId &&
            Array.isArray(original.spec_detail) && Array.isArray(original.sku_detail)) {
          originals.set(editor.form, original);
        }
      }
    }
    if (originals.size > 1) throw new Error('发现多个规格表单，请从商品管理重新打开当前商品。');
    for (const [root, original] of originals) {
      return { root, original, specs: root.nodeArray('spec_detail'), skus: root.nodeArray('sku_detail') };
    }
    return null;
  }

  function captureSkus(rawGroups, rawRows) {
    const groups = Array.from(rawGroups || []).filter(group => !group.is_default).map(group => ({
      name: group.name,
      values: copyFormValue(Array.from(group.spec_values || []))
    }));
    const nameIds = new Set();
    const valuesById = new Map();
    for (const group of groups) {
      if (!group.name || nameIds.has(group.name) || !group.values.length) throw new Error('规格分组为空或名称重复。');
      nameIds.add(group.name);
      const names = new Set();
      for (const value of group.values) {
        const id = scalarId(value.id);
        if (!id || valuesById.has(id) || !value.name || names.has(value.name)) {
          throw new Error(`「${group.name}」有无法识别或重复的规格值。`);
        }
        names.add(value.name);
        valuesById.set(id, { group: group.name, name: value.name });
      }
    }
    const expectedRows = groups.reduce((count, group) => count * group.values.length, 1);
    if (!groups.length || rawRows?.length !== expectedRows) throw new Error('SKU 表还未读全，或当前规格未形成完整组合。');
    const keys = new Set();
    const rows = Array.from(rawRows, raw => {
      const specs = Array.from(raw.spec_detail_ids || [], id => valuesById.get(scalarId(id)));
      const byGroup = new Map(specs.filter(Boolean).map(spec => [spec.group, spec.name]));
      const names = groups.map(group => byGroup.get(group.name));
      if (specs.length !== groups.length || names.some(name => !name)) throw new Error('无法将 SKU 与完整规格组合对应。');
      const key = JSON.stringify(names);
      if (keys.has(key)) throw new Error(`SKU 组合重复（${names.join(' × ')}）。`);
      keys.add(key);
      return { key, label: names.join(' × '), skuId: skuIdOf(raw), data: copyFormValue(raw) };
    });
    return { groups, rows };
  }

  const editorSnapshot = editor => captureSkus(editor.specs.state.value, editor.skus.state.value);
  const savedSnapshot = editor => captureSkus(editor.original.spec_detail, editor.original.sku_detail);
  const skuGroupNames = snapshot => snapshot.groups.map(group => group.name);
  const skuValueShape = snapshot => snapshot.groups.map(group => [group.name, group.values.map(value => value.name)]);
  const skuIdMap = snapshot => new Map(snapshot.rows.map(row => [row.key, row.skuId]));

  function imageAddress(source) {
    if (!source) return '';
    const url = new URL(source, location.href);
    if (!/^https?:$/.test(url.protocol) || !/^(?:https?:)?\/\//i.test(source)) throw new Error('存在尚未保存的规格图地址。');
    return url.href;
  }

  function skuInventory(data) {
    const presale = data.step_stock_info;
    return [
      asNumber(data.stock_info?.stock_num) ?? 0,
      asNumber(presale?.stock_num) ?? 0,
      Array.from(presale?.multi_delivery_day_stocks || [], step => [
        String(step.time_type ?? step.time_desc ?? ''), asNumber(step.stock_num) ?? 0
      ]).sort(([left], [right]) => left.localeCompare(right))
    ];
  }

  function validateSkuInputs(editor, draft, persisted) {
    const persistedIds = skuIdMap(persisted);
    if (JSON.stringify(skuGroupNames(draft)) !== JSON.stringify(skuGroupNames(persisted)) ||
        draft.rows.some(row => !row.skuId || row.skuId !== persistedIds.get(row.key)) ||
        new Set(draft.rows.map(row => row.skuId)).size !== draft.rows.length || draft.rows.length !== persisted.rows.length) {
      throw new Error('当前 SKU 组合与后台记录不一致，请先从商品管理重新打开商品。');
    }
    if (editor.specs.state.disabled || editor.skus.state.disabled) throw new Error('抖店当前锁定了商品规格或 SKU。');
    if (editor.root.node('area_stock_switcher')?.state.value === true) throw new Error('当前商品开启了区域库存，无法从此表单完整重建库存。');
    for (const group of draft.groups) {
      const dom = specGroup(group.name);
      const rows = specRows(dom);
      if (rows.length !== group.values.length || isDisabled(dom?.querySelector(ADD_SPEC))) {
        throw new Error(`「${group.name}」没有可用的规格值增删控件。`);
      }
      group.pictureSwitch = specSwitch(group.name)?.getAttribute('aria-checked') ?? null;
      for (const [index, value] of group.values.entries()) {
        const row = rows[index];
        const input = row.querySelector('input[type="text"]');
        if (isDisabled(input) || input.value !== value.name || value.name.trim() !== value.name ||
            isDisabled(row.querySelector(REMOVE_SPEC))) throw new Error(`「${group.name} / ${value.name}」无法原样重建。`);
        if (value.img_url) imageAddress(value.img_url);
        if (value.invalid) throw new Error(`「${group.name} / ${value.name}」在抖店已标记为无效。`);
      }
      if (locked(dom)) throw new Error(`「${group.name}」的规格图被抖店锁定。`);
    }
    for (const [index, row] of draft.rows.entries()) {
      const { data, label } = row;
      const current = data.stock_info;
      const presale = data.step_stock_info;
      const buckets = [current, presale, ...(presale?.multi_delivery_day_stocks || [])].filter(Boolean);
      if (asNumber(data.price) == null || !Number.isFinite(asNumber(data.price)) || asNumber(data.price) < 0 ||
          !buckets.some(bucket => numericStock(bucket.stock_num)) ||
          buckets.some(bucket => bucket.stock_num != null && !numericStock(bucket.stock_num))) {
        throw new Error(`「${label}」的价格或库存读取不完整。`);
      }
      const reservation = data.reserved_stock_info;
      if (buckets.some(bucket => bucket.use_cargo_stock || Number(bucket.stock_inc_num || 0) !== 0) ||
          hasValue(data.shop_warehouse) || (reservation?.channel_stock_detail?.length || 0) > 0 ||
          Number(reservation?.channel_stock_num || 0) > 0 || Number(reservation?.promotion_stock_num || 0) > 0) {
        throw new Error(`「${label}」有仓库库存、预留库存或未提交的库存增减，无法原样重建。`);
      }
      for (const key of ['price', 'stock_info', 'step_stock_info']) {
        if (hasValue(data[key]) && editor.skus.children[index]?.node(key)?.state.disabled) {
          throw new Error(`「${label}」的价格或库存被抖店锁定。`);
        }
      }
    }
  }

  function compareSkuContent(before, after, persisted = false) {
    const differences = [];
    if (JSON.stringify(skuValueShape(before)) !== JSON.stringify(skuValueShape(after))) differences.push('规格分组、名称或顺序有差异。');
    for (const [index, group] of before.groups.entries()) {
      for (const value of group.values) {
        const actual = after.groups[index]?.values.find(item => item.name === value.name);
        if (!actual || imageAddress(value.img_url) !== imageAddress(actual.img_url)) {
          differences.push(`「${group.name} / ${value.name}」规格图有差异。`);
        }
      }
    }
    const rows = new Map(after.rows.map(row => [row.key, row]));
    if (before.rows.length !== after.rows.length) differences.push('SKU 组合数量有差异。');
    for (const row of before.rows) {
      const actual = rows.get(row.key)?.data;
      if (!actual) { differences.push(`缺少「${row.label}」。`); continue; }
      const expected = row.data;
      if (asNumber(expected.price) !== asNumber(actual.price)) differences.push(`「${row.label}」价格有差异。`);
      if (JSON.stringify(skuInventory(expected)) !== JSON.stringify(skuInventory(actual)) ||
          (persisted && asNumber(expected.self_sell_stock) != null &&
           asNumber(expected.self_sell_stock) !== asNumber(actual.self_sell_stock))) {
        differences.push(`「${row.label}」库存有差异。`);
      }
      if (String(expected.code ?? '') !== String(actual.code ?? '') ||
          (expected.sku_status != null && expected.sku_status !== actual.sku_status)) {
        differences.push(`「${row.label}」商家编码或 SKU 状态有差异。`);
      }
    }
    return differences;
  }

  function skuDialog(title, message, note, backup, action) {
    return new Promise(resolve => {
      const dialog = createDialog(title, message, note);
      const footer = dialog.querySelector('.ddsic-footer');
      const button = (label, className, handler) => {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = className;
        button.textContent = label;
        button.onclick = handler;
        footer.append(button);
        return button;
      };
      const finish = result => { closeDialog(); resolve(result); };
      const close = button(action ? '取消' : '关闭', '', () => finish(false));
      if (backup) button('下载备份', '', () => {
        const blob = new Blob([JSON.stringify(backup, null, 2)], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url;
        link.download = `抖店SKU-${backup.productId}-${backup.startedAt.slice(0, 10)}.json`;
        link.click();
        setTimeout(() => URL.revokeObjectURL(url), 30000);
      });
      if (action) button(action, 'ddsic-primary', () => finish(true));
      dialog.addEventListener('cancel', event => { event.preventDefault(); finish(false); }, { once: true });
      close.focus();
    });
  }

  function getSpecValues(editor, name) {
    const group = editor.specs.children.find(node => node.state.value?.name === name && !node.state.value.is_default);
    if (!group) throw new Error(`「${name}」的规格组已不存在。`);
    return group.nodeArray('spec_values');
  }

  async function rebuildSkus(editor, snapshot, dialog, startUrl) {
    const setInput = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
    const oldSpecIds = new Set(snapshot.groups.flatMap(group => group.values.map(value => scalarId(value.id))));
    const oldSkuIds = new Set(snapshot.rows.flatMap(row => [row.skuId, scalarId(row.data.id)].filter(Boolean)));
    const measure = dialog.querySelector('.ddsic-message');
    const stillHere = () => {
      if (location.href !== startUrl || !dialog.isConnected) throw new Error('编辑页已切换，请从后台重新打开商品。');
      if (editor.specs.state.disabled || editor.skus.state.disabled) throw new Error('抖店已锁定商品规格或 SKU。');
    };
    const wait = (condition, failure) => waitUntil(() => { stillHere(); return condition(); }, 5000, false, failure);
    let processed = 0;
    for (const group of snapshot.groups) {
      for (let index = group.values.length - 1; index >= 0; index--) {
        stillHere();
        const expected = group.values[index];
        const values = getSpecValues(editor, group.name);
        const row = specRows(specGroup(group.name))[index];
        const button = row?.querySelector(REMOVE_SPEC);
        if (values.state.value?.[index]?.id !== expected.id || row?.querySelector('input[type="text"]')?.value !== expected.name ||
            isDisabled(button)) throw new Error(`「${group.name} / ${expected.name}」删除控件已变化。`);
        measure.textContent = `正在清空原规格值，已处理 ${processed} 项。`;
        button.click();
        await wait(() => values.state.value?.length === index, `「${group.name} / ${expected.name}」未删除。`);
        processed++;
      }
    }
    await wait(() => Array.from(editor.skus.state.value || []).every(row => !oldSkuIds.has(skuIdOf(row)) &&
      !oldSkuIds.has(scalarId(row.id)) && Array.from(row.spec_detail_ids || []).every(id => !oldSpecIds.has(scalarId(id)))),
    '原 SKU 仍在表单中，已停止重建。');
    processed = 0;
    for (const group of snapshot.groups) {
      const values = getSpecValues(editor, group.name);
      for (const [index, value] of group.values.entries()) {
        stillHere();
        const input = specGroup(group.name)?.querySelector(ADD_SPEC);
        if (isDisabled(input) || input.value || (values.state.value?.length ?? 0) !== index) {
          throw new Error(`「${group.name}」的新增规格值控件已变化。`);
        }
        measure.textContent = `正在重建原规格值，已添加 ${processed} 项。`;
        setInput.call(input, value.name);
        input.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: value.name }));
        await sleep(40);
        stillHere();
        if (!input.isConnected || input.value !== value.name || isDisabled(input)) throw new Error(`「${value.name}」输入后未就绪。`);
        input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', keyCode: 13, which: 13, bubbles: true, cancelable: true }));
        await wait(() => values.state.value?.length === index + 1 && values.state.value[index]?.name === value.name,
          `「${group.name} / ${value.name}」未添加。`);
        processed++;
      }
    }
    const skuCount = snapshot.rows.length;
    await wait(() => editor.skus.state.value?.length === skuCount && editor.skus.children.length === skuCount,
      `抖店未生成预期的 ${skuCount} 个 SKU 组合。`);
    const fresh = editorSnapshot(editor);
    if (JSON.stringify(skuValueShape(fresh)) !== JSON.stringify(skuValueShape(snapshot)) ||
        fresh.groups.some(group => group.values.some(value => oldSpecIds.has(scalarId(value.id)))) ||
        fresh.rows.some(row => row.skuId || !row.data.id || oldSkuIds.has(scalarId(row.data.id)))) {
      throw new Error('抖店仍在沿用旧的规格或 SKU 标识，已停止。');
    }
    measure.textContent = '正在恢复规格图、价格和库存。';
    for (const group of snapshot.groups) {
      stillHere();
      const toggle = specSwitch(group.name);
      if (group.pictureSwitch != null && toggle?.getAttribute('aria-checked') !== group.pictureSwitch) {
        if (isDisabled(toggle)) throw new Error(`「${group.name}」的规格图开关无法恢复。`);
        toggle.click();
        await wait(() => specSwitch(group.name)?.getAttribute('aria-checked') === group.pictureSwitch,
          `「${group.name}」的规格图开关未恢复。`);
      }
      const values = getSpecValues(editor, group.name);
      for (const [index, value] of group.values.entries()) {
        const node = values.children[index];
        for (const field of ['img_url', 'remark']) {
          if (!hasValue(value[field])) continue;
          const fieldNode = node?.node(field);
          if (!fieldNode?.setValue || fieldNode.state.disabled) throw new Error(`「${value.name}」无法恢复原规格图或备注。`);
          fieldNode.setValue(copyFormValue(value[field]), SKU_NOTE);
        }
      }
    }
    const originalRows = new Map(snapshot.rows.map(row => [row.key, row]));
    for (const [index, row] of fresh.rows.entries()) {
      stillHere();
      const original = originalRows.get(row.key);
      const node = editor.skus.children[index];
      if (!original || node.state.value?.id !== row.data.id) throw new Error(`「${row.label}」在回填时发生变化。`);
      for (const field of SKU_FIELDS) {
        if (!hasValue(original.data[field])) continue;
        const target = node.node(field);
        if (!target?.setValue || target.state.disabled) throw new Error(`「${row.label}」无法恢复字段 ${field}。`);
        target.setValue(copyFormValue(original.data[field]), SKU_NOTE);
      }
    }
    await sleep(250);
    stillHere();
    const final = editorSnapshot(editor);
    const differences = compareSkuContent(snapshot, final);
    if (differences.length) throw new Error(differences.slice(0, 4).join('\n'));
    if (final.rows.some(row => row.skuId || oldSkuIds.has(scalarId(row.data.id)))) throw new Error('回填后出现旧的 SKU 标识。');
  }

  async function checkSkuUpdate(editor, backup) {
    const saved = savedSnapshot(editor);
    const after = skuIdMap(saved);
    const oldIds = new Set(backup.before.rows.map(row => row.skuId));
    const mappings = backup.before.rows.map(row => ({
      spec: row.label, oldSkuId: row.skuId, newSkuId: after.get(row.key) || ''
    }));
    const distinctNew = new Set(mappings.map(map => map.newSkuId).filter(id => id && !oldIds.has(id)));
    const count = mappings.length;
    const differences = compareSkuContent(backup.before, saved, true);
    const allNew = distinctNew.size === count && !differences.length;
    const allOld = !distinctNew.size && mappings.every(row => row.oldSkuId === row.newSkuId);
    if (allNew) {
      backup.result = { checkedAt: new Date().toISOString(), mappings };
      localStorage.setItem(skuKey(backup.productId), JSON.stringify(backup));
    }
    if (allOld) {
      const editorIds = skuIdMap(editorSnapshot(editor));
      const canRetry = editorIds.size === count && backup.before.rows.every(row => editorIds.get(row.key) === row.skuId);
      return skuDialog('后台仍是原 SKUID', `当前后台显示 ${count} 个原 SKUID。${backup.error ? `\n上次执行提示：${backup.error}` : ''}`,
        '手动提交后，请从商品管理重新打开编辑页，再点「批量更新SKU」核对。', backup, canRetry ? '重新执行' : undefined);
    }
    if (allNew) {
      return skuDialog('新 SKUID 核验通过', `${count} / ${count} 个组合已换成新的 SKUID。规格图、价格和库存均已核对。`,
        '下载备份可查看各规格组合的新旧 SKUID 对照。', backup, '再次更新');
    }
    const stale = mappings.filter(row => !row.newSkuId || oldIds.has(row.newSkuId)).map(row => `「${row.spec}」仍是旧号或缺少 SKUID。`);
    await skuDialog('新 SKUID 核验有差异', [
      `${distinctNew.size} / ${count} 个组合有不同于原记录的新 SKUID。`, ...[...stale, ...differences].slice(0, 6)
    ].join('\n'), '备份保留了原规格和 SKU 数据，可用于逐项比对。', { ...backup, check: { mappings, differences } });
    return false;
  }

  async function updateSkus(productId) {
    const key = skuKey(productId);
    let backup;
    let started = false;
    const startUrl = location.href;
    try {
      const editor = await waitUntil(() => {
        if (location.href !== startUrl) throw new Error('编辑页已切换，请重新点击批量更新SKU。');
        return getSkuEditor(productId);
      }, 4000, false, '未能识别当前商品的规格表单。请从商品管理重新打开编辑页。');
      const previous = JSON.parse(localStorage.getItem(key) || 'null');
      if (previous && !await checkSkuUpdate(editor, previous)) return;
      const before = editorSnapshot(editor);
      validateSkuInputs(editor, before, savedSnapshot(editor));
      backup = { version: 1, productId, startedAt: new Date().toISOString(), before };
      const originalForm = JSON.stringify(before);
      const numImages = before.groups.reduce((sum, group) => sum + group.values.filter(value => value.img_url).length, 0);
      const willRun = await skuDialog(SKU_NOTE, `将重建当前商品的 ${before.groups.length} 组规格、${before.rows.length} 条 SKU 和 ${numImages} 张规格图。`,
        '确认后先保存备份，再清空并重建表单。核对通过后由你手动提交，新 SKUID 以后台复查为准。', backup, '开始重建');
      if (!willRun) return;
      if (location.href !== startUrl || getSkuEditor(productId)?.root !== editor.root) throw new Error('确认期间规格表单已变化，请重新点击。');
      const current = editorSnapshot(editor);
      validateSkuInputs(editor, current, savedSnapshot(editor));
      if (JSON.stringify(current) !== originalForm) throw new Error('确认期间规格或 SKU 数据已变化。请重新点击。');
      localStorage.setItem(key, JSON.stringify(backup));
      started = true;
      const dialog = createDialog('正在批量更新SKU', '正在清空原规格值。', '请保持当前页面打开。');
      dialog.addEventListener('cancel', event => event.preventDefault());
      await rebuildSkus(editor, before, dialog, startUrl);
      await skuDialog('SKU 已重建，等待提交', `${before.rows.length} 条 SKU 已按原规格回填并核对。表单中的旧 SKUID 已清空。`,
        '请检查并手动提交商品。提交后从商品管理重新打开编辑页，再点「批量更新SKU」核对新 SKUID。', backup);
    } catch (error) {
      const failure = error instanceof Error ? error.message : String(error);
      if (!started) { toast(failure); return; }
      backup.error = failure;
      try { localStorage.setItem(key, JSON.stringify(backup)); } catch { /* 首次保存的备份仍可下载。 */ }
      await skuDialog('SKU 重建中断', failure, '请先从后台重新打开商品，再使用备份核对当前规格和库存。', backup);
    } finally {
      closeDialog();
    }
  }

  // 部分管理器仍将脚本隔离。只在点击后临时运行同一份 SKU 流程，
  // 让表单查找、二次校验和回填持有同一网页中的 React 节点，不跨环境复制表单。
  function runPageSkuUpdate(productId) {
    const script = document.createElement('script');
    const done = new Promise(resolve => script.addEventListener('ddsic-done', resolve, { once: true }));
    try {
      script.textContent = `(${install.toString()})({ script: document.currentScript, productId: '${productId}' });`;
      document.head.append(script);
      if (script.dataset.started === 'yes') return done;
    } catch { /* 网页禁止执行时保持表单不变。 */ }
    finally { script.remove(); }
    toast('无法在网页中读取规格表单，请检查脚本管理器的网页执行权限后刷新。');
  }

  async function runSkuUpdate() {
    if (busy) return;
    const startUrl = location.href;
    const productId = savedId(skuProduct());
    if (!productId) { toast('请从商品管理打开已发布商品的编辑页。'); return; }
    busy = true;
    refresh();
    try {
      // 在申请商品锁之前切换环境，避免重复申请同一把锁。
      if (!skuTask && ![...document.querySelectorAll(GROUP)].some(group =>
        Object.getOwnPropertyNames(group).some(key => key.startsWith('__reactFiber$')))) {
        await runPageSkuUpdate(productId);
        return;
      }
      if (navigator.locks) {
        await navigator.locks.request(skuKey(productId), { ifAvailable: true }, lock => {
          if (location.href !== startUrl) return toast('编辑页已切换，请重新点击批量更新SKU。');
          if (lock) return updateSkus(productId);
          toast('此商品正在另一个标签页处理。');
        });
      } else await updateSkus(productId);
    } finally {
      busy = false;
      refresh();
    }
  }

  // 临时任务不挂工具栏或全局监听，只向原脚本通知结束。
  if (skuTask) {
    const { script, productId } = skuTask;
    if (skuProduct() !== productId) return;
    script.dataset.started = 'yes';
    runSkuUpdate().finally(() => script.dispatchEvent(new Event('ddsic-done')));
    return;
  }

  function refresh() {
    if (skuTask) return;
    const activeHosts = new Set();
    const isProductEditor = !!savedId(skuProduct());
    for (const group of document.querySelectorAll(GROUP)) {
      const box = groupBox(group);
      const head = box?.querySelector(HEADER);
      if (!head) continue;
      const switchArea = head.querySelector('[data-kora="添加规格图片"]');
      const uploadText = [...head.querySelectorAll('span')].find(el => el.childElementCount === 0 && text(el) === '批量上传规格图');
      if (!switchArea && !uploadText) continue;
      const isLocked = locked(group);
      // 切换规格类型时表头会复用，group.id 会改变；每个规格组只复用一个工具栏。
      const hosts = [...box.querySelectorAll(`.${HOST}`)];
      let host = hosts.shift();
      for (const duplicate of hosts) duplicate.remove();
      if (!host) {
        host = document.createElement('span');
        host.className = HOST;
        const uploadButton = document.createElement('button');
        uploadButton.type = 'button';
        uploadButton.className = 'ddsic-upload';
        uploadButton.textContent = '批量上传规格图';
        const deleteButton = document.createElement('button');
        deleteButton.type = 'button';
        deleteButton.className = 'ddsic-delete';
        deleteButton.textContent = '批量删除规格图';
        const count = document.createElement('span');
        count.className = 'ddsic-count';
        host.append(uploadButton, deleteButton, count);
      }
      host.dataset.group = group.id;
      activeHosts.add(host);
      // 单独占一行放在规格值上方，避免挤压表头里的上传开关和排序按钮。
      if (head.nextElementSibling !== host) head.after(host);
      const count = images(group).length;
      const rowCount = valueRows(group).length;
      const [uploadButton, deleteButton] = host.querySelectorAll('button');
      // 将智能模式与原手动批量上传、删除入口分开。
      let smart = host.querySelector('.ddsic-smart');
      if (!smart) {
        smart = document.createElement('button');
        smart.type = 'button';
        smart.className = 'ddsic-smart';
        smart.textContent = '智能替换规格图';
        deleteButton.after(smart);
      }
      smart.setAttribute('aria-disabled', String(isLocked || busy || !rowCount));
      smart.title = '从文件夹或多张图片按配置编号匹配，预览后替换';
      smart.onclick = event => {
        event.preventDefault();
        event.stopPropagation();
        const target = currentGroup();
        if (target && !busy && !isLocked && rowCount) smartRun(target);
      };
      const currentGroup = () => head.closest('[class*="style_contentBox"]')?.querySelector(GROUP);
      uploadButton.onclick = event => {
        event.preventDefault();
        event.stopPropagation();
        const target = currentGroup();
        if (target) uploadRun(target);
      };
      // 删除由下方捕获监听统一处理，避免旧版反复绑定 onclick。
      uploadButton.setAttribute('aria-disabled', String(isLocked || busy || !rowCount));
      uploadButton.title = isLocked ? '平台已锁定规格图，当前无法上传' : rowCount ? `上传本地图片到「${name(group)}」中勾选的规格值` : '当前规格组没有可上传的规格值';
      deleteButton.setAttribute('aria-disabled', String(isLocked || busy || !count));
      deleteButton.title = isLocked ? '平台已锁定规格图，当前无法删除' : count ? `删除「${name(group)}」中勾选的规格图` : '当前规格组没有图片';
      let updateButton = host.querySelector('.ddsic-update');
      if (isProductEditor && activeHosts.size === 1) {
        // 旧版可能在另一个隔离环境里绑定了点击事件，覆盖 onclick 无法解除它。
        if (updateButton?.dataset.version !== VERSION) {
          updateButton?.remove();
          updateButton = document.createElement('button');
          updateButton.dataset.version = VERSION;
          updateButton.type = 'button';
          updateButton.className = 'ddsic-update';
          updateButton.textContent = SKU_NOTE;
          updateButton.title = '重建并核验当前商品的全部 SKU';
          updateButton.onclick = event => {
            event.preventDefault();
            event.stopPropagation();
            runSkuUpdate();
          };
          deleteButton.after(updateButton);
        }
        updateButton.setAttribute('aria-disabled', String(busy));
      } else updateButton?.remove();
      const suffix = host.querySelector('.ddsic-count');
      const value = isLocked ? '规格已锁定' : `${rowCount} 项 · ${count} 张`;
      if (suffix.textContent !== value) suffix.textContent = value;
      for (const button of [uploadButton, deleteButton]) {
        if (button.getAttribute('aria-label') !== button.title) button.setAttribute('aria-label', button.title);
      }
      // 添加规格图关闭时，也保留入口，以便提示当前没有图片。
    }
    for (const host of document.querySelectorAll(`.${HOST}`)) {
      if (!activeHosts.has(host)) host.remove();
    }
  }

  const observer = new MutationObserver(mutations => {
    if (mutations.every(m => {
      const el = m.target.nodeType === Node.ELEMENT_NODE ? m.target : m.target.parentElement;
      return el?.closest(`.${HOST},#ddsic-dialog,#ddsic-toast`);
    })) return;
    // 连续页面更新只合并一次，避免持续重置计时而延迟切换后的状态刷新。
    if (timer) return;
    timer = setTimeout(() => { timer = 0; refresh(); }, 80);
  });
  observer.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['id', 'disabled', 'aria-disabled', 'src'] });
  window.addEventListener('popstate', refresh);
  window.addEventListener('hashchange', refresh);
  // 不同扩展环境共享按钮，但不共享 window。只拦截本工具的删除按钮。
  document.addEventListener('click', event => {
    const button = event.target.closest?.(`.${HOST} button.ddsic-delete`);
    if (!button) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    const group = groupBox(button)?.querySelector(GROUP);
    if (group && group.id === button.closest(`.${HOST}`).dataset.group) deleteRun(group);
  }, true);
  window[KEY] = { version: VERSION, refresh };
  refresh();
})();
