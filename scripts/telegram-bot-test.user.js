// ==UserScript==
// @name         Telegram Bot 测试助手
// @namespace    https://github.com/HandSomeWjx/monkey-box
// @version      1.0.0
// @description  Telegram Web K 单聊天测试：按回复等待时间重试无敏感测试指令，遇到指定按钮后停止。
// @match        https://web.telegram.org/k/*
// @updateURL    https://raw.githubusercontent.com/HandSomeWjx/monkey-box/main/scripts/telegram-bot-test.user.js
// @downloadURL  https://raw.githubusercontent.com/HandSomeWjx/monkey-box/main/scripts/telegram-bot-test.user.js
// @grant        none
// @run-at       document-idle
// ==/UserScript==
(() => {
  'use strict';
  const VERSION = '1.0.0';
  const STORAGE = 'monkey-box:telegram-bot-test:settings';
  const MIN_SECONDS = 30;
  const MAX_RUN_MS = 3 * 3600000;
  const MAX_REPLY_MS = 10 * 60000;
  const DEFAULTS = { target: '', message: '/ping', maintenance: '维护中|maintenance', wait: '队列已满|busy|retry', stop: '完成|success', interval: 10, max: 12 };
  const allowedPayload = s => /^(?:\/(?:ping|status|health)|(?:test|测试)[ _-]?[a-zA-Z0-9\u4e00-\u9fa5 _-]{0,48})$/i.test(s);
  const targetOk = s => /^@[A-Za-z0-9_]{5,32}$/.test(s) && /bot$/i.test(s);
  function parseWait(s) {
    const block = String(s).match(/(?:等待|请在|请等|约|retry\s+(?:in|after)|wait)\s*(?:约\s*)?((?:\d+(?:\.\d+)?\s*(?:小时|分钟|秒钟|秒|分|时|hours?|minutes?|seconds?|[hms])\s*)+)/i);
    if (!block) return null;
    const units = {小时:3600,时:3600,分钟:60,分:60,秒钟:1,秒:1,h:3600,hour:3600,hours:3600,m:60,minute:60,minutes:60,s:1,second:1,seconds:1};
    let total = 0;
    for (const m of block[1].matchAll(/(\d+(?:\.\d+)?)\s*(小时|分钟|秒钟|秒|分|时|hours?|minutes?|seconds?|[hms])/gi)) total += Number(m[1]) * units[m[2].toLowerCase()];
    return total > 0 && Number.isFinite(total) ? Math.ceil(total) : null;
  }
  function rule(s, p) { return p.split('|').map(x=>x.trim().toLowerCase()).filter(Boolean).some(x=>s.toLowerCase().includes(x)); }
  function classify(reply, buttons, config) {
    if (buttons.some(x=>rule(x, config.stop))) return {kind:'stop'};
    if (/限流|发送消息过快|flood.wait|rate.limit|too many requests/i.test(reply)) return {kind:'stop'};
    if (rule(reply, config.maintenance)) return {kind:'wait', seconds:Math.max(600, config.interval * 60)};
    if (rule(reply, config.wait)) {
      const n = parseWait(reply);
      if (n !== null) return {kind:'wait', seconds:Math.max(MIN_SECONDS,n+5)};
    }
    return {kind:'stop'};
  }
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = {parseWait, classify, allowedPayload, targetOk, DEFAULTS};
    return;
  }
  if (document.getElementById('mb-tg-test')) return;
  const root = document.createElement('div');
  root.id = 'mb-tg-test';
  root.style.cssText = 'position:fixed;bottom:72px;right:20px;z-index:2147483640;font:13px system-ui;color:#e9eff9';
  const shadow = root.attachShadow({mode:'open'});
  shadow.innerHTML = `<style>
    *{box-sizing:border-box}button,input{font:inherit}button{cursor:pointer;border:0;border-radius:8px;padding:8px 12px}button:disabled{opacity:.5;cursor:default}
    #toggle,#start{background:#168acd;color:white}#stop{background:#6b3441;color:white}#open{background:#294c66;color:#fff}
    #panel{width:min(320px,calc(100vw - 40px));padding:14px;background:#172330;border:1px solid #34495e;border-radius:13px;box-shadow:0 8px 30px #0008;margin-bottom:8px}
    header{font-weight:700;font-size:15px;margin-bottom:12px}label{display:block;margin:8px 0 4px;color:#becbda}input{width:100%;background:#0e1821;color:#fff;border:1px solid #355069;border-radius:7px;padding:8px}
    .pair{display:grid;grid-template-columns:1fr 1fr;gap:8px}.actions{display:flex;gap:6px;margin-top:10px;flex-wrap:wrap}#status{line-height:1.45;color:#c8e6fc;margin:10px 0;overflow-wrap:anywhere}small{color:#9caebd;display:block;line-height:1.4}[hidden]{display:none!important}
    </style><section id="panel" hidden><header>Bot 测试助手 · ${VERSION}</header>
    <label>目标测试 Bot</label><input id="target" placeholder="@your_test_bot" autocomplete="off">
    <label>测试消息</label><input id="message" placeholder="/ping" autocomplete="off">
    <small>仅接受 /ping、/status、/health 或 test / 测试开头的简短测试消息，不发送链接或资格认证内容。</small>
    <label>维护关键词（| 分隔）</label><input id="maintenance">
    <label>等待关键词（| 分隔）</label><input id="wait">
    <label>停止按钮关键词（| 分隔）</label><input id="stopRule">
    <div class="pair"><div><label>维护间隔（分钟）</label><input id="interval" type="number" min="10" max="60"></div><div><label>最多发送次数</label><input id="max" type="number" min="1" max="24"></div></div>
    <div id="status">未启动</div><div class="actions"><button id="open">打开目标</button><button id="start">启动测试</button><button id="stop" disabled>停止</button></div>
    <small>仅限你有权测试的 Bot；浏览器关闭、切换聊天、刷新页面、出现限流或未知回复时停止。</small></section><button id="toggle">Bot 测试</button>`;
  document.body.append(root);
  const el = id=>shadow.getElementById(id);
  let saved;
  try { saved = JSON.parse(localStorage.getItem(STORAGE)||'{}'); } catch { saved = {}; }
  const c = {...DEFAULTS,...saved};
  for (const key of ['target','message','maintenance','wait','interval','max']) el(key).value=c[key];
  el('stopRule').value=c.stop;
  let active = false, count=0, due=0, started=0, replyDeadline=0, baseline='', state='idle', config=null, release=null, busy=false;
  const status=s=>{el('status').textContent=s;};
  const settings=()=>({target:el('target').value.trim(), message:el('message').value.trim(), maintenance:el('maintenance').value.trim(), wait:el('wait').value.trim(), stop:el('stopRule').value.trim(), interval:Number(el('interval').value), max:Number(el('max').value)});
  const targetMatches=()=>location.hash.toLowerCase()===('#'+config.target).toLowerCase();
  const messages=()=>[...document.querySelectorAll('[aria-label="Message history"] [role="article"].bubble[data-mid]')];
  const mid=m=>m?.getAttribute('data-mid')||'';
  const last=()=>messages().at(-1);
  const editor=()=>document.querySelector('.input-message-input[contenteditable="true"][role="textbox"]');
  const sendButton=()=>{const a=[...document.querySelectorAll('button.btn-send')].filter(b=>b.getClientRects().length>0);return a.length===1?a[0]:null;};
  function stop(reason='已手动停止') { active=false;state='idle';due=0;el('start').disabled=false;el('stop').disabled=true;status(reason);if(release){release();release=null;} }
  async function send() {
    if(!active||!targetMatches())return stop('聊天已切换，未发送');
    if(count>=config.max)return stop('达到发送次数上限');
    const before=last();if(!before)return stop('未找到当前聊天消息');
    const field=editor(), initial=sendButton();
    if(!field||!initial||field.innerText.trim()||initial.classList.contains('edit')||initial.getAttribute('aria-label')==='Edit')return stop('检测到草稿、编辑模式或页面未就绪，未发送');
    baseline=mid(before);if(!baseline)return stop('消息 ID 未找到');
    field.focus();
    if(!document.execCommand('insertText',false,config.message)||field.innerText.trim()!==config.message)return stop('输入框适配失败，未发送');
    await new Promise(r=>setTimeout(r,200));
    const button=sendButton();
    if(!active||!targetMatches()||!button||button.classList.contains('edit')||!button.classList.contains('send')||field.innerText.trim()!==config.message)return stop('无法确认发送按钮，已停止；草稿请手动处理');
    button.click();
    count++; state='sent'; replyDeadline=Date.now()+MAX_REPLY_MS; status(`已发 ${count}/${config.max}，等待回复`);
  }
  async function tick() {
    if(!active||busy)return;
    busy=true;
    try {
      if(!targetMatches())return stop('已切换聊天，自动停止');
      if(Date.now()-started>MAX_RUN_MS)return stop('达到 3 小时运行上限');
      const list=messages();
      if(state==='waiting') {
        // 等待期间如果历史最新消息发生变化，保守停止。
        if(mid(list.at(-1))!==baseline)return stop('出现新消息，自动停止以免重复发送');
        if(Date.now()>=due)await send();
        else status(`已发 ${count}/${config.max} · 剩余 ${Math.ceil((due-Date.now())/1000)} 秒`);
      } else if(state==='sent') {
        const index=list.findIndex(m=>mid(m)===baseline);
        if(index<0)return stop('消息列表变化，已停止');
        const fresh=list.slice(index+1);
        const outgoing=fresh.filter(m=>m.classList.contains('is-out'));
        if(outgoing.length>1)return stop('检测到人工或重复发送，已停止');
        if(outgoing.length===1&&!outgoing[0].innerText.includes(config.message))return stop('检测到人工发送，已停止');
        const reply=fresh.findLast(m=>m.classList.contains('is-in'));
        if(reply&&outgoing.length===1&&fresh.indexOf(reply)>fresh.indexOf(outgoing[0])) {
          const buttons=[...reply.querySelectorAll('button')].map(x=>x.textContent.trim());
          const result=classify(reply.innerText,buttons,config);
          if(result.kind==='stop')return stop('收到停止条件、限流或未知回复，任务结束');
          baseline=mid(list.at(-1));due=Date.now()+result.seconds*1000;state='waiting';
        }else if(Date.now()>replyDeadline)return stop('回复超时，未继续发送');
      }
    }catch{stop('页面或发送异常，已停止');}finally{busy=false;}
  }
  el('toggle').onclick=()=>{el('panel').hidden=!el('panel').hidden;};
  el('stop').onclick=()=>stop();
  el('open').onclick=()=>{const s=settings();if(active||!targetOk(s.target))return status('请先停止任务并填写有效 Bot 用户名');location.hash=s.target;};
  el('start').onclick=async()=>{
    if(active)return;
    const s=settings();
    if(!targetOk(s.target)||!allowedPayload(s.message)||!s.maintenance||!s.wait||!s.stop||!Number.isInteger(s.interval)||s.interval<10||s.interval>60||!Number.isInteger(s.max)||s.max<1||s.max>24)return status('设置无效，检查测试消息与间隔');
    config=s;
    if(!targetMatches())return status('请先点击打开目标，确认当前聊天再启动');
    if(!confirm('确认此 Bot 为你有权测试的环境，且允许自动化测试？'))return;
    if(!navigator.locks)return status('浏览器不支持互斥锁，未启动，以免多标签重复发送');
    el('start').disabled=true;
    try{
      await navigator.locks.request('monkey-box-telegram-bot-test',{ifAvailable:true},async lock=>{
        if(!lock){el('start').disabled=false;return status('另一个标签页正在运行测试');}
        const hold=new Promise(r=>{release=r;});
        localStorage.setItem(STORAGE,JSON.stringify(s));
        active=true;count=0;started=Date.now();el('stop').disabled=false;
        try{await send();}catch{stop('无法发送，已停止');}
        await hold;
      });
    }catch{stop('启动失败，已停止');}
  };
  window.addEventListener('hashchange',()=>{if(active&&!targetMatches())stop('聊天已经切换');});
  setInterval(tick,1000);
})();
