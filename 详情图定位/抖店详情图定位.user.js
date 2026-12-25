// ==UserScript==
// @name         抖店详情图定位 · 工作台接入
// @namespace    local.doudian.detailmap
// @version      0.3.8
// @description  只读核对规格与详情图，双向核验登录账号与工作台版本后回传工作台或本地导出
// @match        https://fxg.jinritemai.com/ffa/*
// @run-at       document-idle
// @grant        GM_getValue
// @grant        GM_setValue
// @grant        GM_xmlhttpRequest
// @connect      127.0.0.1
// @noframes
// ==/UserScript==

(() => {
  'use strict';
  const SCRIPT_ID = 'doudian.detail-map';
  const SCRIPT_NAME = '抖店详情图定位';
  const SCRIPT_VERSION = '0.3.8';
  const MIN_WORKBENCH_VERSION = '0.2.90';
  const BRIDGE_PROTOCOL_VERSION = 2;
  const hostId = 'dd-detail-map-trial-020';
  if (top !== self || document.getElementById(hostId)) return;
  const compareSemver = (a, b) => {
    const parse = v => {
      const m = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/.exec(String(v || '').trim());
      return m ? [+m[1], +m[2], +m[3]] : null;
    };
    const pa = parse(a), pb = parse(b);
    if (!pa || !pb) return NaN;
    for (let i = 0; i < 3; i++) if (pa[i] !== pb[i]) return pa[i] > pb[i] ? 1 : -1;
    return 0;
  };
  const all = (el, selector) => [...el.querySelectorAll(selector)];
  const visible = el => el.getClientRects().length && getComputedStyle(el).visibility !== 'hidden';
  const one = items => items.length === 1 ? items[0] : '';
  const plain = v => typeof v === 'string' ? v.trim() : Number.isSafeInteger(v) ? String(v) : '';
  const product = () => {
    const id = one(new URL(location.href).searchParams.getAll('product_id'));
    return /^\/ffa\/g\/create\/?$/.test(location.pathname) && /^\d+$/.test(id) ? id : '';
  };
  // 不保留临时授权参数、片段、用户信息或内联图片。
  function clean(src) {
    if (!/^(https:)?\/\//i.test(plain(src))) return '';
    try {
      const u = new URL(src, location.href);
      if (u.username || u.password) return '';
      return u.origin + u.pathname;
    } catch { return ''; }
  }
  const srcOf = el => clean(el?.dataset.src || el?.dataset.original || el?.currentSrc || el?.src ||
    (el && getComputedStyle(el).backgroundImage.match(/^url\(["']?([^"')]+)/)?.[1]));
  // 仅同域、同素材路径可共用。保留完整素材名、尺寸及源文件扩展名。
  function key(url) {
    if (!url) return '';
    const u = new URL(url);
    if (!/(^|\.)ecombdimg\.com$/i.test(u.hostname)) return url;
    const path = u.pathname.replace(/^\/obj\/ecom-shop-material\//, '/ecom-shop-material/');
    return path.startsWith('/ecom-shop-material/') ? u.origin + path.replace(/~tplv-[^/]+$/, '') : url;
  }
  function identity() {
    const value = selector => one([...new Set(all(document, selector).filter(visible)
      .map(e => plain(e.value ?? e.dataset.shopName ?? e.textContent)).filter(x => x && x.length <= 100))]);
    // 高级装修隐藏顶栏，仍可读取专属店名节点。多店、标题与正文冲突时不采用任何一个。
    const titles = all(document,'[class*="index_shopTitle__"] [class*="index_userName__"]');
    const names = [...new Set(titles.flatMap(e => [plain(e.title), plain(e.textContent)]).filter(Boolean))];
    const shop = titles.length ? one(names) :
      value('[data-shop-name],header [class*="shopName"],[class*="shop-name"],[class*="shopName-"]');
    // 上市时间字段仅供参考，实际核对以页面链接商品 ID 为准。保留输入框原字符串，隐藏副本冲突或字段为空时不猜值。
    const inputs = all(document,'[attr-field-id="上市时间"] input');
    const shown = inputs.filter(visible);
    const fields = shown.length ? shown : inputs;
    const spu = one([...new Set(fields.map(e => e.value.trim()))]);
    return {
      productId: product(),
      shop: shop.length <= 100 ? shop : '',
      spu: spu.trim() ? spu : ''
    };
  }

  // 与规格图快速删除 1.4.2 共用表单锚点。隔离世界看不到 React 时只传递白名单字段。
  function readForm(id) {
    const str = x => typeof x === 'string' ? x.trim() : Number.isSafeInteger(x) ? String(x) : '';
    for (const el of document.querySelectorAll('[id^="skuValue-"],[id^="skuValue-"] input[type=text]')) {
      if (!el.getClientRects().length) continue;
      const k = Object.getOwnPropertyNames(el).find(s => s.startsWith('__reactFiber$'));
      let f = el[k];
      for (let i = 0; f && i < 150; i++, f = f.return) {
        let h = f.memoizedState;
        for (let j = 0; h && j < 150; j++, h = h.next) {
          const editor = h.memoizedState?.[1]?.[1];
          if (!editor?.form?.nodeArray || !editor.originData?.sku_detail) continue;
          if (str(editor.originData.product_id) !== id) return { mismatch: true };
          const rows = name => Array.from(editor.form.nodeArray(name).state.value);
          return {
            specs: rows('spec_detail').flatMap(g => Array.from(g.spec_values, v => ({
              isDefault: !!g.is_default, group: str(g.name), name: str(v.name), id: str(v.id), image: str(v.img_url).split(/[?#]/)[0]
            }))),
            skus: rows('sku_detail').map(r => ({
              skuId: str(r.sku_id ?? r.skuId), ids: Array.from(r.spec_detail_ids || [], str)
            }))
          };
        }
      }
    }
  }
  function formData(id) {
    try {
      const direct = readForm(id);
      if (direct) return direct;
      const s = document.createElement('script');
      try {
        s.textContent = 'document.currentScript.dataset.result=JSON.stringify((' + readForm.toString() + ')("' + id + '")||null)';
        document.head.append(s);
        return JSON.parse(s.dataset.result || 'null');
      } finally { s.remove(); }
    } catch { return null; }
  }
  function catalog(id) {
    const data = formData(id);
    if (data?.mismatch) throw Error('商品表单仍属其他商品，请刷新页面');
    const dom = all(document, '[id^="skuValue-"]').filter(visible).flatMap(g =>
      [...g.children].filter(r => r.querySelector('input[type=text]')).map(r => ({
        group: g.id.slice(9), name: r.querySelector('input[type=text]').value.trim(),
        image: srcOf(r.querySelector('picture img')), id: ''
      })));
    const isDefault = v => v.isDefault || (v.group === '默认' && v.name === '默认' && !v.image);
    const specs = (data?.specs?.length ? data.specs : dom).filter(v => !isDefault(v)).map(v => ({
      group: plain(v.group), name: plain(v.name), id: plain(v.id),
      image: clean(v.image) || one(dom.filter(d => d.group === v.group && d.name === v.name))?.image || ''
    }));
    const skus = [];
    function add(skuId, values, names) {
      skus.push({skuId: /^[1-9]\d{9,}$/.test(skuId) ? skuId : '', names,
        images: [...new Set(values.map(v => v?.image).filter(Boolean))]});
    }
    for (const r of data?.skus || []) {
      const values = r.ids.filter(x => !data.specs.some(v => v.id === x && isDefault(v))).map(x => x && one(specs.filter(v => v.id === x)));
      add(plain(r.skuId), values, values.map(v => v?.name || ''));
    }
    // DOM 降级只识别明确表头，合并行缺值不向下填充。
    if (!skus.length) for (const t of all(document,'table,.ecom-g-table-wrapper').filter(visible)) {
      if (t.matches('table') && t.closest('.ecom-g-table-wrapper')) continue;
      const heads = all(t,'thead th').map(c => c.textContent.replace(/\s/g,''));
      const idx = heads.findIndex(h => /^SKUID$/i.test(h));
      if (idx < 0) continue;
      for (const row of all(t,'tbody tr').filter(visible)) {
        if (row.cells.length !== heads.length) continue;
        const cells = [...row.cells].map(c => c.textContent.trim());
        if (!/^\d+$/.test(cells[idx])) continue;
        const columns = heads.flatMap((h,i) => specs.some(v => v.group === h) ? [i] : []);
        add(cells[idx], columns.map(i => one(specs.filter(v => v.group === heads[i] && v.name === cells[i]))),
          columns.map(i => cells[i]));
      }
    }
    const shared = [...new Set(specs.map(v => key(v.image)).filter(Boolean))].map(imageKey => ({
      imageKey, skuIds: skus.filter(r => r.images.some(u => key(u) === imageKey)).map(r => r.skuId).filter(Boolean)
    }));
    return {source: data ? '表单' : 'DOM', specs, skus, shared};
  }

  // 只在展开、重新读取和确认时扫描，不长期持有表单或图片节点。
  const media = 'img,[style*="background-image"],[data-src]:not(source)';
  const selector = '[data-detail-images],[class*="detailContent"],[class*="detail-content"],[class*="decorateCanvas"],[class*="editorCanvas"],[class*="editor-content"],[class*="richText"],.ql-editor,.ProseMirror,[contenteditable=true]';
  let area;
  // 两种装修视图都是完整序列，绝不拼接。普通版的占位图保留原位，不挤掉编号。
  function pictures() {
    const docs = [document,...all(document,'iframe').filter(visible).map(f => f.contentDocument).filter(Boolean)];
    const roots = css => docs.flatMap(d => all(d,css)).filter(visible);
    const read = (el,source) => {
      const url = srcOf(el);
      const pending = !url || (el.tagName === 'IMG' && (!el.complete || el.naturalWidth <= 1 || el.naturalHeight <= 1));
      return {url: pending ? '' : url, pending, source};
    };
    function sequence(root,source) {
      return all(root, 'img').filter(visible).map(e => read(e,source));
    }
    if (!area) {
      const advanced = roots('[class*="style_root__"]').filter(el =>
        (el.offsetWidth === 375 || parseFloat(getComputedStyle(el).width) === 375) && el.querySelector('img'));
      const normal = roots('[class*="styles_previewInstanceImgSortableList__"]');
      const a = advanced.map(el => sequence(el,'高级')).filter(rows => rows.length);
      const b = normal.map(el => sequence(el,'普通')).filter(rows => rows.length);
      if (a.length || b.length) {
        const lists = [...a,...b];
        const chosen = lists.find(rows => rows.every(r => !r.pending)) || lists[0];
        const conflict = lists.some(rows => rows.length !== chosen.length || rows.some((r,i) =>
          !r.pending && !chosen[i].pending && key(r.url) !== key(chosen[i].url)));
        return chosen.map(r => ({...r,conflict}));
      }
    }
    const pics = root => all(root,media).filter(e => visible(e) && !e.querySelector('img'));
    const candidates = roots(selector).filter(e => pics(e).length);
    const root = area?.deref() || one(candidates.filter(r => !candidates.some(p => p !== r && p.contains(r))));
    if (!root?.isConnected || !docs.includes(root.ownerDocument) || !visible(root)) return [];
    return pics(root).map(el => read(el,area ? '框选' : '详情'));
  }
  // 工作台按需执行同一脚本，不向网页暴露消息接口或本地存储。
  if (typeof detailMapReadOnly === 'boolean' && detailMapReadOnly) {
    try {
      if (typeof detailMapArea !== 'undefined' && detailMapArea) area = new WeakRef(detailMapArea);
      const detected = identity(), rows = pictures();
      if (!detected.productId) throw Error('请先登录并进入商品编辑页');
      if (!rows.length || rows.some(x => x.conflict)) throw Error('详情图未加载或图序冲突，请打开详情区');
      // 原位保留懒加载槽位，工作台只能展示或补录，不能直接确认保存。
      const loaded = rows.filter(x => !x.pending).length;
      if (loaded < rows.length && typeof detailMapPartial === 'undefined')
        throw Error('详情图未加载，请打开详情区');
      return {schema:'doudian.detail-map.v1', ...detected, detected, ...catalog(detected.productId),
        detailSource:rows[0].source, loaded, pending:loaded < rows.length, manual:false, warnings:['仅含已加载的详情图，请核对总数及顺序'],
        detail:rows.map(({url,pending},i) => ({position:i+1,url,pending,role:'original',number:null}))};
    } catch(e) { return {error:e.message}; }
  }
  const host = document.createElement('div');
  host.id = hostId;
  document.documentElement.append(host);
  const ui = host.attachShadow({mode:'open'});
  const $ = id => ui.getElementById(id);
  ui.innerHTML = `
<style>
:host{all:initial;color-scheme:light;position:fixed;right:12px;bottom:7vh;z-index:2147483644;font:13px/1.55 "Microsoft YaHei",sans-serif;color:#182438}
:host([hidden]),[hidden]{display:none!important}*{box-sizing:border-box}button,input,textarea,select{font:inherit;color:inherit;background:#fff;border:1px solid #d6dee9;border-radius:6px;padding:6px 9px;min-width:0}
button{cursor:pointer;font-weight:600;padding:5px 7px}button:hover{border-color:#1966ff}button:disabled{opacity:1;color:#58677d;background:#f5f7fa;border-color:#d6dee9;border-style:dashed;cursor:not-allowed}
main,#toggle{box-shadow:0 6px 30px #172e5426;background:#fff;border:1px solid #dce3ef;border-radius:12px}
main{width:min(442px,95vw);max-height:89vh;overflow:auto;padding:12px}
header,footer,.line{display:flex;gap:8px;align-items:center;margin-bottom:10px}
.line{gap:5px;margin-bottom:6px;flex-wrap:wrap}#shop,#spu{flex:1}
strong{font-size:17px}b{color:#b42c20;background:#fff0e9;padding:3px 6px;border-radius:4px;font-size:12px}
header{position:sticky;top:-12px;background:#fff;padding:10px 0;margin-top:-10px;z-index:1}
header button:first-of-type{margin-left:auto}summary{cursor:pointer;color:#1655c9}
input{width:100%}input::placeholder{color:#53647b}small,#note{display:block;color:#58677d;font-size:12px;margin:6px 0;overflow-wrap:anywhere}
details{margin:8px 0}pre{white-space:pre-wrap;overflow-wrap:anywhere;max-height:165px;overflow:auto;font:12px/1.6 Consolas,"Microsoft YaHei",sans-serif}
#grid{display:grid;grid-template-columns:repeat(4,1fr);gap:7px;max-height:31vh;overflow:auto;margin:8px 0}
#grid button{position:relative;padding:3px;font-size:12px;overflow:hidden;line-height:1.35}#grid button.selected{box-shadow:inset 0 0 0 2px #fff,0 0 0 2px #6431ac}#grid button.fixed.selected{box-shadow:inset 0 0 0 2px #fff,0 0 0 2px #92400e}#grid button.pulse{animation:ddpulse .75s ease 2}@keyframes ddpulse{0%,100%{transform:scale(1)}50%{transform:scale(.96)}}
#grid .tag{position:absolute;top:4px;right:4px;padding:1px 5px;border-radius:999px;font-size:10px;line-height:1.3;font-weight:700;background:#fff;color:#542297;border:1px solid #532693}
#grid button.fixed .tag{color:#92400e;border-color:#92400e}
#grid .gap-pin{position:absolute;top:4px;left:4px;padding:1px 5px;border-radius:999px;font-size:10px;line-height:1.3;font-weight:700;background:#fff;color:#7c4500;border:1px solid #b45309;cursor:pointer}
#grid .gap-pin.is-gap{background:#92400e;color:#fff;border-color:#78350f}
#grid .cap{display:block;font-size:11px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
img{display:block;width:100%;height:72px;object-fit:contain;background:#f1f4f8;margin-bottom:3px}
.band-0,#preview{background:#1966ff;border-color:#1555c4;color:#fff}.gap{background:#ffe5ad;border-color:#e5bd6c;color:#7c4500}
#count-bar{display:flex;flex-wrap:wrap;align-items:center;gap:6px;margin-bottom:8px;padding:6px 8px;background:#f7f9fc;border:1px solid #dce3ef;border-radius:8px}
.cnt-dot{width:8px;height:8px;border-radius:999px;background:#1966ff;flex:0 0 auto}
.cnt-label{font-size:12px;font-weight:600;color:#182438}
#total-count{width:60px;padding:3px 6px;font-size:13px;font-weight:600;text-align:center;background:#fff;color:#182438}
.cnt-unit{font-size:12px;color:#58677d}
#gap-summary{font-size:12px;font-weight:600;color:#7c4500;background:#ffe5ad;border:1px solid #e5bd6c;border-radius:999px;padding:2px 8px}
#clear-gaps{padding:2px 8px;font-size:12px;background:#fff;border-color:#cbd5e1;color:#182438;margin-left:auto}
#note{color:#9b4600}textarea{width:100%;height:105px;white-space:pre}
footer{position:sticky;bottom:-12px;margin:0;background:#fff;padding:10px 0;border-top:1px solid #e4e7ec}footer button{flex:1}
#review{background:#f2f6fc;padding:9px;border-radius:6px}
#sync-info{flex:1;overflow-wrap:anywhere;font-size:12px;color:#58677d}#sync-info.good{background:#e0f8ec;color:#075338;border:1px solid #b9ecd2;padding:5px 7px;border-radius:6px}
#skip,#empty,#gap-btn{background:#fff7e6;border-color:#e5bd6c;color:#7c4500}#skip b{background:#b42c20;color:#fff}
#gap-btn b{background:#92400e;color:#fff}#gap-btn[aria-pressed=true]{background:#92400e;border-color:#78350f;color:#fff}#gap-btn[aria-pressed=true] b{background:#fff;color:#7c4500}
.fixed{background:#b45309;border-color:#92400e;color:#fff}
#bind{background:#f4ecff;border-color:#cfb5f5;color:#542297}#bind b{background:#6431ac;color:#fff}
#bind[aria-pressed=true],.custom{background:#6431ac;border-color:#532693;color:#fff}#bind[aria-pressed=true] b{background:#fff;color:#542297}
#options{display:flex;flex-direction:column;gap:6px;max-height:220px;overflow:auto}
.skip-group{background:#fff;border:1px solid #dce3ef;border-radius:6px;padding:6px}
.skip-ghead{display:flex;align-items:center;gap:6px;margin-bottom:5px}.skip-gtitle{font-size:12px;color:#182438;margin-right:auto}
.skip-gbtn{font-size:11px;padding:2px 7px;background:#fff7e6;border-color:#e5bd6c;color:#7c4500}.skip-gbtn.restore{background:#e0f8ec;border-color:#b9ecd2;color:#075338}
.skip-glist{display:flex;flex-direction:column;gap:4px}
#options .skip-item{width:100%;text-align:left;font-size:12px;padding:4px 7px;overflow-wrap:anywhere}#options .skip-item.skip-off{background:#ffedc5;border-color:#e5bd6c;color:#703600}
.skip-tag{display:inline-block;background:#92400e;color:#fff;border-radius:4px;padding:0 4px;font-size:11px;line-height:1.4;margin-right:4px}.skip-name{text-decoration:line-through}
#skip-tip{margin:0 0 6px;line-height:1.45}
#changes,#editor,#skips{padding:8px;background:#f7f9fc;border:1px solid #dce3ef;border-radius:8px;margin-bottom:7px}
#changes{background:#f8faff}#editor{background:#faf8ff;border-color:#cfb5f5}#done{background:#182438;border-color:#182438;color:#fff}
.chg-head,.ed-head{display:flex;align-items:center;gap:6px;margin-bottom:5px}.chg-head strong,.ed-head strong{font-size:13px;margin-right:auto}
.chg-head button,.ed-head button{font-size:12px;padding:3px 7px}#ed-hint,#chg-empty{margin:4px 0 0}
#chg-list{display:flex;flex-wrap:wrap;gap:5px;max-height:86px;overflow:auto}
.chip{display:inline-flex;align-items:stretch;border-radius:6px;overflow:hidden;border:1px solid #c4b5fd;background:#faf5ff;max-width:100%}
.chip button{border:0;border-radius:0;padding:3px 7px;font-size:12px;line-height:1.35}
.chip-go{text-align:left;overflow-wrap:anywhere}.chip-del{flex:0 0 auto}
.chip-custom .chip-go{background:#faf5ff;color:#542297}.chip-custom .chip-del{background:#efe4ff;color:#542297;border-left:1px solid #c4b5fd}
.chip-fixed{border-color:#e5bd6c;background:#fff7e6}.chip-fixed .chip-go{background:#fff7e6;color:#7c4500}.chip-fixed .chip-del{background:#ffedc5;color:#703600;border-left:1px solid #e5bd6c}
select{width:100%;padding:5px 8px;margin:2px 0;color:#182438;background:#fff}
</style>
<button id="toggle"><b>测试</b> 详情定位</button>
<main hidden>
<header><strong>详情图定位</strong><b>本地测试 · 只读</b><button id="side">换边</button><button id="close">收起</button></header>
<div id="pid"></div>
<div class="line"><input id="shop" placeholder="店铺全名（必填）" aria-label="店铺"><input id="spu" placeholder="上市时间（仅供参考，按链接 ID 核对）" aria-label="上市时间（仅供参考）"></div>
<div class="line"><span id="sync-info"></span><button id="refresh">刷新同步</button></div>
<details><summary id="stats"></summary><pre id="list"></pre></details>
<div class="line"><button id="scan">重新读取</button><button id="restore">读取已存定位</button></div>
<div class="line"><button id="skip">跳过配置 <b id="skip-num">0</b></button><button id="gap-btn" aria-pressed="false">标间隔图 <b id="gap-num">0</b></button><button id="bind" aria-pressed="false">手工绑定 <b id="bind-num">0</b></button></div>
<section id="skips" hidden><div class="line"><button id="empty" type="button">跳过无 SKU 升级包</button><button id="clear" type="button">清空</button><button id="done" type="button">完成</button></div><small id="skip-tip">「跳过配置」用于工作台多出、抖店无图的项（后续配置会顺位前移）；若抖店有这张图只是不想换，请用「手工绑定 → 固定保护」。</small><div id="options"></div></section>
<small id="hint">滚动装修区加载全部图片，点选首张配置图；中间有分隔图可点「标间隔图」或缩略图角标跳过，后续自动顺移。</small>
<div id="count-bar" role="group" aria-label="配置图数量"><span class="cnt-dot" aria-hidden="true"></span><label class="cnt-label" for="total-count">配置图</label><input id="total-count" type="number" min="1" aria-label="配置图总张数"><span class="cnt-unit">张</span><span id="gap-summary" hidden></span><button id="clear-gaps" type="button" hidden>清除间隔</button></div>
<strong id="origin"></strong><div id="grid"></div>
<section id="changes" hidden><div class="chg-head"><strong id="chg-title"></strong><button id="clear-binds" type="button">全部恢复顺位</button></div><div id="chg-list"></div><small id="chg-empty" hidden>暂未改动，点击上方任意缩略图可指定配置或设为固定保护</small></section>
<section id="editor" hidden><div class="ed-head"><strong id="slot"></strong><button id="auto" type="button">恢复顺位</button><button id="close-ed" type="button">收起</button></div><select id="choice" aria-label="绑定配置"></select><small id="ed-hint">切换选项即实时生效，缩略图与已改动清单同步更新。</small></section>
<details id="edit"><summary>校正顺序或补录图片链接</summary><small>每行一个 HTTPS 链接，按原图顺序排列。应用后重新选首图。</small><textarea id="urls"></textarea><button id="apply">应用顺序</button></details>
<div id="note" role="status"></div>
<div id="review" hidden><pre id="summary"></pre><label><input style="width:auto" type="checkbox" id="ok"> 已核对商品、完整图序、重复图及缺失项</label></div>
<div class="line"><span id="bound"></span><button id="change-pair">更换配对码</button></div>
<footer><button id="preview">预览定位</button><button id="save" disabled>确认保存</button><button id="export" disabled>导出 JSON</button><button id="send" disabled>传工作台</button></footer>
</main>`;
  const panel = ui.querySelector('main');
  let base, info, raw, images, start, manual, pending, timer, route = product();
  let gapPositions = new Set(), gapMode = false;
  const say = s => $('note').textContent = s;
  const json = JSON.stringify;
  function normalizeLayoutBands(rawBands) {
    if (!Array.isArray(rawBands) || !rawBands.length) return null;
    const out = [];
    for (let i = 0; i < rawBands.length; i++) {
      const item = rawBands[i];
      if (!item || typeof item !== 'object') return null;
      const count = item.count;
      const gapAfter = item.gapAfter ?? 0;
      if (!Number.isSafeInteger(count) || count < 1) return null;
      if (!Number.isSafeInteger(gapAfter) || gapAfter < 0) return null;
      out.push({ count, gapAfter: i < rawBands.length - 1 ? gapAfter : 0 });
    }
    return out;
  }
  function bandsFromLegacyCounts(counts) {
    if (!Array.isArray(counts) || counts.length < 1) return null;
    if (counts.length === 2 && counts.every(Number.isSafeInteger) && counts[0] > 0 && counts[1] >= 0) {
      return counts[1] > 0
        ? [{ count: counts[0], gapAfter: 1 }, { count: counts[1], gapAfter: 0 }]
        : [{ count: counts[0], gapAfter: 0 }];
    }
    if (counts.every(n => Number.isSafeInteger(n) && n >= 0)) {
      const pos = counts.filter(n => n > 0);
      if (pos.length) return pos.map((count, i) => ({ count, gapAfter: i < pos.length - 1 ? 1 : 0 }));
    }
    return null;
  }
  function gapsFromBands(startPos, layoutBands) {
    const gaps = new Set();
    if (!startPos || !Array.isArray(layoutBands) || !layoutBands.length) return gaps;
    let pos = startPos;
    for (let i = 0; i < layoutBands.length; i++) {
      const b = layoutBands[i];
      pos += b.count;
      if (i < layoutBands.length - 1 && b.gapAfter > 0) {
        for (let g = 0; g < b.gapAfter; g++, pos++) gaps.add(pos);
      }
    }
    return gaps;
  }
  function restoreTotalAndGaps(saved, startPos) {
    const normBands = normalizeLayoutBands(saved?.layoutBands);
    const legacyBands = normBands ? null : bandsFromLegacyCounts(saved?.counts);
    const bands = normBands || legacyBands;
    const detailGaps = Array.isArray(saved?.detail)
      ? new Set(saved.detail.filter(x => x.role === 'gap' && Number.isSafeInteger(x.position) && (!startPos || x.position > startPos)).map(x => x.position))
      : null;
    const total = bands
      ? bands.reduce((s, b) => s + b.count, 0)
      : Array.isArray(saved?.detail)
        ? saved.detail.filter(x => x.number != null).length
        : 0;
    if (!total) return null;
    const gaps = normBands
      ? gapsFromBands(startPos, normBands)
      : legacyBands && legacyBands.some(b => b.gapAfter > 0)
        ? gapsFromBands(startPos, legacyBands)
        : detailGaps && detailGaps.size
          ? detailGaps
          : new Set();
    return { total, gaps };
  }
  function setTotalCount(n) {
    $('total-count').value = String(Math.max(1, Number.isSafeInteger(n) ? n : 1));
  }
  function readTotalCount() {
    const s = String($('total-count').value ?? '').trim();
    if (!/^\d+$/.test(s)) throw Error('配置图数量须为正整数');
    const n = Number(s);
    if (!Number.isSafeInteger(n) || n < 1) throw Error('配置图数量须为正整数');
    return n;
  }
  function computeLayout(startPos, count, gapsSet, imgLen) {
    if (!startPos) throw Error('请选择首张配置图');
    if (!Number.isSafeInteger(count) || count < 1) throw Error('配置图数量须为正整数');
    const slots = [];
    const usedGaps = [];
    let pos = startPos, placed = 0;
    while (placed < count) {
      if (pos > imgLen) throw Error('配置图越界，请调整首图、数量或间隔图');
      if (pos > startPos && gapsSet.has(pos)) {
        slots.push({ pos, role: 'gap', number: null });
        usedGaps.push(pos);
      } else {
        placed++;
        slots.push({ pos, role: 'v1', number: placed });
      }
      pos++;
    }
    const layoutBands = [];
    let curCount = 0, curGap = 0;
    for (const s of slots) {
      if (s.role === 'v1') {
        if (curGap > 0) {
          layoutBands.push({ count: curCount, gapAfter: curGap });
          curCount = 1;
          curGap = 0;
        } else {
          curCount++;
        }
      } else {
        curGap++;
      }
    }
    if (curCount > 0) layoutBands.push({ count: curCount, gapAfter: 0 });
    return { slots, layoutBands, usedGaps, endPos: pos - 1 };
  }
  function pruneGaps() {
    if (!start) { gapPositions.clear(); return; }
    for (const p of [...gapPositions]) if (p <= start || p > (images?.length || 0)) gapPositions.delete(p);
    try {
      const layout = computeLayout(start, readTotalCount(), gapPositions, images.length);
      gapPositions = new Set(layout.usedGaps);
    } catch {}
  }
  function updateGapUI(activeCount) {
    const n = typeof activeCount === 'number' ? activeCount : gapPositions.size;
    $('gap-num').textContent = String(n);
    $('gap-btn').setAttribute('aria-pressed', String(gapMode));
    $('gap-summary').hidden = !n;
    $('gap-summary').textContent = n ? ('含 ' + n + ' 张间隔图') : '';
    $('clear-gaps').hidden = !n;
  }
  function toggleGap(position) {
    if (!start) return say('请先点选首张配置图，再标记间隔图');
    if (position <= start) return say('间隔图须在首图（第 ' + start + ' 张）之后');
    if (gapPositions.has(position)) {
      gapPositions.delete(position);
      if (synced) handSettings = true;
      paint('已取消第 ' + position + ' 张间隔原图，后续配置已自动前移');
      return;
    }
    if (bindings.some(b => b.position === position)) return say('第 ' + position + ' 张已有手工绑定或固定保护，请先恢复顺位');
    try {
      const cur = computeLayout(start, readTotalCount(), gapPositions, images.length);
      if (position > cur.endPos) return say('仅可标记配置图范围内的分隔图（当前第 ' + (start + 1) + '–' + cur.endPos + ' 张）');
    } catch {}
    gapPositions.add(position);
    if (synced) handSettings = true;
    try {
      computeLayout(start, readTotalCount(), gapPositions, images.length);
      paint('已将第 ' + position + ' 张标为间隔原图，后续配置已自动顺移');
    } catch { paint(); }
  }
  $('total-count').oninput = () => { handCounts = true; paint(); };
  $('gap-btn').onclick = () => {
    if (!gapMode && !start) return say('请先点选首张配置图，再标记间隔图');
    gapMode = !gapMode;
    if (gapMode) {
      editing = false; slot = 0;
      $('editor').hidden = $('skips').hidden = true;
    }
    badges(); markSelected(); renderChanges();
    say(gapMode ? '点击首图之后的缩略图可标为间隔原图（再次点击取消），后续配置自动顺移' : '已退出标间隔图，点缩略图可重选首图');
  };
  $('clear-gaps').onclick = () => {
    gapPositions.clear();
    gapMode = false;
    if (synced) handSettings = true;
    badges();
    paint('已清除全部间隔图');
  };
  function invalidate() {
    pending = null;
    $('review').hidden = $('save').disabled = $('send').disabled = $('export').disabled = true;
    $('ok').checked = false;
    try { plan(); $('send').disabled = !images.length || images.some(x=>x.pending||x.conflict||!x.url); } catch {}
  }
  function close() {
    resetSync();handCounts=false;gapPositions.clear();gapMode=false;
    invalidate();
    area = base = info = images = raw = null;
    for (const id of ['grid','list','stats','summary','pid','origin','note']) $(id).replaceChildren();
    for (const id of ['urls','shop','spu','total-count']) $(id).value = '';
    updateGapUI(0);
    panel.hidden = true;
    $('toggle').hidden = false;
  }
  function sync() {
    const id = product();
    if (id !== route || (base && json(identity()) !== json(base))) close();
    route = id;
    host.hidden = !id;
  }
  function plan() {
    const count = readTotalCount();
    const layout = computeLayout(start, count, gapPositions, images.length);
    const rows = images.map(({url}, i) => ({position:i+1, url, role:'original', number:null}));
    for (const s of layout.slots) {
      rows[s.pos - 1].role = s.role;
      rows[s.pos - 1].number = s.number;
    }
    return bindSlots(rows);
  }
  function paint(msg) {
    invalidate();
    let rows, layout, count;
    try {
      count = readTotalCount();
      layout = computeLayout(start, count, gapPositions, images.length);
      rows = plan();
      if (!msg) {
        const gCount = layout.usedGaps.length;
        say(gCount
          ? '蓝色为配置图（' + count + ' 张），黄色为 ' + gCount + ' 张间隔原图，后续配置已自动顺移'
          : '蓝色为配置图（' + count + ' 张），中间有分隔图可点「标间隔图」或角标跳过');
      }
    }
    catch(e) { if (!msg) say(e.message); }
    if (msg) say(msg);
    updateGapUI(layout ? layout.usedGaps.length : gapPositions.size);
    const list = synced ? active() : [];
    const byPos = new Map(bindings.map(b => [b.position, b]));
    [...$('grid').children].forEach((btn,i) => {
      const r = rows?.[i], n = i+1, b = byPos.get(n);
      const isFixed = r ? !!r.protected : b?.mode === 'protect';
      const isCustom = r ? r.manualBinding === 'config' : b?.mode === 'config';
      const isGap = r ? r.role === 'gap' : (!!start && n > start && gapPositions.has(n));
      const cid = r?.configId || b?.configId;
      const cfg = isCustom
        ? (list.find(c => c.id === cid) || synced?.configs?.find(c => c.id === cid))
        : (r?.number ? slotConfig(r) : null);
      const pulse = btn.classList.contains('pulse');
      const cls = [isFixed ? 'fixed' : isCustom ? 'custom' : isGap ? 'gap' : r?.role === 'v1' ? 'band-0' : ''];
      if (!$('editor').hidden && slot === n) cls.push('selected');
      if (pulse) cls.push('pulse');
      btn.className = cls.filter(Boolean).join(' ');
      const tag = btn.querySelector('.tag');
      if (isFixed || isCustom) { tag.hidden = false; tag.textContent = isFixed ? '保护' : '已改'; }
      else { tag.hidden = true; tag.textContent = ''; }
      const pin = btn.querySelector('.gap-pin');
      const showPin = !!start && n > start && !editing && !isFixed && !isCustom && (r?.role === 'v1' || isGap);
      pin.hidden = !showPin;
      if (showPin) {
        pin.className = 'gap-pin' + (isGap ? ' is-gap' : '');
        pin.textContent = isGap ? '×' : '隔';
        pin.title = isGap ? '点击取消第 ' + n + ' 张间隔原图（后续前移）' : '点击将第 ' + n + ' 张标为间隔原图（后续顺移）';
      }
      btn.title = isFixed
        ? '第 ' + n + ' 张 · 固定保护（原图不替换）'
        : isGap
          ? '第 ' + n + ' 张 · 间隔原图（跳过不替换，点击可取消）'
          : cfg
            ? cfgFullLabel(cfg)
            : (images[i]?.url || '');
      btn.querySelector('.cap').textContent = isFixed
        ? '#'+n+' 固定保护'
        : isCustom
          ? '#'+n+' '+cfgThumbLabel(cfg, r?.number ?? '')
          : n + ' · ' + (isGap ? '间隔' : r?.number ? cfgThumbLabel(cfg, r.number) : n === start ? '首图' : '原图');
    });
    renderChanges();
  }
  function draw() {
    start = 0; slot = 0; gapMode = false; gapPositions.clear();
    $('editor').hidden=true;
    $('origin').textContent = (manual ? '校正' : images[0]?.source || '详情')+' · '+images.length+' 张';
    $('urls').value = images.map(x => x.url).join('\n');
    $('grid').replaceChildren(...images.map(({url},i) => {
      const btn = document.createElement('button');
      // 用普通图片显示脱敏路径，不读取跨域像素，不要求素材 CDN 开放 CORS。
      const img = document.createElement('img');
      img.alt = '待核对';
      img.referrerPolicy = 'no-referrer';
      if (url) img.src = url;
      const pin = document.createElement('span');
      pin.className = 'gap-pin';
      pin.setAttribute('role', 'button');
      pin.hidden = true;
      pin.onclick = e => { e.stopPropagation(); toggleGap(i + 1); };
      const tag = document.createElement('span');
      tag.className = 'tag';
      tag.hidden = true;
      const cap = document.createElement('span');
      cap.className = 'cap';
      btn.title = url;
      btn.append(img,pin,tag,cap);
      btn.onclick = () => {
        if (editing) return editSlot(i + 1);
        if (gapMode) return toggleGap(i + 1);
        start = i + 1;
        pruneGaps();
        paint();
      };
      return btn;
    }));
    paint();
    if (images.some(x => x.conflict)) say('不同装修视图图序不一致，请切换视图或校正');
    else if (images.some(x => x.pending)) say('有占位图，请滚动加载后重新读取');
    if (!images.length) say('未唯一识别详情区，请滚动加载或手动补录');
  }
  function scan() {
    sync();
    if (!route) return;
    invalidate();
    const next = identity();
    $("toggle").title = '';
    const initial = !base;
    info = catalog(route);
    // 以有图的有效规格值计数，多 SKU 共用一个规格值只计一次。
    const count = info.specs.filter(v => v.name && v.image).length;
    webCount=count;
    if (initial) { gapPositions.clear(); setTotalCount(webCount || 1); }
    base = next;
    $("toggle").lastChild.textContent = ' 详情定位';
    panel.hidden = false;
    $('toggle').hidden = true;
    $('pid').textContent = '链接商品 ID　'+route;
    if(initial)$('shop').value = base.shop || $('shop').value;
    // 同商品重读保留手填值，身份变化由 sync 先清空。
    $('spu').value = initial ? base.spu : $('spu').value.trim();
    $('stats').textContent = info.source+' · '+info.specs.length+' 个规格值 / '+info.skus.length+' 个 SKU / '+info.shared.filter(x => x.skuIds.length>1).length+' 张共用图';
    $('list').textContent = JSON.stringify(info,null,2);
    manual = false;
    images = raw = pictures();
    draw();
    if(images.length&&!images.some(x=>x.conflict||x.pending))lookup();
    else { resetSync(); if(!handCounts)setTotalCount(webCount || 1); }
  }
  function checked(fn) {
    return () => {
      try { sync(); if (route) fn(); }
      catch(e) { invalidate(); say(e.message); if (panel.hidden) { $("toggle").title = e.message; $("toggle").lastChild.textContent = " " + e.message; } }
    };
  }
  $('toggle').onclick = $('scan').onclick = checked(() => { area = null; scan(); });
  $('close').onclick = close;
  $('side').onclick = () => {
    const left = host.style.left !== '12px';
    host.style.left = left ? '12px' : 'auto';
    host.style.right = left ? 'auto' : '12px';
  };
  $('apply').onclick = checked(() => {
    const list = $('urls').value.trim().split(/\r?\n/).map(clean);
    if (list.some(x => !x)) throw Error('存在空行或无效 HTTPS 图片链接');
    images = list.map(url => ({url,pending:false}));
    manual = true;
    $('edit').open = false;
    draw();
  });
  for (const id of ['shop','spu','urls']) $(id).oninput = ()=>{
    if(id==='shop'){
      resetSync();
      if(!handCounts)setTotalCount(webCount || 1);
    } else if(id==='spu'&&synced) updateSummary();
    paint();
  };
  const storageKey = () => 'detail.v1.'+json([$('shop').value.trim(),route]);
  function snapshot() {
    if (!base || base.productId !== product() || json(identity()) !== json(base) ||
      json(raw) !== json(pictures()) || json(info) !== json(catalog(route))) throw Error('页面已变化，请重新读取');
    const shop = $('shop').value.trim(), spu = $('spu').value.trim();
    if (!shop) throw Error('请核对并填写店铺全名');
    if (images.some(x => x.conflict)) throw Error('不同装修视图图序不一致，请切换视图或校正');
    if (images.some(x => !x.url || x.pending)) throw Error('有图片未加载，请滚动加载后重新读取或校正链接');
    if ($('urls').value !== images.map(x => x.url).join('\n')) throw Error('请先应用顺序');
    const totalMapped = readTotalCount();
    const layout = computeLayout(start, totalMapped, gapPositions, images.length);
    const layoutBands = layout.layoutBands;
    const detail = plan(), warnings = ['只含已加载内容，请核对总数及图序'];
    if (new Set(images.map(x => key(x.url))).size < images.length) warnings.push('存在重复图片，按位置区分');
    if (!spu) warnings.push('上市时间为空（按链接商品 ID 核对，不影响同步）');
    else if (synced && plain(synced.spu) && spu !== plain(synced.spu)) warnings.push('上市时间与工作台不同（已按链接商品 ID 核对）');
    const ids = info.skus.map(x => x.skuId);
    if (!ids.length || ids.includes('') || new Set(ids).size !== ids.length ||
      info.skus.some(r => !r.names.length || r.names.includes('') || !r.images.length)) warnings.push('SKU 或规格图关系缺失或重复');
    if (manual) warnings.push('图序由人工校正');
    // 上市时间仅作参考保留原值，身份核对以分店和链接商品 ID（productId）为准。
    return {schema:'doudian.detail-map.v1', shop, productId:route, spu, detected:base, ...info,
      ...(synced?{skippedConfigIds:skipped,manualBindings:bindings}:{}),
      detailSource:manual ? '校正' : images[0]?.source, start, counts:[totalMapped,0], layoutBands, manual, detail, warnings};
  }
  $('restore').onclick = checked(() => {
    invalidate();
    const saved = JSON.parse(GM_getValue(storageKey(),'null'));
    if (!saved || saved.shop !== $('shop').value.trim() || saved.productId !== route) throw Error('当前店铺商品无记录');
    if (json(saved.detail.map(x => key(x.url))) !== json(images.map(x => key(x.url)))) throw Error('图序与记录不一致，请先校正');
    const restored = restoreTotalAndGaps(saved, saved.start);
    if (!restored) throw Error('已存定位格式无效');
    start = saved.start;
    setTotalCount(restored.total);
    gapPositions = restored.gaps;
    gapMode = false;
    handCounts = true;
    paint();
  });
  $('preview').onclick = checked(() => {
    invalidate();
    pending = snapshot();
    const p = pending;
    const wbSpu = plain(synced?.spu);
    const spuLine = p.spu
      ? '上市时间（参考）：'+p.spu+(wbSpu && p.spu !== wbSpu
        ? '（与工作台不同，已按链接核对）'
        : !wbSpu && p.spu !== route
          ? '（与链接 ID 不同，以链接核对为准）'
          : '')
      : '上市时间（参考）：为空（按链接核对）';
    $('summary').textContent = [p.shop+' · 链接商品 ID '+route, spuLine, '共 '+images.length+' 张 / '+info.skus.length+' 个 SKU',
      ...p.detail.filter(x => x.role !== 'original').map(x => {
        const cfg = slotConfig(x);
        return '第 '+x.position+' 张 → '+(x.protected
          ? '固定保护（原图不替换）'
          : x.number
            ? (cfg ? cfgFullLabel(cfg) : '配置'+x.number)+(x.manualBinding==='config' ? '（手工）' : '')
            : '保留间隔图');
      })].join('\n');
    say(p.warnings.join('。'));
    $('review').hidden = false;
    panel.scrollTop = panel.scrollHeight;
  });
  $('ok').onchange = () => { $('export').disabled = $('save').disabled = !pending || !$('ok').checked; };
  function confirmData() {
    if (!pending || !$('ok').checked || json(snapshot()) !== json(pending)) throw Error('请重新预览并确认');
    return JSON.stringify({...pending,confirmedAt:new Date().toISOString()},null,2);
  }
  $('save').onclick = checked(() => {
    const value = confirmData();
    GM_setValue(storageKey(),value);
    if (GM_getValue(storageKey()) !== value) throw Error('本地保存回读失败');
    say('已保存在当前脚本的本地存储');
  });
  // 固定本机环回地址：先握手核验登录账号与工作台版本，用户确认后再带确认字段回传。
  // 每次重读和切换身份都使旧请求失效。同步结果只存在于当前商品面板。
  let epoch=0, synced=null, skipped=[], bindings=[], editing=false, slot=0;
  let handCounts=false, handSettings=false, webCount=0;
  // 严格保持工作台原配置顺序，严禁按版本重排。
  const active=()=>synced.configs.filter(c=>!skipped.includes(c.id));
  const isNoSkuUpgradePack=c=>!c.hasSku&&/颜值|升级包/.test(c.name||'');
  function cfgFullLabel(c){
    if(!c)return '';
    const shortName=plain(c.shortName);
    if(shortName)return shortName;
    const baseName=plain(c.name)||(c.number!=null?'配置'+c.number:'');
    return [baseName,plain(c.version),plain(c.hardwareSummary)].filter(Boolean).join(' · ');
  }
  function cfgThumbLabel(c,fallbackNum){
    if(!c)return '配置'+fallbackNum;
    const name=plain(c.name)||(c.number!=null?'配置'+c.number:'配置'+fallbackNum);
    const ver=plain(c.version);
    const dup=ver&&synced?.configs?.some(x=>x.id!==c.id&&plain(x.name)===name&&plain(x.version)!==ver);
    return dup?name+'·'+ver:name;
  }
  function configVersionMeta(c,v=synced){
    const vi=Number.isInteger(c?.versionIndex)?c.versionIndex:0;
    const vNames=Array.isArray(v?.versions)?v.versions:[];
    const allConfigs=Array.isArray(v?.configs)?v.configs:[];
    const distinctKeys=new Set(allConfigs.map(x=>{
      const xVi=Number.isInteger(x?.versionIndex)?x.versionIndex:0;
      const exp=plain(x?.version)||plain(vNames[xVi]);
      return exp?'name:'+exp:'vi:'+xVi;
    }));
    const totalVers=Math.max(vNames.length,distinctKeys.size);
    const explicit=plain(c?.version)||plain(vNames[vi]);
    const fallback=totalVers<=1?'未分版':(vi===0?'一版':vi===1?'二版':'第 '+(vi+1)+' 版');
    const name=explicit||fallback;
    const key=explicit?'name:'+explicit:'vi:'+vi;
    return {versionIndex:vi,name,key};
  }
  function versionRuns(list,v=synced){
    const runs=[];
    for(const c of list||[]){
      const meta=configVersionMeta(c,v);
      const prev=runs[runs.length-1];
      if(prev&&prev.key===meta.key){
        prev.items.push(c);
      }else{
        runs.push({runIndex:runs.length,versionIndex:meta.versionIndex,key:meta.key,name:meta.name,items:[c]});
      }
    }
    return runs.map(r=>({...r,title:r.name+'（'+r.items.length+' 套）'}));
  }
  function syncedRunDescriptors(v,skipIds=[]){
    const skipSet=new Set(skipIds||[]);
    const configs=Array.isArray(v?.configs)?v.configs:[];
    const rawRuns=Array.isArray(v?.versionRuns)?v.versionRuns:null;
    const validRaw=rawRuns&&rawRuns.length&&rawRuns.every(r=>r&&Number.isSafeInteger(r.count)&&r.count>0);
    const rawSum=validRaw?rawRuns.reduce((s,r)=>s+r.count,0):0;
    let desc=null;
    if(validRaw&&rawSum===configs.length){
      let offset=0;
      desc=rawRuns.map((r,runIndex)=>{
        const items=configs.slice(offset,offset+r.count);
        offset+=r.count;
        const meta=configVersionMeta(items[0],v);
        const label=plain(r.version)||plain(r.name)||plain(r.label)||meta.name;
        const key=label?'name:'+label:meta.key;
        return {
          runIndex,versionIndex:Number.isInteger(r.versionIndex)?r.versionIndex:meta.versionIndex,
          key,label,title:label+'（'+items.length+' 套）',
          totalCount:items.length,activeCount:items.filter(c=>!skipSet.has(c.id)).length,items
        };
      });
    }else if(validRaw){
      const activeConfigs=configs.filter(c=>!skipSet.has(c.id));
      if(rawSum===activeConfigs.length){
        let offset=0;
        desc=rawRuns.map((r,runIndex)=>{
          const items=activeConfigs.slice(offset,offset+r.count);
          offset+=r.count;
          const meta=configVersionMeta(items[0],v);
          const label=plain(r.version)||plain(r.name)||plain(r.label)||meta.name;
          const key=label?'name:'+label:meta.key;
          return {
            runIndex,versionIndex:Number.isInteger(r.versionIndex)?r.versionIndex:meta.versionIndex,
            key,label,title:label+'（'+items.length+' 套）',
            totalCount:items.length,activeCount:items.length,items
          };
        });
      }
    }
    if(!desc){
      desc=versionRuns(configs,v).map(r=>({
        runIndex:r.runIndex,versionIndex:r.versionIndex,key:r.key,label:r.name,title:r.title,
        totalCount:r.items.length,activeCount:r.items.filter(c=>!skipSet.has(c.id)).length,items:r.items
      }));
    }
    const interleaved=new Set(desc.map(d=>d.key)).size<desc.length;
    return Object.assign(desc,{interleaved});
  }
  function safeAutoSkips(v){
    if(!v?.configs?.length)return [];
    if(Array.isArray(v.autoSkippedConfigIds))return v.autoSkippedConfigIds.filter(id=>v.configs.some(c=>c.id===id));
    return v.configs.filter(isNoSkuUpgradePack).map(c=>c.id);
  }
  function slotConfig(r){
    if(!synced||!r)return null;
    const list=active();
    if(r.configId)return list.find(c=>c.id===r.configId)||synced.configs.find(c=>c.id===r.configId)||null;
    return r.number?list[r.number-1]||null:null;
  }
  function resetSync(msg){
    epoch++; synced=null; skipped=[]; bindings=[]; editing=handSettings=false; slot=0;
    $('sync-info').className=''; $('sync-info').textContent=msg||'未同步 · 使用网页规格';
    $('skips').hidden=$('editor').hidden=$('changes').hidden=true;
    $('options').replaceChildren(); $('choice').replaceChildren(); $('chg-list').replaceChildren();
    badges();
  }
  function badges(){
    $('skip-num').textContent=skipped.length;
    $('bind-num').textContent=bindings.length;
    $('bind').setAttribute('aria-pressed',String(editing));
    $('gap-btn').setAttribute('aria-pressed',String(gapMode));
  }
  function updateSummary(){
    const list=active();
    const pageSpu=$('spu').value.trim(),wbSpu=plain(synced?.spu);
    const spuNote=pageSpu&&wbSpu&&pageSpu!==wbSpu?' · 上市时间不同（已按链接核对）':'';
    $('sync-info').className='good';
    $('sync-info').textContent='已同步 · '+synced.productName+' · 参与 '+list.length+' 套'+
      (synced.savedMap.exists?' · 已存定位':'')+(list.length!==webCount?' · 网页 '+webCount+' 套，请核对':'')+spuNote;
    badges();
  }
  function applySyncedTotalAndGaps(v){
    if(handCounts)return;
    const saved=v.savedMap;
    if(saved.exists){
      const restored=restoreTotalAndGaps(saved, start||saved.start);
      if(restored){
        setTotalCount(restored.total);
        gapPositions=restored.gaps;
        return;
      }
    }
    setTotalCount(active().length);
    if(v.preset&&start){
      const presetRestored=restoreTotalAndGaps(v.preset, start);
      gapPositions=presetRestored?presetRestored.gaps:new Set();
    }else{
      gapPositions.clear();
    }
  }
  function lookup(){
    const old=binding(),match=/^(\d{4,5}):([a-f0-9]{32,128})$/.exec(old.code);
    const shop=$('shop').value.trim(),spu=$('spu').value.trim(),id=route,ticket=++epoch;
    const current=()=>ticket===epoch&&!sending&&product()===id&&base&&json(identity())===json(base)&&json(binding())===json(old);
    const fallback=reason=>{
      if(!current())return;
      if(!handSettings){
        resetSync(reason);
        if(!handCounts)setTotalCount(webCount || 1);
        paint();
      }
      else{$('sync-info').className='';$('sync-info').textContent=(reason||'同步不可用')+' · 已保留手动设置';}
    };
    if(!match||+match[1]<1024||+match[1]>65535||!old.uid||!old.version||!shop||typeof GM_xmlhttpRequest!=='function')return fallback();
    const schema='doudian.detail-map.v1';
    const netErr=()=>fallback('未同步 · 无法连接本机工作台（请确认已打开且配对码有效）');
    $('sync-info').textContent='查询中…';
    $('sync-info').className='';
    try{
      GM_xmlhttpRequest({method:'POST',url:'http://127.0.0.1:'+match[1]+'/bridge/lookup',anonymous:true,redirect:'error',timeout:6000,
        headers:{'Content-Type':'application/json'},data:json({token:match[2],protocolVersion:BRIDGE_PROTOCOL_VERSION,
          confirmedAccountUid:old.uid,confirmedWorkbenchVersion:old.version,scriptId:SCRIPT_ID,scriptName:SCRIPT_NAME,
          scriptVersion:SCRIPT_VERSION,minWorkbenchVersion:MIN_WORKBENCH_VERSION,schema,payload:{shop,spu,productId:id,schema}}),
        onerror:netErr,onabort:netErr,ontimeout:()=>fallback('未同步 · 连接工作台超时（请确认工作台已打开）'),onload:r=>{
          if(!current())return;
          const v=parseJsonSafe(r.responseText);
          if(r.status!==200){
            const err=plain(v?.error)||plain(v?.reason);
            return fallback(err?'未同步 · '+err:'未同步 · 工作台返回异常（HTTP '+r.status+'）');
          }
          if(!v?.ok){
            const err=plain(v?.error)||plain(v?.reason);
            return fallback(err?'未同步 · '+err:'未同步 · 工作台返回异常');
          }
          if(v.status==='unmatched')return fallback('未同步 · 工作台未找到该商品（请核对 SPU/店铺）');
          if(v.status==='ambiguous')return fallback('未同步 · 工作台匹配到多条商品（请进工作台核对）');
          if(v.status!=='unique'||!v.configs?.length||!v.savedMap)return fallback('未同步 · 工作台返回数据不完整');
          if(handSettings&&json(synced?.configs)!==json(v.configs))return fallback();
          synced=v;
          const saved=v.savedMap;
          if(!handSettings){
            if(saved.exists){
              skipped=saved.skippedConfigIds||[];
            }else{
              const candidate=v.preset?.skippedConfigIds??safeAutoSkips(v);
              const left=v.configs.length-candidate.length;
              const closer=webCount>0
                ? Math.abs(left-webCount)<Math.abs(v.configs.length-webCount)
                : candidate.every(id=>isNoSkuUpgradePack(v.configs.find(c=>c.id===id)||{}));
              skipped=candidate.length>0&&left>=1&&closer?candidate:[];
            }
            bindings=saved.manualBindings||[];
            if(saved.exists&&!start&&saved.start<=images.length)start=saved.start;
            applySyncedTotalAndGaps(v);
          }
          updateSummary();paint();
        }});
    }catch{fallback();}
  }
  $('refresh').onclick=checked(lookup);
  function connected(){if(!synced)say('请先绑定工作台并刷新同步');return !!synced;}
  function renderOptions(){
    const runs=syncedRunDescriptors(synced,[]);
    const unit=runs.interleaved?'整段':'整版';
    $('options').replaceChildren(...runs.map(g=>{
      const box=document.createElement('div');
      box.className='skip-group';
      box.dataset.versionIndex=String(g.versionIndex);
      box.dataset.runIndex=String(g.runIndex);
      const head=document.createElement('div');
      head.className='skip-ghead';
      const title=document.createElement('strong');
      title.className='skip-gtitle';
      title.textContent=g.title;
      const gbtn=document.createElement('button');
      gbtn.type='button';
      const allOff=g.items.every(c=>skipped.includes(c.id));
      gbtn.className='skip-gbtn'+(allOff?' restore':'');
      gbtn.textContent=allOff?'恢复'+unit:'跳过'+unit;
      gbtn.onclick=()=>{
        const ids=g.items.map(c=>c.id);
        const idSet=new Set(ids);
        chooseSkips(allOff?skipped.filter(id=>!idSet.has(id)):[...new Set([...skipped,...ids])]);
      };
      head.append(title,gbtn);
      const list=document.createElement('div');
      list.className='skip-glist';
      list.replaceChildren(...g.items.map(c=>{
        const btn=document.createElement('button'),off=skipped.includes(c.id);
        btn.type='button';
        btn.dataset.configId=c.id;
        const label=cfgFullLabel(c)+(c.hasSku?'':'（无 SKU）');
        btn.title=label;
        if(off){
          btn.className='skip-item skip-off';
          const tag=document.createElement('span'); tag.className='skip-tag'; tag.textContent='已跳过';
          const name=document.createElement('span'); name.className='skip-name'; name.textContent=label;
          btn.append(tag,name);
        }else{
          btn.className='skip-item';
          btn.textContent=label;
        }
        btn.onclick=()=>chooseSkips(off?skipped.filter(id=>id!==c.id):[...skipped,c.id]);
        return btn;
      }));
      box.append(head,list);
      return box;
    }));
  }
  function chooseSkips(next){
    if(next.length>=synced.configs.length)return say('至少保留一套参与配置');
    if(bindings.some(b=>next.includes(b.configId)))return say('请先恢复已绑定配置的顺位');
    skipped=next;handSettings=true;handCounts=false;
    setTotalCount(active().length);
    pruneGaps();
    renderOptions();updateSummary();paint();
  }
  $('skip').onclick=()=>{if(connected()){gapMode=false;editing=false;slot=0;$('editor').hidden=true;$('skips').hidden=false;badges();markSelected();renderOptions();}};
  $('empty').onclick=()=>{
    if(!connected())return;
    const ids=safeAutoSkips(synced);
    if(!ids.length)return say('当前商品没有无 SKU 升级包，如需跳过其他配置请手动勾选');
    chooseSkips([...new Set([...skipped,...ids])]);
  };
  $('clear').onclick=()=>chooseSkips([]);
  $('done').onclick=()=>{$('skips').hidden=true;};
  function markSelected(){
    [...$('grid').children].forEach((btn,i)=>btn.classList.toggle('selected',!$('editor').hidden&&slot===i+1));
  }
  function renderChanges(){
    const show=!!synced&&(bindings.length>0||editing);
    $('changes').hidden=!show;
    if(!show)return;
    const sorted=[...bindings].sort((a,b)=>a.position-b.position);
    $('chg-title').textContent='已手工改动（'+sorted.length+' 项）';
    $('clear-binds').hidden=!sorted.length;
    $('chg-empty').hidden=!!sorted.length;
    $('chg-list').hidden=!sorted.length;
    const list=active();
    $('chg-list').replaceChildren(...sorted.map(b=>{
      const chip=document.createElement('span');
      chip.className='chip '+(b.mode==='protect'?'chip-fixed':'chip-custom');
      chip.dataset.pos=String(b.position);
      const cfg=b.mode==='config'?(list.find(c=>c.id===b.configId)||synced.configs.find(c=>c.id===b.configId)):null;
      const full=cfg?cfgFullLabel(cfg):'';
      const go=document.createElement('button');
      go.type='button'; go.className='chip-go';
      go.textContent='#'+b.position+' → '+(b.mode==='protect'?'固定保护':full);
      go.title='点击定位并编辑第 '+b.position+' 张'+(full?' · '+full:' · 固定保护');
      go.onclick=()=>focusSlot(b.position);
      const del=document.createElement('button');
      del.type='button'; del.className='chip-del'; del.textContent='×';
      del.setAttribute('aria-label','恢复第 '+b.position+' 张顺位');
      del.title='恢复第 '+b.position+' 张为顺位自动';
      del.onclick=()=>{
        bindings=bindings.filter(x=>x.position!==b.position);
        handSettings=true; badges();
        if(!$('editor').hidden&&slot===b.position)editSlot(slot);
        paint('已恢复 #'+b.position+' 为顺位自动');
      };
      chip.append(go,del);
      return chip;
    }));
  }
  function focusSlot(position){
    if(!connected())return;
    gapMode=false; editing=true; badges();
    const btn=$('grid').children[position-1];
    if(btn){
      btn.scrollIntoView({block:'nearest',inline:'nearest',behavior:'smooth'});
      btn.classList.remove('pulse');
      void btn.offsetWidth;
      btn.classList.add('pulse');
    }
    editSlot(position);
    renderChanges();
  }
  $('bind').onclick=()=>{
    if(!connected())return;
    editing=!editing;
    if(editing)gapMode=false;
    if(!editing){$('editor').hidden=true;slot=0;}
    $('skips').hidden=true;badges();markSelected();renderChanges();
    paint(editing?'点缩略图指定配置或保护原图':'点缩略图选择首图');
  };
  function editSlot(position){
    slot=position;$('skips').hidden=true;$('editor').hidden=false;
    $('slot').textContent='第 '+position+' 张';
    const b=bindings.find(x=>x.position===position);
    const nodes=[new Option('顺位自动','auto'),new Option('固定保护（原图不替换）','protect')];
    for(const g of versionRuns(active())){
      const og=document.createElement('optgroup');
      og.label=g.title;
      for(const c of g.items){
        const other=bindings.find(x=>x.position!==slot&&x.configId===c.id);
        og.append(new Option(cfgFullLabel(c)+(other?'（已绑 #'+other.position+'）':''),'config:'+c.id));
      }
      nodes.push(og);
    }
    $('choice').replaceChildren(...nodes);
    $('choice').value=b?.configId?'config:'+b.configId:b?.mode==='protect'?'protect':'auto';
    markSelected();
  }
  function applySlot(value){
    if(!slot||!synced)return;
    let msg='';
    if(value==='protect'){
      gapPositions.delete(slot);
      bindings=bindings.filter(b=>b.position!==slot);
      bindings.push({position:slot,mode:'protect'});
      msg='已将 #'+slot+' 设为固定保护';
    }else if(value.startsWith('config:')){
      gapPositions.delete(slot);
      const cid=value.slice(7);
      const prev=bindings.find(b=>b.position!==slot&&b.configId===cid);
      bindings=bindings.filter(b=>b.position!==slot&&b.configId!==cid);
      bindings.push({position:slot,mode:'config',configId:cid});
      const cfg=active().find(c=>c.id===cid);
      const full=cfg?cfgFullLabel(cfg):'';
      msg=prev?'已从 #'+prev.position+' 改绑到 #'+slot+(full?'（'+full+'）':''):'已将 #'+slot+' 绑定为 '+full;
    }else{
      bindings=bindings.filter(b=>b.position!==slot);
      msg='已恢复 #'+slot+' 为顺位自动';
    }
    handSettings=true;badges();paint(msg);
    if(!$('editor').hidden)editSlot(slot);
  }
  $('choice').onchange=()=>applySlot($('choice').value);
  $('auto').onclick=()=>applySlot('auto');
  $('close-ed').onclick=()=>{$('editor').hidden=true;slot=0;markSelected();};
  $('clear-binds').onclick=()=>{
    if(!bindings.length)return;
    bindings=[];handSettings=true;badges();
    if(!$('editor').hidden&&slot)editSlot(slot);
    paint('已全部恢复顺位自动');
  };
  // 版本仅用于定位辅助；保存与回传时所有配置槽位统一为 role: 'v1'，不区分版本。
  function bindSlots(rows){
    if(!synced)return rows;
    const list=active();
    if(!bindings.length){
      return rows.map(r=>r.number!=null?{...r,role:'v1',configId:list[r.number-1]?.id??null}:r);
    }
    if(bindings.some(b=>b.position>rows.length||b.mode==='config'&&!list.some(c=>c.id===b.configId)))throw Error('绑定已失效，请核对图序');
    return rows.map(r=>{
      const b=bindings.find(x=>x.position===r.position);
      const empty={...r,number:null,configId:null,manualBinding:b?.mode||null,protected:b?.mode==='protect'};
      if(b?.mode==='config'){
        const index=list.findIndex(c=>c.id===b.configId);
        return {...empty,role:'v1',number:index+1,configId:b.configId};
      }
      if(b)return {...empty,role:empty.protected?'protected':'original'};
      if(!r.number)return empty;
      const id=list[r.number-1]?.id;
      return !id||bindings.some(x=>x.configId===id)?{...empty,role:'original'}:{...empty,role:'v1',number:r.number,configId:id};
    });
  }
  const parseJsonSafe = text => {
    try { return JSON.parse(text || ''); } catch { return null; }
  };
  // 绑定仅保存在油猴私有存储，跨商品复用，每次发送前重新向工作台确认主体。
  const bindingKey='detail.bridge.v3';
  const shops={intel:'英特尔官方旗舰店',gigabyte:'技嘉旗舰店',jonsbo:'乔思伯官方旗舰店'};
  const binding=()=>parseJsonSafe(GM_getValue(bindingKey,''))||{};
  let sending=false;
  function renderBinding(){
    const b=binding();
    $('bound').textContent=b.uid?'已绑定 v'+b.version+' · '+b.name:'未绑定工作台';
  }
  renderBinding();
  function request(method,url,body){
    return new Promise((resolve,reject)=>GM_xmlhttpRequest({
      method,url,anonymous:true,redirect:'error',timeout:11000,
      ...(body?{headers:{'Content-Type':'application/json'},data:JSON.stringify(body)}:{}),
      onload:r=>{
        const v=parseJsonSafe(r.responseText);
        if(v?.status==='unmatched')return reject(Error('未匹配 · '+v.reason));
        if(r.status!==200||!v?.ok)return reject(Error(v?.reason||v?.error||'请检查配对码和工作台登录状态'));
        resolve(v);
      },
      onabort:()=>reject(Error('连接中断，请核对工作台记录')),
      onerror:()=>reject(Error('无法连接工作台，请检查监听状态或更换配对码')),
      ontimeout:()=>reject(Error('响应超时，请先核对工作台记录'))
    }));
  }
  async function transmit(change){
    if(sending)return;
    sending=true;
    let autoLookup=false;
    try{
      if(typeof GM_xmlhttpRequest!=='function')throw Error('请授权访问 127.0.0.1');
      const payload=change?null:snapshot();
      const old=binding();
      const code=(!change&&old.code)||prompt('粘贴工作台「更多 → 脚本持久配对码」中的配对码')?.trim();
      if(!code)return;
      const match=/^(\d{4,5}):([a-f0-9]{32,128})$/.exec(code);
      if(!match||+match[1]<1024||+match[1]>65535)throw Error('配对码无效');
      const url=action=>'http://127.0.0.1:'+match[1]+'/bridge/'+action+'/'+match[2];
      say('正在核验工作台登录账号与版本…');
      const hs=await request('GET',url('handshake'));
      const version=hs.workbench?.appVersion,account=hs.account,min=hs.minScriptVersions?.[SCRIPT_ID];
      if(hs.protocolVersion!==BRIDGE_PROTOCOL_VERSION||!account?.uid||!Array.isArray(account.writableShops)||
        !hs.acceptedSchemas?.includes('doudian.detail-map.v1'))throw Error('请升级工作台后重新绑定');
      if(!(compareSemver(version,MIN_WORKBENCH_VERSION)>=0))throw Error('工作台版本过低，请先升级工作台');
      if(!(compareSemver(SCRIPT_VERSION,min)>=0))throw Error('脚本版本过低，请更新脚本');
      const names=account.writableShops.map(id=>shops[id]).filter(Boolean);
      if(!names.length||payload&&!names.includes(payload.shop))throw Error('当前账号无目标店铺写权限，请核对店铺');
      const name=account.displayName||account.uid;
      if(change||old.code!==code||old.uid!==account.uid||old.version!==version){
        if(!confirm(['确认绑定 DIY 配置工作台 v'+version,'账号 '+name+' · '+account.uid,'可写店铺 '+names.join('、'),'脚本 '+SCRIPT_NAME+' v'+SCRIPT_VERSION].join('\n')))return say('已取消绑定');
      }
      GM_setValue(bindingKey,json({code,uid:account.uid,version,name}));
      renderBinding();
      if(change){
        say('已绑定工作台');
        autoLookup=true;
      }else{
        if(json(snapshot())!==json(payload))throw Error('页面已变化，请重新读取');
        const result=await request('POST',url('ingest'),{
          protocolVersion:BRIDGE_PROTOCOL_VERSION,scriptId:SCRIPT_ID,scriptName:SCRIPT_NAME,scriptVersion:SCRIPT_VERSION,
          minWorkbenchVersion:MIN_WORKBENCH_VERSION,confirmedAccountUid:account.uid,confirmedWorkbenchVersion:version,
          schema:payload.schema,payload:{...payload,confirmedAt:new Date().toISOString()}
        });
        if(result.status==='saved'&&result.workbenchVersion===version&&result.shopName===payload.shop&&result.imageCount===payload.detail.length){
          say('已保存 · '+result.matchedProductName+' · '+result.shopName+' · '+result.configCount+' 套 / '+result.imageCount+' 张 · '+result.accountDisplayName+' v'+version);
        }else if(result.status==='pending_review')say('待核对 · '+result.matchedProductName+' · '+result.reason);
        else say('回执不完整，请核对工作台记录');
      }
    }catch(e){say(e.message);}
    finally{sending=false;}
    if(autoLookup){
      sync();
      if(!panel.hidden&&images?.length&&!images.some(x=>x.conflict||x.pending))lookup();
    }
  }
  $('change-pair').onclick=()=>transmit(true);
  $('send').onclick=()=>transmit(false);
  $('export').onclick = checked(() => {
    const a = document.createElement('a');
    a.download = 'detail-'+route+'.json';
    a.href = URL.createObjectURL(new Blob([confirmData()],{type:'application/json'}));
    try { a.click(); say('已请求下载 JSON'); }
    finally { setTimeout(() => URL.revokeObjectURL(a.href),1500); }
  });
  // SPA 仅轮询身份，离页时释放选区监听、缩略图和快照。支持往返缓存恢复。
  function resume() {
    clearInterval(timer);
    sync();
    timer = setInterval(sync,800);
  }
  addEventListener('pagehide', () => { clearInterval(timer); close(); });
  addEventListener('pageshow',resume);
  resume();
})();
