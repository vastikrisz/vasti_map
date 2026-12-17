/* VastiMap 1.6 – profile features. Supabase RLS is the authority. */
(() => {
'use strict';
const db = window.supabaseClient || supabaseClient;
const overlay=document.getElementById('vmProfileOverlay'), body=document.getElementById('vmProfileBody');
let user=null, profile=null, marks=[], visitorsCache=new Map(), expandedCollection=null;
let hideVisitedOnMap=false;
let currentProfilePage='home';
let collectionBack='home';
window.vmShouldHideVisited=(placeId)=>Boolean(profile?.approved && hideVisitedOnMap && marks.some(m=>Number(m.place_id)===Number(placeId)&&m.mark_type==='visited'));
window.vmOwnStatusAvailable=()=>Boolean(profile?.approved);
window.vmOwnPlaceFlags=id=>profile?.approved ? marks.reduce((f,m)=>Number(m.place_id)===Number(id)?f|(m.mark_type==='visited'?4:m.mark_type==='bucket_list'?2:0):f,0):0;
const uiThemeKey='vmUiTheme';
const getUiTheme=()=>localStorage.getItem(uiThemeKey)==='light'?'light':'dark';
function applyUiTheme(value){const v=value==='light'?'light':'dark';localStorage.setItem(uiThemeKey,v);document.documentElement.dataset.vmUiTheme=v;}
applyUiTheme(getUiTheme());
const escape=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const initials=s=>(String(s||'').trim().split(/\s+/).slice(0,2).map(w=>w[0]||'').join('')||'?').toLocaleUpperCase('hu-HU');
const safeMessage=e=>e?.message||'Ismeretlen hiba';
const button=(text,fn,cls='vm-action')=>{const b=document.createElement('button');b.type='button';b.className=cls;b.textContent=text;b.addEventListener('click',fn);return b};
function info(t,good=false){let p=document.getElementById('vmMessage');if(!p){p=document.createElement('p');p.id='vmMessage';body.prepend(p)}p.className=good?'vm-success':'vm-error';p.textContent=t}
function setBody(html){body.innerHTML=html;body.querySelectorAll('input[type="password"]').forEach(input=>{const wrap=document.createElement('span');wrap.className='vm-password-wrap';input.before(wrap);wrap.append(input);const toggle=document.createElement('button');toggle.type='button';toggle.className='vm-password-toggle';const update=()=>{const visible=input.type==='text';toggle.setAttribute('aria-label',visible?'Jelszó elrejtése':'Jelszó megjelenítése');toggle.setAttribute('aria-pressed',String(visible));toggle.title=toggle.getAttribute('aria-label');toggle.innerHTML=`<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7Z"/><circle cx="12" cy="12" r="3"/>${visible?'<path d="m3 3 18 18"/>':''}</svg>`};toggle.onclick=()=>{input.type=input.type==='password'?'text':'password';update()};input.form?.addEventListener('reset',()=>{input.type='password';update()});update();wrap.append(toggle)})}
function open(){overlay.hidden=false;document.body.style.overflow='hidden';currentProfilePage='home';render()}
function close(){overlay.hidden=true;document.body.style.overflow='';currentProfilePage='home'}
document.getElementById('vmCloseProfile').addEventListener('click',close);
overlay.addEventListener('click',e=>{if(e.target===overlay)close()});
document.querySelectorAll('.vm-profile-trigger').forEach(b=>b.addEventListener('click',open));
const profileIcons={"user": "<circle cx=\"12\" cy=\"8\" r=\"3.5\"/><path d=\"M5 21v-2a7 7 0 0 1 14 0v2\"/>", "visited": "<path d=\"M20 10c0 5-8 11-8 11S4 15 4 10a8 8 0 1 1 16 0Z\"/><path d=\"m9 10 2 2 4-4\"/>", "bucket": "<path d=\"M5 3h7v10l7 3v5H3v-6l2-4Z\"/>", "settings": "<circle cx=\"12\" cy=\"12\" r=\"3\"/><path d=\"M12 2v3m0 14v3M2 12h3m14 0h3M5 5l2 2m10 10 2 2M5 19l2-2M17 7l2-2\"/>", "feedback": "<path d=\"M4 4h16v13H9l-5 4Z\"/>", "chevron": "<path d=\"m9 6 6 6-6 6\"/>"};
profileIcons.pin='<path d="M20 10c0 5-8 11-8 11S4 15 4 10a8 8 0 1 1 16 0Z"/><circle cx="12" cy="10" r="2.5"/>';
profileIcons.compass='<circle cx="12" cy="12" r="9"/><path d="m15 9-2 4-4 2 2-4Z"/>';
profileIcons.stats='<path d="M4 20h16M6 16v-5m6 5V4m6 12V8"/>';
profileIcons.star='<path d="m12 3 2.8 5.7 6.2.9-4.5 4.4 1.1 6.2-5.6-3-5.6 3 1.1-6.2L3 9.6l6.2-.9Z"/>';
profileIcons.medal='<circle cx="12" cy="15" r="5"/><path d="M8 11 4 3h6l2 5 2-5h6l-4 8"/>';
const profileIcon=k=>`<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${profileIcons[k]}</svg>`;
const menuRow=(id,label,icon)=>`<button id="${id}" type="button">${profileIcon(icon)}<span>${label}</span>${profileIcon("chevron")}</button>`;
function updateIcon(){document.querySelectorAll('.vm-profile-symbol').forEach(el=>el.innerHTML=profile?.approved?avatarContent(profile):profileIcon('user'))}
async function refresh(){const {data:{user:u}}=await db.auth.getUser();user=u;profile=null;marks=[];if(user){const {data,error}=await db.from('user_profiles').select('user_id,display_name,approved,hide_profile,map_theme,avatar_path').eq('user_id',user.id).maybeSingle();if(error)console.warn('Profil lekérdezése:',error.message);profile=data;if(profile?.approved){const m=await db.from('user_place_marks').select('place_id,mark_type').eq('user_id',user.id);marks=m.data||[];}}hideVisitedOnMap=Boolean(profile?.approved && localStorage.getItem('vmHideVisitedMap')==='true');window.vmRefreshVisitedFilter?.();updateIcon();if(!overlay.hidden)render();const placeId=document.getElementById('vmPlaceMarkActions')?.dataset.placeId;if(placeId)renderPlaceExtras(Number(placeId));if(!profile?.approved||(badgeNoticeOwner!==null&&badgeNoticeOwner!==user?.id))clearBadgeNotices();if(profile?.approved)scheduleBadgeNotice();}
function toggleSection(id){const el=document.getElementById(id);if(el)el.hidden=!el.hidden;}
function showSettings(){
 currentProfilePage='settings';
 const guest=!profile?.approved;
 setBody(`<div class="vm-settings-screen"><button type="button" id="vmSettingsBack" class="vm-settings-back">← Vissza a profilhoz</button><h2>Beállítások</h2><div class="vm-settings-group"><h4>Megjelenítés</h4><label class="vm-switch vm-toggle-row"><span>Világos felület</span><input id="vmLightUi" type="checkbox" ${getUiTheme()==='light'?'checked':''}></label><label class="vm-switch vm-toggle-row"><span>Sötét térkép</span><input id="vmDarkMap" type="checkbox" ${window.vmGetMapTheme?.()==='dark'?'checked':''}></label></div>${guest?'':`<div class="vm-settings-group"><h4>Adatvédelem</h4><label class="vm-switch vm-toggle-row"><span>Bejárt helyek elrejtése a térképen és a listában</span><input id="vmHideVisitedMap" type="checkbox" ${hideVisitedOnMap?'checked':''}></label><label class="vm-switch vm-toggle-row"><span>Profilom elrejtése más felhasználók elől</span><input id="vmHide" type="checkbox" ${profile.hide_profile?'checked':''}></label></div>`}</div>`);
 document.getElementById('vmSettingsBack').onclick=goProfileHome;
 document.getElementById('vmLightUi').onchange=e=>applyUiTheme(e.target.checked?'light':'dark');
 document.getElementById('vmDarkMap').onchange=e=>window.vmApplyMapTheme?.(e.target.checked?'dark':'light');
 if(!guest){
 document.getElementById('vmHideVisitedMap').onchange=e=>{hideVisitedOnMap=e.target.checked;localStorage.setItem('vmHideVisitedMap',String(hideVisitedOnMap));window.vmRefreshVisitedFilter?.()};
 document.getElementById('vmHide').onchange=async e=>{const val=e.target.checked;const {error}=await db.from('user_profiles').update({hide_profile:val}).eq('user_id',user.id);if(error){info(error.message);e.target.checked=!val;return}profile.hide_profile=val;visitorsCache.clear()};
 }
}
function goProfileHome(){collectionBack='home';currentProfilePage='home';expandedCollection=null;render()}
function renderProfileHome(){setBody(`<div class="vm-profile-hero vm-profile-guest"><span class="vm-avatar vm-avatar-large">${profileIcon('user')}</span><h2>Fedezd fel Magyarországot!</h2><p>Hozd létre saját VastiMap profilodat, és kövesd nyomon a felfedezéseidet.</p></div><div class="vm-profile-benefits"><div>${profileIcon('visited')}<span>Jelöld a bejárt helyeidet</span></div><div>${profileIcon('bucket')}<span>Állítsd össze a bakancslistádat</span></div></div><div class="vm-profile-footer vm-profile-auth"><button id="vmOpenLogin" class="vm-action">Bejelentkezés</button><button id="vmOpenSignup" class="vm-action vm-secondary">Regisztráció</button></div><nav class="vm-profile-menu">${menuRow('vmSettingsButton','Beállítások','settings')}</nav><p class="vm-profile-guest-note">A térkép regisztráció nélkül is használható.</p>`);document.getElementById('vmSettingsButton').onclick=showSettings;document.getElementById('vmOpenLogin').onclick=renderLogin;document.getElementById('vmOpenSignup').onclick=renderSignup;}
function renderLogin(){setBody('<button type="button" class="vm-settings-back" id="vmAuthBack">← Vissza a profilhoz</button><h2>Bejelentkezés</h2><form id="vmLogin"><label>Email<input type="email" name="email" autocomplete="email" required></label><label>Jelszó<input type="password" name="password" autocomplete="current-password" required></label><button class="vm-action">Bejelentkezés</button></form><div id="vmOther"></div>');document.getElementById('vmAuthBack').onclick=goProfileHome;document.getElementById('vmOther').append(button('Regisztráció',renderSignup,'vm-action vm-secondary'));document.getElementById('vmLogin').onsubmit=async e=>{e.preventDefault();const f=new FormData(e.target);const {error}=await db.auth.signInWithPassword({email:String(f.get('email')),password:String(f.get('password'))});if(error)info(safeMessage(error));else await refresh()};}
function render(){if(currentProfilePage==='customize' && profile?.approved){showCustomize();return}if(currentProfilePage==='badges' && profile?.approved){showBadges();return}if(currentProfilePage==='reviews' && profile?.approved){showOwnReviews();return}if(currentProfilePage==='towns' && profile?.approved){showTowns();return}if(currentProfilePage==='stats' && profile?.approved){showStats();return}if(currentProfilePage==='edit' && profile?.approved){showEdit();return}if(currentProfilePage==='settings'){showSettings();return}if(currentProfilePage==='feedback' && profile?.approved){showFeedbackPage();return}if((currentProfilePage==='visited'||currentProfilePage==='bucket_list') && profile?.approved){showCollectionPage(currentProfilePage);return}if(!user){renderProfileHome();return;}
if(!profile){setBody('<h2>Profiladatok betöltése</h2><p>A profil még nem érhető el. Próbáld újra később.</p>');body.append(button('Frissítés',refresh));return}
if(!profile.approved){setBody('<h2>Jóváhagyásra vár</h2><p>A regisztrációd megtörtént, de a profilfunkciókat csak az admin jóváhagyása után használhatod. A térképet addig is böngészheted.</p>');body.append(button('Állapot frissítése',refresh),button('Beállítások',showSettings,'vm-action vm-secondary'),button('Kijelentkezés',logout,'vm-action vm-secondary'));return}
const visited=marks.filter(m=>m.mark_type==='visited').length, bucket=marks.filter(m=>m.mark_type==='bucket_list').length;
setBody(`<div class="vm-profile-hero"><span class="vm-avatar vm-avatar-large">${avatarContent(profile)}</span><h2>${escape(profile.display_name)}</h2><p>VastiMap felhasználó</p></div><div class="vm-desktop-profile-stats vm-profile-quick"><button type="button" id="vmQuickVisited"><strong>${visited}</strong><span>Bejárt hely</span></button><button type="button" id="vmQuickBucket"><strong>${bucket}</strong><span>Bakancslistán</span></button></div><h3 class="vm-profile-group-title">Felfedezéseim</h3><nav class="vm-profile-menu">${menuRow('vmVisited','Bejárt helyeim','visited')}${menuRow('vmBucket','Bakancslistám','bucket')}${menuRow('vmStats','Statisztikáim','stats')}${menuRow('vmBadges','Jelvényeim','medal')}${menuRow('vmOwnReviews','Értékeléseim','star')}</nav><h3 class="vm-profile-group-title">Fiók és beállítások</h3><nav class="vm-profile-menu">${menuRow('vmEdit','Profil szerkesztése','user')}${menuRow('vmSettingsButton','Beállítások','settings')}${menuRow('vmFeedbackButton','Visszajelzés küldése','feedback')}</nav><div class="vm-profile-footer"><button id="vmLogout" class="vm-action vm-secondary">Kijelentkezés</button></div>`);
document.getElementById('vmEdit').onclick=showEdit;
document.getElementById('vmStats').onclick=showStats;document.getElementById('vmBadges').onclick=showBadges;document.getElementById('vmOwnReviews').onclick=showOwnReviews;
document.getElementById('vmQuickVisited').onclick=()=>showList('visited');document.getElementById('vmQuickBucket').onclick=()=>showList('bucket_list');
document.getElementById('vmSettingsButton').onclick=showSettings;
document.getElementById('vmFeedbackButton').onclick=showFeedbackPage;
document.getElementById('vmPreviewAll')?.addEventListener('click',()=>showList('bucket_list'));
body.querySelectorAll('[data-vm-preview-id]').forEach(el=>el.addEventListener('click',()=>{const id=Number(el.dataset.vmPreviewId);close();window.vmNavigateToPlace?.(id)}));
document.getElementById('vmVisited').onclick=()=>showList('visited');document.getElementById('vmBucket').onclick=()=>showList('bucket_list');

document.getElementById('vmLogout').onclick=logout;
}

function showStats(){
 currentProfilePage='stats';
 const header='<button type="button" class="vm-settings-back" id="vmStatsBack">← Vissza a profilhoz</button><h2>Statisztikáim</h2>';
 const places=window.vmGetStatsPlaces?.();
 if(!places){setBody(header+'<p>A helyek adatai még nem érhetők el. Próbáld újra később.</p>');document.getElementById('vmStatsBack').onclick=goProfileHome;return;}
 const visited=new Set(marks.filter(m=>m.mark_type==='visited').map(m=>Number(m.place_id)));
 const bucket=new Set(marks.filter(m=>m.mark_type==='bucket_list').map(m=>Number(m.place_id)));
 const done=places.filter(p=>visited.has(p.id)), total=places.length, n=done.length;
 const percent=total?n/total*100:0;
 const fmt=v=>v.toLocaleString('hu-HU',{maximumFractionDigits:1})+'%';
 const cities=groupVisitedCities(done);
 const cats=new Map();
 for(const p of places){for(const c of new Map(p.categories.map(c=>[c.name,c])).values()){if(!cats.has(c.name))cats.set(c.name,{...c,total:0,done:0});const x=cats.get(c.name);x.total++;if(visited.has(p.id))x.done++;}}
 const tile=(label,value,icon,id)=>{const content=`<span class="vm-stat-tile-icons">${profileIcon(icon)}${id?profileIcon('chevron'):''}</span><strong>${value}</strong><span>${label}</span>`;return id?`<button type="button" class="vm-stat-tile vm-stat-link" id="${id}">${content}</button>`:`<div class="vm-stat-tile">${content}</div>`};
 setBody(header+`<div class="vm-stats-summary"><h3>Magyarország felfedezése</h3><div class="vm-stats-overview"><div class="vm-stats-ring" style="--progress:${percent}%"><div><strong>${fmt(percent)}</strong><small>${n} / ${total} hely</small></div></div><p>Eddig ${n} helyet fedeztél fel.<br><strong>Még ${total-n} hely vár rád!</strong></p></div></div><div class="vm-stats-grid">${tile('Bejárt helyeim',n,'visited','vmStatsVisited')}${tile('Bakancslistám',places.filter(p=>bucket.has(p.id)).length,'bucket','vmStatsBucket')}${tile('Még nem bejárt hely',total-n,'compass')}${tile('Felfedezett település',cities.size,'pin','vmStatsTowns')}</div><h3 class="vm-stats-category-heading">Kategóriánkénti teljesítettség</h3><div class="vm-stats-summary">${[...cats.values()].sort((a,b)=>a.name.localeCompare(b.name,'hu')).map(c=>`<div class="vm-stat-category"><div><span>${escape(c.symbol)} ${escape(c.name)}</span><small>${c.done} / ${c.total} · ${fmt(c.done/c.total*100)}</small></div><progress max="${c.total}" value="${c.done}" aria-label="${escape(c.name)} teljesítettsége"></progress></div>`).join('')||'<p>Még nincs kategória.</p>'}<p class="vm-note">Egy hely több kategóriába is tartozhat.</p></div>`);
 document.getElementById('vmStatsBack').onclick=goProfileHome;
 document.getElementById('vmStatsVisited').onclick=()=>{collectionBack='stats';showCollectionPage('visited');scrollProfileTop()};
 document.getElementById('vmStatsBucket').onclick=()=>{collectionBack='stats';showCollectionPage('bucket_list');scrollProfileTop()};
 document.getElementById('vmStatsTowns').onclick=()=>{showTowns();scrollProfileTop()};
}
function scrollProfileTop(){overlay.querySelector('.vm-dialog')?.scrollTo({top:0});body.scrollTop=0;}
function groupVisitedCities(places){const groups=new Map();for(const p of places){const name=String(p.city??'').trim();if(!name)continue;const key=name.toLocaleLowerCase('hu-HU');if(!groups.has(key))groups.set(key,{name,places:[]});groups.get(key).places.push(p)}return groups;}
function showTowns(){
 currentProfilePage='towns';
 const visited=new Set(marks.filter(m=>m.mark_type==='visited').map(m=>Number(m.place_id)));
 const places=window.vmGetStatsPlaces?.();
 const groups=groupVisitedCities((places||[]).filter(p=>visited.has(p.id)));
 const header='<button type="button" class="vm-settings-back" id="vmTownsBack">← Vissza a statisztikákhoz</button><h2>Felfedezett településeim</h2>';
 const name=p=>window.vmGetPlaceById?.(p.id)?.name||`Hely #${p.id}`;
 setBody(header+(!places?'<p>A helyek adatai még nem érhetők el.</p>':`<p class="vm-note">${groups.size} felfedezett település</p><div class="vm-town-list">${[...groups.values()].sort((a,b)=>a.name.localeCompare(b.name,'hu')).map(g=>`<details class="vm-stats-summary vm-town-group"><summary><span>${profileIcon('pin')}${escape(g.name)}</span><small>${g.places.length} bejárt hely</small></summary><div class="vm-town-places">${g.places.sort((a,b)=>name(a).localeCompare(name(b),'hu')).map(p=>`<button type="button" class="vm-town-place" data-town-place="${Number(p.id)}">${profileIcon('visited')}<span>${escape(name(p))}</span>${profileIcon('chevron')}</button>`).join('')}</div></details>`).join('')||'<p>Még nincs felfedezett településed.</p>'}</div>`));
 document.getElementById('vmTownsBack').onclick=()=>{showStats();scrollProfileTop()};
 body.querySelectorAll('[data-town-place]').forEach(b=>b.onclick=()=>{if(!window.vmNavigateToPlace)return info('A hely most nem nyitható meg.');close();window.vmNavigateToPlace(Number(b.dataset.townPlace))});
}
window.addEventListener('vm-stats-places-ready',()=>{if(!overlay.hidden && profile?.approved){if(currentProfilePage==='stats')showStats();else if(currentProfilePage==='towns')showTowns()}});

function avatarContent(p){const path=p?.avatar_path;if(path && /^[0-9a-f-]{36}\/[0-9a-f-]{36}\.webp$/i.test(path)){const url=db.storage.from('avatars').getPublicUrl(path).data.publicUrl;return `<img class="vm-custom-avatar" src="${escape(url)}" alt="">`}return escape(initials(p?.display_name))}
async function globalLogout(){if(!confirm('Biztosan kijelentkezel minden eszközről?'))return;const {error}=await db.auth.signOut({scope:'global'});if(error){info(safeMessage(error));return}visitorsCache.clear();await refresh()}
function editTabs(appearance){return `<div class="vm-badge-tabs vm-edit-tabs"><button type="button" id="vmEditBasicTab" aria-pressed="${!appearance}">Alapadatok</button><button type="button" id="vmEditAppearanceTab" aria-pressed="${appearance}">Megjelenés</button></div>`;}
function bindEditTabs(){document.getElementById("vmEditBasicTab").onclick=()=>{if(currentProfilePage!=="edit")showEdit()};document.getElementById("vmEditAppearanceTab").onclick=()=>{if(currentProfilePage!=="customize")showCustomize()};}
function showEdit(){currentProfilePage='edit';setBody(`<button class="vm-settings-back" id="vmEditBack">← Vissza a profilhoz</button><h2>Profil szerkesztése</h2>${editTabs(false)}<section class="vm-settings-group"><h4>Profilkép</h4><div class="vm-avatar-editor"><button type="button" id="vmAvatarPick" class="vm-avatar-pick" aria-label="Profilkép kiválasztása" title="Profilkép kiválasztása"><span class="vm-avatar vm-avatar-large">${avatarContent(profile)}</span><span class="vm-avatar-edit-overlay" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m15 5 4 4M4 20l4-1 12-12a2.8 2.8 0 0 0-4-4L4 15z"/></svg></span></button><input id="vmAvatarFile" type="file" accept="image/jpeg,image/png,image/webp" hidden><span class="vm-avatar-hint">Kattints a képre a módosításhoz</span></div><div id="vmCrop" hidden><canvas id="vmCropCanvas" width="256" height="256"></canvas><label>Nagyítás<input id="vmZoom" type="range" min="1" max="5" step="0.01" value="1"></label><label>Vízszintes pozíció<input id="vmCropX" type="range" min="0" max="1" step="0.01" value="0.5"></label><label>Függőleges pozíció<input id="vmCropY" type="range" min="0" max="1" step="0.01" value="0.5"></label><button id="vmAvatarSave" class="vm-action">Kép mentése</button></div><button id="vmAvatarRemove" class="vm-action vm-secondary vm-avatar-remove" ${profile.avatar_path?'':'hidden'}>Profilkép eltávolítása</button></section><section class="vm-settings-group"><h4>Megjelenített név</h4><form id="vmRename"><input name="name" minlength="2" maxlength="60" required value="${escape(profile.display_name)}"><button class="vm-action">Név mentése</button></form></section><section class="vm-settings-group"><details><summary>Jelszó módosítása</summary><form id="vmPassword"><label>Jelenlegi jelszó<input name="old" type="password" autocomplete="current-password" required></label><label>Új jelszó<input name="next" type="password" autocomplete="new-password" minlength="8" required></label><label>Új jelszó ismét<input name="again" type="password" autocomplete="new-password" minlength="8" required></label><p class="vm-note">Olyan jelszót használj, amelyet más weboldalon nem használsz. Jelszóváltoztatás után előfordulhat, hogy más eszközeiden újra be kell jelentkezned.</p><button class="vm-action">Jelszó módosítása</button></form></details></section><section class="vm-settings-group"><h4>Fiókbiztonság</h4><button id="vmGlobalLogout" class="vm-action vm-danger">Kijelentkezés minden eszközről</button></section>`);
bindEditTabs();const $=id=>document.getElementById(id);$('vmEditBack').onclick=goProfileHome;$('vmGlobalLogout').onclick=globalLogout;
$('vmRename').onsubmit=async e=>{e.preventDefault();const name=String(new FormData(e.target).get('name')).trim();const {error}=await db.rpc('vasti_edit_own_profile',{p_name:name,p_avatar:null,p_change_avatar:false});if(error)return info(safeMessage(error));visitorsCache.clear();await refresh();info('Név mentve.',true)};
$('vmPassword').onsubmit=async e=>{e.preventDefault();const form=e.target,f=new FormData(form),next=String(f.get('next'));if(next!==f.get('again'))return info('Az új jelszavak nem egyeznek.');const btn=form.querySelector('button.vm-action');btn.disabled=true;try{const {error}=await db.auth.updateUser({password:next,current_password:String(f.get('old'))});if(error)throw error;form.reset();form.closest('details').open=false;info('Jelszó módosítva.',true);overlay.querySelector('.vm-dialog')?.scrollTo({top:0,behavior:'auto'});body.scrollTop=0;document.getElementById('vmMessage')?.scrollIntoView({block:'nearest',behavior:'auto'})}catch(err){info(safeMessage(err))}finally{btn.disabled=false}};
let img=null;const canvas=$('vmCropCanvas'),ctx=canvas.getContext('2d');const draw=()=>{if(!img)return;const side=Math.min(img.width,img.height)/Number($('vmZoom').value),x=(img.width-side)*Number($('vmCropX').value),y=(img.height-side)*Number($('vmCropY').value);ctx.clearRect(0,0,256,256);ctx.drawImage(img,x,y,side,side,0,0,256,256)};
for(const id of ['vmZoom','vmCropX','vmCropY'])$(id).oninput=draw;
$('vmAvatarPick').onclick=()=>$('vmAvatarFile').click();
$('vmAvatarFile').onchange=async e=>{const file=e.target.files[0];e.target.value='';if(!file)return;if(file.size>50*1024*1024)return info('A kép legfeljebb 50 MB lehet.');try{const decoded=await createImageBitmap(file);if(img)img.close();img=decoded;$('vmCrop').hidden=false;draw()}catch(err){info('A kép nem olvasható.')}};
async function saveAvatar(path){const old=profile.avatar_path;const {error}=await db.rpc('vasti_edit_own_profile',{p_name:null,p_avatar:path,p_change_avatar:true});if(error)throw error;if(old&&old!==path){const r=await db.storage.from('avatars').remove([old]);if(r.error)console.warn(r.error.message)}visitorsCache.clear();await refresh();info('Profilkép mentve.',true)}
$('vmAvatarSave').onclick=async e=>{if(!img)return;const btn=e.target;btn.disabled=true;let path=null;try{const blob=await new Promise(r=>canvas.toBlob(r,'image/webp',0.85));if(!blob||blob.type!=='image/webp')throw Error('A WebP nem támogatott.');path=`${user.id}/${crypto.randomUUID()}.webp`;const {error}=await db.storage.from('avatars').upload(path,blob,{contentType:'image/webp'});if(error)throw error;try{await saveAvatar(path)}catch(err){await db.storage.from('avatars').remove([path]);throw err}}catch(err){info(safeMessage(err))}finally{btn.disabled=false;img?.close();img=null}};
$('vmAvatarRemove').onclick=async()=>{if(!confirm('Biztosan eltávolítod a profilképedet? A helyén ismét a monogramod jelenik meg.'))return;const btn=$('vmAvatarRemove');btn.disabled=true;try{await saveAvatar(null);info('Profilkép eltávolítva.',true)}catch(err){info(safeMessage(err))}finally{btn.disabled=false}};
}

function showList(type){collectionBack='home';showCollectionPage(type)}
function showCollectionPage(type){
 currentProfilePage=type;
 setBody(`<div class="vm-profile-subpage"><button type="button" class="vm-settings-back" id="vmCollectionBack">← ${collectionBack==='stats'?'Vissza a statisztikákhoz':'Vissza a profilhoz'}</button><h2>${type==='visited'?'Bejárt helyeim':'Bakancslistám'}</h2><div id="vmList"></div></div>`);
 document.getElementById('vmCollectionBack').onclick=()=>{if(collectionBack==='stats'){collectionBack='home';showStats();scrollProfileTop()}else goProfileHome()};
 drawCollection(type);
}
function showFeedbackPage(){
 currentProfilePage='feedback';
 setBody(`<div class="vm-profile-subpage"><button type="button" class="vm-settings-back" id="vmFeedbackBack">← Vissza a profilhoz</button><h2>Visszajelzés küldése</h2><div class="vm-feedback-choice"><button id="vmProblem" class="vm-action vm-secondary">⚑ Problémám van</button><button id="vmSuggest" class="vm-action vm-secondary">＋ Ajánlok egy helyet</button><a class="vm-action vm-secondary" target="_blank" rel="noopener noreferrer" href="https://discord.com/users/384776976591749121">Discord – beszélek az adminnal</a></div><div id="vmFeedbackForm"></div></div>`);
 document.getElementById('vmFeedbackBack').onclick=goProfileHome;
 document.getElementById('vmProblem').onclick=()=>feedbackForm('problem');
 document.getElementById('vmSuggest').onclick=()=>feedbackForm('place_suggestion');
}
function drawCollection(type){
 const el=document.getElementById('vmList');if(!el)return;
 const rows=marks.filter(m=>m.mark_type===type);
 el.replaceChildren();
 const heading=document.createElement('h3');heading.textContent=type==='visited'?'Bejárt helyek':'Bakancslista';el.append(heading);
 const list=document.createElement('div');list.className='vm-profile-list';el.append(list);
 if(!rows.length){const empty=document.createElement('p');empty.textContent='Még nincs hely a listában.';list.append(empty);return}
 for(const mark of rows){
   const placeId=Number(mark.place_id);
   const place=window.vmGetPlaceById?.(placeId);
   const row=document.createElement('div');row.className='vm-profile-place-row';
   const go=document.createElement('button');go.type='button';go.className='vm-profile-place-link';go.textContent=place?.name||`Hely #${placeId}`;
   go.title='Hely megnyitása a térképen';go.onclick=()=>{if(!window.vmNavigateToPlace){info('A hely most nem nyitható meg.');return}close();window.vmNavigateToPlace(placeId)};
   const remove=document.createElement('button');remove.type='button';remove.className='vm-profile-place-remove';remove.title='Eltávolítás a listából';remove.setAttribute('aria-label',`${go.textContent} eltávolítása`);
   remove.innerHTML='<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 7h16M10 4h4M6 7l1 13h10l1-13M10 11v6M14 11v6"/></svg>';
   remove.onclick=async()=>{remove.disabled=true;const {error}=await db.from('user_place_marks').delete().eq('user_id',user.id).eq('place_id',placeId).eq('mark_type',type);if(error){remove.disabled=false;info(error.message);return}marks=marks.filter(m=>!(Number(m.place_id)===placeId&&m.mark_type===type));visitorsCache.delete(placeId);window.vmRefreshVisitedFilter?.();showCollectionPage(type);const current=document.getElementById('vmPlaceMarkActions')?.dataset.placeId;if(Number(current)===placeId)renderPlaceExtras(placeId)};
   row.append(go,remove);list.append(row)
 }
}

function renderSignup(){setBody('<button type="button" class="vm-settings-back" id="vmAuthBack">← Vissza a profilhoz</button><h2>Regisztráció</h2><form id="vmSignup"><label>Megjelenített név<input name="name" minlength="2" maxlength="60" required></label><p class="vm-note">Szabadon választhatsz megjelenített nevet, amelyet később is módosíthatsz.</p><label>Email<input name="email" type="email" autocomplete="email" required></label><label>Jelszó<input name="password" type="password" autocomplete="new-password" minlength="8" required></label><p class="vm-note">Kérlek, olyan egyedi jelszót használj, amit sehol máshol nem használsz.</p><button class="vm-action">Regisztráció</button></form>');document.getElementById('vmAuthBack').onclick=goProfileHome;body.append(button('Vissza a bejelentkezéshez',renderLogin,'vm-action vm-secondary'));document.getElementById('vmSignup').onsubmit=async e=>{e.preventDefault();const f=new FormData(e.target), name=String(f.get('name')).trim();const {data,error}=await db.auth.signUp({email:String(f.get('email')),password:String(f.get('password')),options:{emailRedirectTo:'https://vastikrisz.github.io/vasti_map/',data:{display_name:name}}});if(error){info(error.message);return}if(data.user && !data.session){info('Regisztráció elküldve. Kérlek, erősítsd meg az emailcímedet a kapott levélben. Ezután az admin jóváhagyása is szükséges.',true)}else{await refresh();info('Regisztráció sikeres. A fiókod adminjóváhagyásra vár.',true)}}}
async function logout(){await db.auth.signOut({scope:"local"});visitorsCache.clear();await refresh()}
function feedbackForm(type){
const el=document.getElementById('vmFeedbackForm');
const choices=type==='problem'?`<fieldset class="vm-problem-options"><legend>Milyen típusú a probléma?</legend><label class="vm-radio-option"><input type="radio" name="problem" value="bug" required><span>Bugot találtam</span></label><label class="vm-radio-option"><input type="radio" name="problem" value="other"><span>Egyéb probléma</span></label></fieldset>`:'';
el.innerHTML=`<form id="vmFeedback" class="vm-feedback-form"><h3>${type==='problem'?'Probléma bejelentése':'Hely ajánlása'}</h3>${choices}<div class="vm-message-field" ${type==='problem'?'hidden':''}><label for="vmFeedbackMessage">${type==='problem'?'Írd le a problémát':'Milyen helyet ajánlanál?'}</label><textarea id="vmFeedbackMessage" name="message" minlength="5" maxlength="4000" required placeholder="Írd le a részleteket…"></textarea><button class="vm-action">Beküldés</button></div></form>`;
if(type==='problem')el.querySelectorAll('input[name="problem"]').forEach(r=>r.addEventListener('change',()=>{el.querySelector('.vm-message-field').hidden=false}));
el.querySelector('form').onsubmit=async e=>{e.preventDefault();const f=new FormData(e.target);const {error}=await db.from('user_feedback').insert({user_id:user.id,feedback_type:type,problem_type:type==='problem'?f.get('problem'):null,message:String(f.get('message')).trim()});if(error){info(error.message);return}el.innerHTML='<p class="vm-success">Köszönöm, megkaptam a visszajelzésedet.</p>'};
}
async function toggleMark(placeId,type){if(!profile?.approved){open();return}const exists=marks.some(m=>m.place_id===placeId&&m.mark_type===type);const q=db.from('user_place_marks');const {error}=exists?await q.delete().eq('user_id',user.id).eq('place_id',placeId).eq('mark_type',type):await q.insert({user_id:user.id,place_id:placeId,mark_type:type});if(error){alert('Nem sikerült menteni: '+error.message);return}if(exists)marks=marks.filter(m=>!(m.place_id===placeId&&m.mark_type===type));else marks.push({place_id:placeId,mark_type:type});visitorsCache.delete(placeId);window.vmRefreshVisitedFilter?.();if(!exists)scheduleBadgeNotice();renderPlaceExtras(placeId);}
const shuffle=a=>{const x=[...a];for(let i=x.length-1;i>0;i--){const j=Math.floor(Math.random()*(i+1));[x[i],x[j]]=[x[j],x[i]]}return x};
function renderPlaceReport(placeId){
 const el=document.getElementById('vmPlaceReport');
 if(!el||Number(el.dataset.placeId)!==Number(placeId))return;
 el.hidden=!profile?.approved;
 if(el.hidden){el.replaceChildren();return;}
 if(el.childElementCount)return;
 const open=button('⚑ Hibás adat jelentése',()=>{form.hidden=!form.hidden;open.setAttribute('aria-expanded',String(!form.hidden));},'vm-action vm-secondary');
 open.setAttribute('aria-expanded','false');
 const form=document.createElement('form');form.className='vm-feedback-form';form.hidden=true;
 form.innerHTML=`<label>Hibás adat típusa<select name="kind" required><option value="hours">Nyitvatartás</option><option value="price">Jegyárak</option><option value="location">Elhelyezkedés</option><option value="description">Leírás</option><option value="contact">Weboldal vagy elérhetőség</option><option value="closed">A hely megszűnt</option><option value="other">Egyéb</option></select></label><label>Mi a helyes információ?<textarea name="message" required minlength="5" maxlength="4000" placeholder="Írd le a részleteket…"></textarea></label><button class="vm-action" type="submit">Jelentés küldése</button><p role="status"></p>`;
 form.onsubmit=async e=>{e.preventDefault();if(!profile?.approved)return;const f=new FormData(form),msg=String(f.get('message')).trim(),status=form.querySelector('[role=status]'),submit=form.querySelector('button');if(msg.length<5){status.textContent='Legalább 5 karakter szükséges.';return;}submit.disabled=true;try{const {error}=await db.rpc('vasti_report_place',{p_place_id:Number(placeId),p_kind:f.get('kind'),p_message:msg});if(error)throw error;form.reset();form.hidden=true;open.setAttribute('aria-expanded','false');open.textContent='Jelentés elküldve';open.disabled=true;}catch(error){status.textContent='A jelentés nem küldhető el: '+safeMessage(error);}finally{submit.disabled=false;}};
 el.append(open,form);
}
// Refaktor 72 – saját jelvénygyűjtemény

// Badge notifications: one server-side claim per award, queued locally.
let badgeNoticeBusy=false, badgeNoticeQueue=[], badgeNoticeTimer=0, badgeNoticeOwner=null, badgeNoticeScheduled=0;
function clearBadgeNotices(){clearTimeout(badgeNoticeTimer);clearTimeout(badgeNoticeScheduled);badgeNoticeQueue=[];document.getElementById('vmBadgeNotice')?.remove();badgeNoticeOwner=null;}
function scheduleBadgeNotice(){clearTimeout(badgeNoticeScheduled);badgeNoticeScheduled=setTimeout(checkBadgeNotices,350);}
async function checkBadgeNotices(){
 if(!profile?.approved||!user||document.hidden)return;
 if(badgeNoticeBusy){scheduleBadgeNotice();return;}
 const uid=user.id;if(badgeNoticeOwner!==uid){clearBadgeNotices();badgeNoticeOwner=uid;}
 badgeNoticeBusy=true;
 try{const {data,error}=await db.rpc('vasti_claim_badge_notifications');if(error)throw error;
 if(user?.id!==uid||!profile?.approved||badgeNoticeOwner!==uid)return;
 if(!Array.isArray(data))throw Error('Érvénytelen értesítési válasz');
 const queued=new Set(badgeNoticeQueue.map(b=>b.id));const active=document.getElementById('vmBadgeNotice')?.dataset.badgeId;
 badgeNoticeQueue.push(...data.filter(b=>!queued.has(b.id)&&String(b.id)!==active));showNextBadgeNotice();
 }catch(e){console.warn('Jelvényértesítés:',safeMessage(e));}finally{badgeNoticeBusy=false;}
}
function showNextBadgeNotice(){
 if(document.getElementById('vmBadgeNotice')||!badgeNoticeQueue.length||document.hidden)return;
 const b=badgeNoticeQueue[0], el=document.createElement('aside');el.id='vmBadgeNotice';el.dataset.badgeId=String(b.id);el.className='vm-badge-notice';
 el.innerHTML=`${badgeEmblem(b)}<div class="vm-badge-notice-content"><div role="status" aria-live="polite"><small>Új jelvény megszerezve!</small><strong>${escape(b.name)}</strong></div><button type="button" class="vm-badge-notice-open">Jelvényeim megnyitása</button></div><button type="button" class="vm-badge-notice-close" aria-label="Értesítés bezárása">×</button>`;
 const dismiss=()=>{clearTimeout(badgeNoticeTimer);el.remove();showNextBadgeNotice();};
 const arm=()=>{clearTimeout(badgeNoticeTimer);badgeNoticeTimer=setTimeout(dismiss,8000);};
 el.querySelector('.vm-badge-notice-close').onclick=dismiss;
 el.querySelector('.vm-badge-notice-open').onclick=()=>{dismiss();if(profile?.approved){open();showBadges();}};
 el.addEventListener('mouseenter',()=>clearTimeout(badgeNoticeTimer));el.addEventListener('mouseleave',arm);
 el.addEventListener('focusin',()=>clearTimeout(badgeNoticeTimer));el.addEventListener('focusout',e=>{if(!el.contains(e.relatedTarget))arm();});
 document.body.append(el);badgeNoticeQueue.shift();arm();
 const uid=user?.id;db.rpc('vasti_ack_badge_notification',{p_badge_id:b.id}).then(({error})=>{if(error)console.warn('Jelvényértesítés nyugtázása:',error.message);}).catch(e=>console.warn('Jelvényértesítés nyugtázása:',safeMessage(e)));
}
setInterval(checkBadgeNotices,60000);
document.addEventListener('visibilitychange',()=>{if(!document.hidden){showNextBadgeNotice();scheduleBadgeNotice();}});

let badgeRequest=0;
const badgeGroups={milestone:'Mérföldkövek',category:'Kategóriák',special:'Különleges kihívások',app:'VastiMap használata',exclusive:'Exkluzív badge-ek'};
const badgeTypes={count:'Bejárt helyek',category:'Bejárt helyek',free:'Ingyenes helyek',cities:'Települések',counties:'Megyék és Budapest',places:'Kijelölt helyek',bucket:'Bakancslistás helyek',reviews:'Értékelések',written_reviews:'Szöveges értékelések',suggestions:'Elfogadott helyajánlások',reports:'Elfogadott hibajelentések',membership:'Tagság (nap)',avatar:'Saját profilkép',registration:'Jóváhagyott regisztráció'};
function badgeIcon(k){
 const kebab=s=>s.replace(/([a-z0-9])([A-Z])/g,'$1-$2').replace(/([a-z])([0-9])/g,'$1-$2').toLowerCase();
 const raw=Object.entries(window.lucide?.icons||{}).find(([key])=>kebab(key)===k)?.[1];
 const nodes=Array.isArray(raw)&&raw[0]==='svg'?raw[2]:Array.isArray(raw)?raw:raw?.iconNode;
 const content=Array.isArray(nodes)?nodes.filter(n=>Array.isArray(n)&&['path','circle','rect','line','polyline','polygon','ellipse'].includes(n[0])&&n[1]&&typeof n[1]==='object').map(([tag,attrs])=>`<${tag} ${Object.entries(attrs).filter(([a])=>/^(d|cx|cy|r|rx|ry|x|y|x1|x2|y1|y2|width|height|points|transform)$/.test(a)).map(([a,v])=>`${a}="${escape(v)}"`).join(' ')}/>`).join(''):'';
 return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${content||profileIcons[k]||profileIcons.star}</svg>`;
}
function badgeEmblem(b){const color=/^#[0-9a-f]{6}$/i.test(b.color)?b.color:'#9da7b5';return `<span class="vm-badge-emblem" style="--badge-color:${color}"><svg class="vm-badge-frame" viewBox="0 0 100 100" aria-hidden="true">${b.shape==='hex'?'<path d="M50 4 91 27 91 73 50 96 9 73 9 27Z"/>':b.shape==='shield'?'<path d="M50 4 91 18V53Q88 80 50 96 12 80 9 53V18Z"/>':'<circle cx="50" cy="50" r="46"/>'}</svg>${badgeIcon(b.icon)}</span>`;}
function badgeRatio(b){if(b.earned_at)return 1;const p=Array.isArray(b.progress)?b.progress:[];if(!p.length)return 0;const ratios=p.map(x=>Math.max(0,Math.min(1,(Number(x.current)||0)/Math.max(1,Number(x.target)||1))));return b.match_all?Math.min(...ratios):Math.max(...ratios);}
function badgeProgress(b){if(b.badge_group==='exclusive')return b.earned_at?'Kiosztva':'Manuálisan kiosztható';const p=b.progress||[];return b.earned_at?'Megszerezve':p.length===1?`${Math.min(Number(p[0].current)||0,Number(p[0].target)||1)} / ${Number(p[0].target)||1}`:`${Math.round(badgeRatio(b)*100)}%`;}
function badgeBar(b){return `<span class="vm-badge-bar"><span style="width:${Math.round(badgeRatio(b)*100)}%"></span></span>`;}
let customizeRequest=0;
async function showCustomize(){
 currentProfilePage='customize';const req=++customizeRequest,uid=user?.id;
 const active=()=>req===customizeRequest&&currentProfilePage==='customize'&&user?.id===uid&&!overlay.hidden;
 const header='<button type="button" class="vm-settings-back" id="vmCustomizeBack">← Vissza a profilhoz</button><h2>Profil szerkesztése</h2>'+editTabs(true);
 const back=()=>{document.getElementById('vmCustomizeBack').onclick=goProfileHome;bindEditTabs();};
 setBody(header+'<p>Betöltés…</p>');back();
 try{
 const a=await db.rpc('vasti_own_badges');if(a.error)throw a.error;
 const p=await db.rpc('vasti_own_badge_preferences');if(p.error)throw p.error;if(!active())return;
 const rows=a.data.filter(b=>b.earned_at), normal=rows.filter(b=>b.badge_group!=='exclusive'), special=rows.filter(b=>b.badge_group==='exclusive'), titles=rows.filter(b=>b.title?.trim());
 let featured=(p.data.featured||[]).filter(id=>normal.some(b=>b.id===id)), title=titles.some(b=>b.id===p.data.title_badge_id)?p.data.title_badge_id:'', hidden=(p.data.hidden_exclusive||[]).filter(id=>special.some(b=>b.id===id));
 const chip=b=>`<span class="vm-custom-chip" style="--badge-color:${/^#[0-9a-f]{6}$/i.test(b.color)?b.color:'#9da7b5'}">${badgeIcon(b.icon)}${escape(b.name)}</span>`;
 const tooltip=b=>`<button type="button" class="vm-feature-tip" aria-label="${escape(b.name)}: ${escape(b.description||'')}">${badgeEmblem(b)}<span class="vm-feature-tooltip" role="tooltip"><strong>${escape(b.name)}</strong><span>${escape(b.description||'')}</span><small>Megszerezve${b.earned_at?': '+escape(new Date(b.earned_at).toLocaleDateString('hu-HU')):''}</small></span></button>`;
 const preview=()=>{const t=titles.find(b=>b.id===title);document.getElementById('vmCustomPreview').innerHTML=`<small>PROFIL ELŐNÉZETE</small><span class="vm-avatar vm-avatar-large">${avatarContent(profile)}</span><div class="vm-custom-name"><strong>${escape(profile.display_name)}</strong>${special.filter(b=>!hidden.includes(b.id)).map(chip).join('')}</div>${t?`<span class="vm-custom-title" style="color:${/^#[0-9a-f]{6}$/i.test(t.color)?t.color:'#9da7b5'}">${escape(t.title)}</span>`:''}<div class="vm-custom-featured">${featured.map(id=>tooltip(normal.find(b=>b.id===id))).join('')}</div>`;};
 setBody(header+`<div id="vmCustomPreview" class="vm-custom-preview"></div><section class="vm-settings-group vm-custom-section"><h4>Választható cím</h4><p>A neved alatt megjelenő cím.</p><select id="vmCustomTitle"><option value="">Nincs cím</option>${titles.map(b=>`<option value="${escape(b.id)}">${escape(b.title)}</option>`).join('')}</select></section><section class="vm-settings-group vm-custom-section"><h4>Kiemelt jelvények <span id="vmCustomCount"></span></h4><p>Legfeljebb három megszerzett jelvényt választhatsz.</p><div class="vm-badge-grid" id="vmCustomGrid"></div></section>${special.length?`<section class="vm-settings-group vm-custom-section"><h4>Exkluzív badge-ek</h4><p>A neved mellett megjelenő badge-ek.</p>${special.map(b=>`<label class="vm-custom-exclusive">${chip(b)}<input type="checkbox" data-exclusive="${escape(b.id)}" ${hidden.includes(b.id)?'':'checked'}></label>`).join('')}</section>`:''}<button type="button" class="vm-action" id="vmCustomSave">Módosítások mentése</button><p id="vmCustomStatus" role="status"></p>`);back();
 const grid=()=>{document.getElementById('vmCustomCount').textContent=featured.length+' / 3';document.getElementById('vmCustomGrid').innerHTML=normal.map(b=>`<button type="button" class="vm-badge-card vm-custom-card" data-custom="${escape(b.id)}" aria-pressed="${featured.includes(b.id)}" ${featured.length===3&&!featured.includes(b.id)?'disabled':''}>${badgeEmblem(b)}<strong>${escape(b.name)}</strong><span class="vm-custom-check" aria-hidden="true">${featured.includes(b.id)?'✓':'○'}</span></button>`).join('')||'<p>Még nincs kiemelhető jelvényed.</p>';body.querySelectorAll('[data-custom]').forEach(el=>el.onclick=()=>{const id=el.dataset.custom;featured=featured.includes(id)?featured.filter(x=>x!==id):featured.length<3?[...featured,id]:featured;grid();preview();});};
 const select=document.getElementById('vmCustomTitle');select.value=title;select.onchange=()=>{title=select.value;preview();};body.querySelectorAll('[data-exclusive]').forEach(el=>el.onchange=()=>{hidden=el.checked?hidden.filter(x=>x!==el.dataset.exclusive):[...hidden,el.dataset.exclusive];preview();});grid();preview();
 document.getElementById('vmCustomSave').onclick=async()=>{const btn=document.getElementById('vmCustomSave'),status=document.getElementById('vmCustomStatus');btn.disabled=true;try{const {error}=await db.rpc('vasti_save_badge_preferences',{p_title:title||null,p_featured:featured,p_hidden:hidden});if(error)throw error;if(active()){status.className='vm-success';status.textContent='Beállítások mentve.';}}catch(e){if(active()){status.className='vm-error';status.textContent=safeMessage(e);}}finally{if(active())btn.disabled=false;}};
 }catch(e){if(active()){setBody(header+'<p class="vm-error">'+escape(safeMessage(e))+'</p>');back();}}
}

async function showBadges(){
 currentProfilePage='badges';const request=++badgeRequest, uid=user?.id;
 const header='<button type="button" class="vm-settings-back" id="vmBadgesBack">← Vissza a profilhoz</button><h2>Jelvényeim</h2>';
 setBody(header+'<p role="status">Jelvények betöltése…</p>');document.getElementById('vmBadgesBack').onclick=goProfileHome;
 let rows;try{const {data,error}=await db.rpc('vasti_own_badges');if(error)throw error;if(!Array.isArray(data))throw Error('Érvénytelen jelvényadatok.');rows=data.filter(b=>b.badge_group!=='exclusive'||!!b.earned_at);scheduleBadgeNotice();}catch(e){if(request===badgeRequest&&currentProfilePage==='badges'&&user?.id===uid&&!overlay.hidden){setBody(header+'<p class="vm-error">'+escape(safeMessage(e))+'</p><button class="vm-action" id="vmBadgeRetry">Újrapróbálkozás</button>');document.getElementById('vmBadgesBack').onclick=goProfileHome;document.getElementById('vmBadgeRetry').onclick=showBadges;}return;}
 if(request!==badgeRequest||currentProfilePage!=='badges'||user?.id!==uid||overlay.hidden)return;
 let tab='explore',filter='all';const eligible=rows.filter(b=>b.active&&b.badge_group!=='exclusive'), earned=eligible.filter(b=>b.earned_at).length;
 const next=eligible.filter(b=>b.badge_group==='milestone'&&!b.earned_at).sort((a,b)=>(a.progress?.[0]?.target||0)-(b.progress?.[0]?.target||0))[0];
 const draw=()=>{setBody(header+`<div class="vm-badge-summary"><strong>${earned} / ${eligible.length}</strong><span>Aktív jelvény megszerezve · ${eligible.length?Math.round(earned/eligible.length*100):0}%</span><span class="vm-badge-bar"><span style="width:${eligible.length?earned/eligible.length*100:0}%"></span></span></div>${next?`<button type="button" class="vm-badge-next" id="vmBadgeNext">${badgeEmblem(next)}<span><small>Következő mérföldkő</small><strong>${escape(next.name)}</strong>${badgeBar(next)}<small>${badgeProgress(next)}</small></span></button>`:''}<div class="vm-badge-tabs" aria-label="Jelvénycsoport">${[['explore','Felfedezés'],['app','VastiMap']].map(([k,t])=>`<button type="button" data-btab="${k}" aria-pressed="${tab===k}">${t}</button>`).join('')}</div><div class="vm-badge-tabs vm-badge-filters">${[['all','Összes'],['earned','Megszerezve'],['locked','Zárolt']].map(([k,t])=>`<button type="button" data-bfilter="${k}" aria-pressed="${filter===k}">${t}</button>`).join('')}</div><div id="vmBadgeGroups"></div>`);
 document.getElementById('vmBadgesBack').onclick=goProfileHome;body.querySelectorAll('[data-btab]').forEach(x=>x.onclick=()=>{tab=x.dataset.btab;draw()});body.querySelectorAll('[data-bfilter]').forEach(x=>x.onclick=()=>{filter=x.dataset.bfilter;draw()});if(next)document.getElementById('vmBadgeNext').onclick=()=>detail(next);
 const groups=tab==='explore'?['milestone','category','special']:['app','exclusive'];const visible=rows.filter(b=>groups.includes(b.badge_group)&&(filter==='all'||(filter==='earned'?!!b.earned_at:!b.earned_at)));
 document.getElementById('vmBadgeGroups').innerHTML=groups.map(g=>{const list=visible.filter(b=>b.badge_group===g);if(g==='milestone')list.sort((a,b)=>(a.progress?.[0]?.target||0)-(b.progress?.[0]?.target||0));return list.length?`<h3>${badgeGroups[g]}</h3><div class="vm-badge-grid">${list.map(b=>`<button type="button" class="vm-badge-card ${b.earned_at?'is-earned':'is-locked'}" data-bid="${escape(b.id)}">${badgeEmblem(b)}<strong>${escape(b.name)}</strong><small>${badgeProgress(b)}${!b.active?' · Archivált':''}</small>${b.badge_group!=='exclusive'?badgeBar(b):''}</button>`).join('')}</div>`:''}).join('')||'<p>Nincs ilyen jelvény.</p>';body.querySelectorAll('[data-bid]').forEach(x=>x.onclick=()=>detail(rows.find(b=>b.id===x.dataset.bid)));};
 const detail=b=>{if(!b)return;const exclusive=b.badge_group==='exclusive';const progress=Array.isArray(b.progress)?b.progress:[];const remaining=progress.length===1?Math.max(0,(Number(progress[0].target)||1)-(Number(progress[0].current)||0)):null;setBody(`<button type="button" class="vm-settings-back" id="vmBadgeDetailBack">← Vissza a jelvényekhez</button><div class="vm-badge-detail ${b.earned_at?'is-earned':'is-locked'}">${badgeEmblem(b)}<h2>${escape(b.name)}</h2><p>${escape(b.description)}</p></div>${exclusive?'':`<div class="vm-badge-condition"><div class="vm-badge-progress-heading"><span>Előrehaladás</span><strong>${badgeProgress(b)}</strong></div>${badgeBar(b)}${!b.earned_at&&remaining!==null?`<small>Még ${remaining} van hátra.</small>`:''}</div>`}<div class="vm-badge-detail-status">${b.earned_at?'Megszerezve · '+escape(new Date(b.earned_at).toLocaleDateString('hu-HU')):'Még nem szerezted meg'}${!b.active?' · Archivált':''}</div>${b.title?`<div class="vm-badge-condition"><strong>Feloldható cím</strong><span>${escape(b.title)}</span></div>`:''}`);document.getElementById('vmBadgeDetailBack').onclick=draw;body.scrollTop=0;};draw();
}

async function showOwnReviews(){
 currentProfilePage='reviews';
 setBody('<button id="vmReviewsBack" class="vm-settings-back">← Vissza a profilhoz</button><h2>Értékeléseim</h2><div id="vmOwnReviewList">Betöltés…</div>');
 document.getElementById('vmReviewsBack').onclick=goProfileHome;
 const list=document.getElementById('vmOwnReviewList');
 const {data,error}=await db.rpc('vasti_own_reviews');
 if(!list.isConnected)return;
 list.replaceChildren();if(error){list.textContent='Az értékelések nem tölthetők be.';return;}
 if(!data?.length){list.textContent='Még nincs saját értékelésed.';return;}
 for(const r of data){const card=document.createElement('article');card.className='vm-own-review';const name=window.vmGetPlaceById?.(r.place_id)?.name||`Hely #${r.place_id}`;card.innerHTML=`<strong>${escape(name)}</strong><div class="vm-own-review-meta"><span class="vm-own-review-stars">${'★'.repeat(r.stars)}${'☆'.repeat(5-r.stars)}</span><small>${escape(new Date(r.created_at).toLocaleDateString('hu-HU'))}</small></div>${r.body?`<p>${escape(r.body)}</p>`:''}`;const controls=document.createElement('div');controls.className='vm-own-review-controls';controls.append(button('Hely megnyitása',()=>{close();window.vmNavigateToPlace?.(Number(r.place_id))},'vm-action vm-secondary'),button('Törlés',async()=>{if(!confirm('Biztosan törlöd az értékelésedet?'))return;const {error}=await db.rpc('vasti_delete_own_review',{p_place_id:r.place_id});if(error){info('A törlés sikertelen.');return;}window.vmLoadReviewSummaries?.();if(list.isConnected)showOwnReviews();const el=document.getElementById('vmReviews');if(Number(el?.dataset.placeId)===Number(r.place_id))renderReviews(Number(r.place_id));},'vm-action vm-secondary'));card.append(controls);list.append(card);}
}

// Refactor 75: public profile, independent of own profile editor.
const publicColor=b=>/^#[0-9a-f]{6}$/i.test(b?.color)?b.color:'#9da7b5';
function publicChips(p){return (p?.exclusive||[]).map(b=>`<span class="vm-custom-chip" style="--badge-color:${publicColor(b)}">${badgeIcon(b.icon)}${escape(b.name)}</span>`).join('');}
function publicTitle(p){return p?.title?`<span class="vm-public-title" style="color:${publicColor(p.title)}">${escape(p.title.title)}</span>`:'';}
function publicPerson(p,name,avatar){const id=p?.user_id;return `<${id?'button':'span'} ${id?'type="button" data-public-user="'+escape(id)+'"':''} class="vm-public-person"><span class="vm-avatar">${avatarContent({display_name:name,avatar_path:avatar})}</span><span class="vm-public-person-text"><span class="vm-public-name"><strong>${escape(name)}</strong>${publicChips(p)}</span>${publicTitle(p)}</span></${id?'button':'span'}>`;}
let publicDialog=null;
async function openPublicProfile(id){
 publicDialog?.close();const d=document.createElement('dialog');d.className='vm-public-dialog';d.setAttribute('aria-label','Nyilvános profil');d.innerHTML='<button type="button" class="vm-public-close" aria-label="Bezárás">×</button><div class="vm-public-content" role="status">Betöltés…</div>';document.body.append(d);publicDialog=d;d.addEventListener('close',()=>{d.remove();if(publicDialog===d)publicDialog=null;});d.querySelector('button').onclick=()=>d.close();d.addEventListener('click',e=>{if(e.target===d)d.close()});d.showModal();
 const content=d.querySelector('.vm-public-content');try{const {data:p,error}=await db.rpc('vasti_public_miniprofile',{p_user:id});if(!d.open)return;if(error)throw error;if(!p){content.textContent='Ez a profil nem elérhető.';return;}
 content.innerHTML=`<div class="vm-public-hero"><span class="vm-avatar vm-avatar-large">${avatarContent(p)}</span><div class="vm-custom-name"><strong>${escape(p.display_name)}</strong>${publicChips(p)}</div>${publicTitle(p)}</div><div class="vm-public-stats">${[[p.visited,'Bejárt hely','map-pin'],[p.cities,'Település','map'],[p.badge_count,'Jelvény','medal']].map(([n,t,i])=>`<div>${badgeIcon(i)}<strong>${Number(n)||0}</strong><small>${t}</small></div>`).join('')}</div>${p.featured?.length?`<section class="vm-public-featured"><h3>Kiemelt jelvények</h3><div class="vm-custom-featured">${p.featured.map(b=>`<button type="button" class="vm-feature-tip" aria-label="${escape(b.name)}: ${escape(b.description)}" aria-expanded="false">${badgeEmblem(b)}<span class="vm-feature-tooltip" role="tooltip"><strong>${escape(b.name)}</strong><span>${escape(b.description)}</span><small>Megszerezve: ${escape(new Date(b.earned_at).toLocaleDateString('hu-HU'))}</small></span></button>`).join('')}</div></section>`:''}`;
 content.querySelectorAll('.vm-feature-tip').forEach(b=>b.onclick=()=>{const on=b.getAttribute('aria-expanded')!=='true';content.querySelectorAll('.vm-feature-tip').forEach(x=>x.setAttribute('aria-expanded','false'));b.setAttribute('aria-expanded',String(on));});
 }catch(e){if(d.open)content.textContent='A profil nem tölthető be.';console.warn(e);}
}
document.addEventListener('click',e=>{const b=e.target.closest?.('[data-public-user]');if(b){e.stopPropagation();openPublicProfile(b.dataset.publicUser);}},true);
async function renderReviews(placeId){
 const el=document.getElementById('vmReviews'),top=document.getElementById('vmReviewQuick');if(!el||!top||Number(el.dataset.placeId)!==Number(placeId))return;
 const token=Symbol();el.reviewToken=token;const active=()=>el.isConnected&&el.reviewToken===token;
 el.hidden=true;top.hidden=true;top.replaceChildren();el.replaceChildren();
 const {data,error}=await db.rpc('vasti_reviews_for_place',{p_place_id:placeId});if(!active()||error||!data)return;
 const items=data.items||[],own=items.find(r=>r.own),eligible=profile?.approved&&(own||marks.some(m=>Number(m.place_id)===Number(placeId)&&m.mark_type==='visited'));
 el.innerHTML='<h3>Értékelések</h3>';
 const score=Number(data.average).toLocaleString('hu-HU',{minimumFractionDigits:1,maximumFractionDigits:1});
 if(data.count){const summary=document.createElement('div');summary.className='vm-review-summary';summary.innerHTML=`<div class="vm-review-total"><strong>${score}</strong><span>★</span><small>${data.count} értékelés</small></div><div class="vm-review-distribution">${[5,4,3,2,1].map(n=>{const count=items.filter(r=>Number(r.stars)===n).length;return `<div><span>${n} ★</span><i><b style="width:${100*count/data.count}%"></b></i><span>${count}</span></div>`}).join('')}</div>`;el.append(summary);top.append(button(`★ ${score} · ${data.count} értékelés`,()=>el.scrollIntoView({behavior:'smooth',block:'start'}),'vm-review-jump'));top.lastElementChild.insertAdjacentHTML('beforeend','<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>');}
 const list=document.createElement('div');list.className='vm-review-list';el.append(list);
 const status=document.createElement('p');status.setAttribute('role','status');el.append(status);
 const openEditor=()=>{const existing=el.querySelector('form');if(existing){existing.scrollIntoView({block:'nearest',behavior:'smooth'});return;}const form=document.createElement('form');form.className='vm-review-form';form.innerHTML='<fieldset class="vm-review-stars"><legend>Értékelés</legend>'+[1,2,3,4,5].map(n=>`<label><input type="radio" required name="stars" value="${n}" aria-label="${n} csillag"><span aria-hidden="true">★</span></label>`).join('')+'</fieldset><label>Vélemény (opcionális)<textarea name="body" maxlength="1000" rows="4"></textarea></label><button class="vm-action" type="submit">Mentés</button>';form.elements.stars.value=own?.stars||'';const paintStars=()=>form.querySelectorAll('.vm-review-stars label').forEach(l=>l.classList.toggle('is-filled',Number(l.querySelector('input').value)<=Number(form.elements.stars.value)));form.addEventListener('change',paintStars);paintStars();form.elements.body.value=own?.body||'';form.append(button('Mégse',()=>{form.remove();el.hidden=!data.count;},'vm-action vm-secondary'));el.hidden=false;el.append(form);form.scrollIntoView({block:'nearest',behavior:'smooth'});form.onsubmit=async e=>{e.preventDefault();const submit=form.querySelector('[type=submit]');submit.disabled=true;const result=await db.rpc('vasti_save_review',{p_place_id:placeId,p_stars:Number(form.elements.stars.value),p_body:form.elements.body.value.trim()});if(!active())return;if(result.error){status.textContent='Nem sikerült menteni: '+result.error.message;submit.disabled=false;}else {renderReviews(placeId);window.vmLoadReviewSummaries?.();scheduleBadgeNotice();}};};
 const removeOwn=async()=>{if(!confirm('Biztosan törlöd az értékelésedet?'))return;const {error}=await db.rpc('vasti_delete_own_review',{p_place_id:placeId});if(!active())return;if(error)status.textContent='A törlés sikertelen.';else {renderReviews(placeId);window.vmLoadReviewSummaries?.();}};
 const draw=(all=false)=>{list.replaceChildren();const visible=all?items:items.slice(0,3);if(!all&&own&&!visible.includes(own))visible.push(own);for(const r of visible){const article=document.createElement('article');article.className='vm-review-item';article.innerHTML=`<div class="vm-review-author"><div class="vm-review-person">${publicPerson(r.identity,r.name,r.avatar_path)}<small>${escape(new Date(r.created_at).toLocaleDateString('hu-HU'))}</small></div><span class="vm-review-score">${'★'.repeat(r.stars)}${'☆'.repeat(5-r.stars)}</span></div>${r.body?`<p>${escape(r.body)}</p>`:''}`;if(r.own&&profile?.approved){const controls=document.createElement('div');controls.className='vm-review-controls';controls.append(button('Szerkesztés',openEditor,'vm-action vm-secondary'),button('Törlés',removeOwn,'vm-action vm-review-delete'));article.append(controls);}list.append(article);}if(!all&&items.length>visible.length)list.append(button('Összes értékelés',()=>draw(true),'vm-action vm-secondary'));};draw();
 if(eligible)top.append(button(own?'★ Értékelésem':'☆ Értékelem',openEditor,'vm-review-quick-action'));
 top.hidden=!top.childElementCount;el.hidden=!data.count;
}
async function renderPlaceExtras(placeId){
const actions=document.getElementById('vmPlaceMarkActions'),section=document.getElementById('vmPlaceVisitorsSection');
if(!actions||!section||Number(actions.dataset.placeId)!==Number(placeId))return;
renderPlaceReport(placeId);
renderReviews(placeId);
if(!profile?.approved){actions.innerHTML='';section.innerHTML='';section.hidden=true;return}
const visited=marks.some(m=>m.place_id===placeId&&m.mark_type==='visited'),bucket=marks.some(m=>m.place_id===placeId&&m.mark_type==='bucket_list');
actions.innerHTML=`<div class="vm-mark-actions"><label class="vm-mark-checkbox"><input type="checkbox" data-mark="visited" ${visited?'checked':''}><span class="vm-mark-checkvisual" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m5 12 4 4L19 6"/></svg></span><span>Bejárva</span></label><button type="button" data-mark="bucket_list" class="${bucket?'vm-active':''}" aria-pressed="${bucket}"><svg class="vm-boot-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 3h8v8l3 3h4a3 3 0 0 1 3 3v3H3v-6l1-4V3Z M3 17h19 M8 7h4 M8 10h4 M10 13h4"/></svg> ${bucket?'Bakancslistán':'Bakancslistára'}</button></div>`;
actions.querySelectorAll('[data-mark]').forEach(b=>{if(b.tagName==='INPUT')b.onchange=()=>toggleMark(placeId,b.dataset.mark);else b.onclick=()=>toggleMark(placeId,b.dataset.mark)});
const peopleIcon='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M22 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75"/><circle cx="9" cy="7" r="4"/></svg>';
const heading=`<span class="vm-visitor-heading">${peopleIcon}<span>Már bejárta</span></span>`;
const status=message=>{section.innerHTML=`<div class="vm-visitor-card">${heading}<p class="vm-visitor-empty">${message}</p></div>`};
const current=()=>section.isConnected&&Number(section.dataset.placeId)===Number(placeId)&&profile?.approved;
section.hidden=false;status('Betöltés…');
let names=null; // Fetch current privacy and display preferences.
if(!names){const {data,error}=await db.rpc('vasti_place_visitors_public',{p_place_id:placeId});if(error){if(current())status('A látogatók nem tölthetők be.');console.warn(error.message);return}names=shuffle((data||[]).filter(Boolean))}
if(!current())return;
if(!names.length){status('Még senki nem jelölte be, hogy itt járt.');return}
const shown=names.length>5?names.slice(0,4):names;
const avatar=n=>`<span class="vm-avatar" title="${escape(n.display_name)}">${avatarContent(n)}</span>`;
section.innerHTML=`<div class="vm-visitor-card"><button type="button" class="vm-visitor-bar" aria-expanded="false" aria-controls="vmVisitorNames"><span class="vm-visitor-top">${heading}<span class="vm-visitor-count">${names.length}</span><svg class="vm-visitor-chevron" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg></span><span class="vm-visitor-avatars">${shown.map(avatar).join('')}${names.length>5?`<span class="vm-avatar vm-more-avatar">+${names.length-4}</span>`:''}</span></button><div id="vmVisitorNames" class="vm-visitor-names" hidden>${names.map(n=>`<div class="vm-visitor-person">${publicPerson(n,n.display_name,n.avatar_path)}</div>`).join('')}</div></div>`;
const bar=section.querySelector('.vm-visitor-bar'),list=section.querySelector('.vm-visitor-names');section.querySelector('.vm-visitor-card').onclick=()=>{list.hidden=!list.hidden;bar.setAttribute('aria-expanded',String(!list.hidden))};
}
window.vmRenderPlaceExtras=renderPlaceExtras;
// Re-read approval after sign-in or sign-out; do not trust localStorage for access.
db.auth.onAuthStateChange((event)=>{if(event!=='TOKEN_REFRESHED' && event!=='USER_UPDATED')setTimeout(refresh,0)});
refresh().then(()=>{if(new URLSearchParams(location.search).get('security')==='logout-all'){overlay.hidden=false;document.body.style.overflow='hidden';if(profile?.approved){showEdit();info('A biztonsági művelethez kattints a Kijelentkezés minden eszközről gombra.')}else info('Jelentkezz be a biztonsági művelethez.');}}).catch(console.error);
})();
