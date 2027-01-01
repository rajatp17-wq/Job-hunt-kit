export const PAGE = `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<style>body{font:15px/1.45 system-ui,sans-serif;max-width:720px;margin:24px auto;padding:0 16px;color:#222}
section{border:1px solid #ddd;border-radius:8px;padding:12px 16px;margin:14px 0}h2{font-size:16px;margin:0 0 8px}
input,textarea,select{font:inherit;padding:5px;box-sizing:border-box;max-width:100%}textarea{width:100%;height:140px;font-family:monospace;font-size:12px}
.w{width:100%}.n{width:90px}button{font:inherit;padding:6px 12px;margin:6px 6px 0 0;cursor:pointer}#msg{position:sticky;top:0;background:#eef4ff;padding:8px;white-space:pre-wrap;word-break:break-all}
#stop{background:#b3261e;color:#fff;border:0;border-radius:4px}label{display:inline-block;margin:4px 12px 4px 0}
.f{display:block;margin:10px 0}.f input,.f textarea{display:block;width:100%}.f textarea{font:inherit;height:110px}small{color:#555}#cv{height:110px}</style>
<h1>Job kit</h1><div id="msg" role="status">Loading…</div><p id="status"></p>
<button id="stop" onclick="call('stop')">Stop everything</button><button id="resume" hidden onclick="call('resume')">Resume</button>
<section id="start" hidden><h2>Get started</h2>
<div id="s1"><p><b>Step 1. Connect Grok.</b> Create a key at <a href="https://console.x.ai" target="_blank">console.x.ai</a> and add about $10 of credit, with auto top-up off.</p>
<input id="skey" class="w" type="password" autocomplete="off" aria-label="Grok API key" placeholder="Paste key"><button onclick="var k=$('skey');call('saveKey',{key:k.value});k.value=''">Check and save key</button></div>
<div id="s2"><p><b>Step 2. Describe what you want.</b> Paste your CV and let Grok draft this, or fill it in yourself. The CV text is sent to Grok once and is not saved here.</p>
<textarea id="cv" aria-label="CV text" placeholder="Paste your CV text (optional)"></textarea><button onclick="draft()">Draft from my CV</button>
<label class="f">Job titles<input data-f="titles" placeholder="product manager, product lead"></label>
<label class="f">Locations<input data-f="locations" placeholder="Singapore, Europe"><small>Blank means anywhere</small></label>
<label class="f">Countries where you need no visa<input data-f="workAuth" placeholder="India"><small>Type none if you need sponsorship everywhere. Blank ignores visas</small></label>
<details><summary>More preferences (your CV fills in most of these)</summary>
<label class="f">Levels<input data-f="seniority" placeholder="senior, lead"><small>Any of intern, junior, mid, senior, lead, director, executive</small></label>
<label class="f">Working languages<input data-f="languages" placeholder="English"></label>
<label class="f">Minimum pay<input data-f="minPay" placeholder="90000 EUR per year"><small>Blank for none</small></label>
<label class="f">Topics to avoid<input data-f="excludeKeywords" placeholder="crypto, gambling"></label>
<label class="f">About you<textarea data-f="profile" placeholder="A few sentences on your experience"></textarea></label>
<label class="f">What you want and want to avoid<textarea data-f="guidance" style="height:70px"></textarea></label></details></div>
<div id="s3"><p><b>Step 3. Choose a time and try it.</b></p><label>Daily run at hour (0-23) <input id="shour" class="n" type="number" min="0" max="23"></label><label>Time zone <input id="stz"></label><br>
<button onclick="saveForm(function(){call('preview',{},function(h){$('spv').innerHTML=h;say('Preview ready. Press Start daily runs if it looks right.')})})">Save and preview</button>
<button onclick="saveForm(function(){call('goLive')})"><b>Start daily runs</b></button><div id="spv"></div></div>
<p><a href="#" onclick="$('all').hidden=!$('all').hidden;return false">Show or hide all settings</a></p></section>
<div id="all"><section><h2>Status</h2><p id="now" style="font-weight:600;margin:0 0 6px"></p><p id="prob" hidden style="color:#b3261e;margin:0 0 6px"></p>
<div>Next run: <span id="next"></span></div><div>Last run: <span id="last"></span></div>
<button onclick="call('runNow')">Run now</button>
<details><summary>Run history</summary><div style="overflow-x:auto"><table id="log" style="border-collapse:collapse;font-size:13px"></table></div></details></section>
<section><h2>1. Grok API key</h2><input id="key" class="w" type="password" autocomplete="off" placeholder="Paste key">
<button onclick="var k=$('key');call('saveKey',{key:k.value});k.value=''">Save key</button></section>
<section><h2>2. Search preferences</h2><p id="pref" hidden><a id="prefLink" target="_blank">Edit preferences in your Settings sheet</a><br><small id="prefErr" style="color:#b3261e"></small></p>
<details id="adv"><summary>Advanced: raw config</summary><textarea id="cfg" aria-label="Config JSON"></textarea><button onclick="call('saveConfig',{json:$('cfg').value},function(r){fill=true;say(r)})">Save config</button></details></section>
<section><h2>3. Scoring model</h2>
<label>Model <select id="model"><option value="grok-4.20-0309-non-reasoning">grok-4.20-0309-non-reasoning</option><option value="grok-4.6">grok-4.6</option><option value="grok-4.7">grok-4.7</option></select></label>
<label>Reasoning effort <select id="effort"><option value="">model default</option><option value="low">low</option><option value="medium">medium</option><option value="high">high</option><option value="xhigh">xhigh</option></select></label>
<button onclick="call('saveSettings',{model:$('model').value,reasoningEffort:$('effort').value})">Save scoring model</button>
<p><small>The daily default stays grok-4.20 until you save a different model. After saving, use Rescore only when you want recent jobs scored again.</small></p></section>
<section><h2>4. Schedule</h2><label>Hour <input id="hour" class="n" type="number" min="0" max="23"></label><label>Time zone <input id="tz"></label>
<label>Email <select id="notify"><option value="email">on</option><option value="none">off</option></select></label>
<label><input id="trash" type="checkbox"> Include Trash</label><br>
<input id="fwd" class="w" placeholder="Addresses that forward alerts to you (comma separated)">
<input id="ws" class="w" placeholder="Agent workspace link (optional)">
<button onclick="call('saveSettings',{hour:+$('hour').value,timeZone:$('tz').value,notify:$('notify').value,includeTrash:$('trash').checked,forwarders:$('fwd').value.split(',').map(function(x){return x.trim()}).filter(Boolean),workspaceUrl:$('ws').value.trim()})">Save schedule</button></section>
<section><h2>5. Tracker</h2><p id="trk"></p><input id="turl" class="w" placeholder="Existing tracker link (leave empty to create one later)">
<input id="ttab" placeholder="Tab name"><textarea id="tmap" style="height:60px" placeholder='Optional mapping: {"columns":{"role":"Job"},"statuses":{"Shortlisted":"To apply"}}'></textarea>
<button onclick="mapT()">Use this tracker</button><button id="sh" onclick="toggleShadow()"></button></section>
<section><h2>6. Spending caps</h2><div id="caps"></div><button onclick="saveCaps()">Save caps</button></section>
<section><h2>7. Agent sync (optional)</h2><button onclick="if(confirm('Create a new sync token? Any old token stops working.'))call('newToken',{},function(t){say('Sync token, shown once. Store it as the JOBKIT_TOKEN secret: '+t)})">Create sync token</button></section>
<section><h2>8. Try it</h2><button onclick="call('preview',{},function(h){$('pv').innerHTML=h;say('Preview ready')})">Preview (up to 5 jobs)</button>
<button onclick="call('testEmail')">Send test email</button><button onclick="call('goLive')"><b>Go live</b></button>
<button onclick="if(confirm('Rescore recent jobs that were not shown or were shown in shadow mode? This uses your daily budget.'))call('rescore')">Rescore recent jobs</button><div id="pv"></div></section></div>
<script>
var S,fill,$=function(i){return document.getElementById(i)},say=function(t){$('msg').textContent=t};
function call(a,arg,done){say('Working…');google.script.run.withFailureHandler(function(e){say('Error: '+e.message)}).withSuccessHandler(function(r){if(done)done(r);else say(r);load()}).api(a,arg)}
function show(r){if(!r)return;$('now').textContent=r.now;$('next').textContent=r.next;$('last').textContent=r.last;$('prob').textContent=r.problem;$('prob').hidden=!r.problem;
var t=$('log');t.textContent='';[['Started','Type','Result','New','Scored','Shown','Waiting','Cost']].concat(r.log.map(function(l){return [l.start,l.kind,l.result,l.fresh,l.scored,l.shown,l.waiting,'$'+l.usd.toFixed(2)]})).forEach(function(row,i){var tr=t.insertRow();row.forEach(function(v){var c=document.createElement(i?'td':'th');c.textContent=v;c.style.cssText='text-align:left;padding:4px 10px 4px 0;border-bottom:1px solid #eee;white-space:nowrap';tr.appendChild(c)})})}
setInterval(function(){if(S&&!document.hidden)google.script.run.withSuccessHandler(show).api('report')},30000);
function load(){google.script.run.withFailureHandler(function(e){say('Error: '+e.message)}).withSuccessHandler(function(s){
var first=!S;S=s;show(s.report);var c=s.settings;if(first)say('Signed in as '+s.owner);
$('status').textContent=(s.stopped?'Stopped':s.live?'Live':'Not live')+' · key '+(s.hasKey?'saved':'missing')+' · spent today $'+s.spend.today+', this month $'+s.spend.month;
if(first){[].forEach.call(document.querySelectorAll('[data-f]'),function(i){i.value=s.form[i.dataset.f]||''});$('shour').value=c.hour;$('stz').value=s.rulesVersion?c.timeZone:(Intl.DateTimeFormat().resolvedOptions().timeZone||c.timeZone);$('all').hidden=!s.started}
$('start').hidden=!!s.started;if(s.started)$('all').hidden=false;$('s1').hidden=s.hasKey;
$('stop').hidden=!!s.stopped||!s.started;$('resume').hidden=!s.stopped;
if(s.dataUrl){var a=document.createElement('a');a.href=s.dataUrl;a.target='_blank';a.textContent=' Open data sheet';$('status').appendChild(a)}
$('pref').hidden=!s.settingsUrl;if(s.settingsUrl)$('prefLink').href=s.settingsUrl;$('prefErr').textContent=s.settingsError?'Sheet edits not applied: '+s.settingsError:'';
if(first||fill){$('adv').open=!s.rulesVersion;$('adv').firstChild.textContent=s.rulesVersion?'Advanced: raw config':'Paste your config';$('cfg').value=JSON.stringify({rules:s.rules},null,1);fill=false}
$('model').value=c.model||'grok-4.20-0309-non-reasoning';$('effort').value=c.reasoningEffort||'';$('hour').value=c.hour;$('tz').value=s.fresh?(Intl.DateTimeFormat().resolvedOptions().timeZone||c.timeZone):c.timeZone;$('notify').value=c.notify;$('trash').checked=c.includeTrash;$('fwd').value=c.forwarders.join(', ');$('ws').value=c.workspaceUrl;
$('trk').textContent=(c.tracker?'Tracker tab: '+c.tracker.tab+'. ':'No tracker yet. ')+(c.shadow?'Shadow mode is on, so nothing is written.':'Writing to your tracker.');
$('sh').textContent=c.shadow?'Turn off shadow mode':'Turn on shadow mode';
$('caps').innerHTML='';Object.keys(s.caps).forEach(function(k){var l=document.createElement('label'),i=document.createElement('input');i.className='n';i.type='number';i.step='any';i.value=s.caps[k];i.dataset.k=k;l.appendChild(document.createTextNode(k+' '));l.appendChild(i);$('caps').appendChild(l)})}).api('state')}
function draft(){call('draft',{cv:$('cv').value},function(d){Object.keys(d).forEach(function(k){var i=document.querySelector('[data-f='+k+']');if(i&&d[k])i.value=d[k]});say('Draft ready. Check every field, then go to step 3.')})}
function saveForm(next){var f={};[].forEach.call(document.querySelectorAll('[data-f]'),function(i){f[i.dataset.f]=i.value});call('saveForm',{form:f,hour:+$('shour').value,timeZone:$('stz').value.trim()},next)}
function saveCaps(){var o={};[].forEach.call($('caps').querySelectorAll('input'),function(i){o[i.dataset.k]=+i.value});call('saveCaps',o)}
function mapT(){var m;try{m=JSON.parse($('tmap').value||'{}')}catch(e){return say('Mapping is not valid JSON')}m.url=$('turl').value;m.tab=$('ttab').value;call('mapTracker',m)}
function toggleShadow(){var on=!S.settings.shadow;if(on||confirm('Allow the kit to write to your tracker? An existing tab is backed up first.'))call('shadow',{on:on})}
load();
</script>`;
