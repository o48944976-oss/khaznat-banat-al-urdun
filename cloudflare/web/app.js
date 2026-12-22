'use strict';
const $=id=>document.getElementById(id),main=$('main'),modal=$('modal'),modalContent=$('modalContent');
let categories=['فساتين','بلوزات وقمصان','بناطيل وتنانير','جاكيتات ومعاطف','أحذية','حقائب وإكسسوارات','ملابس أطفال','عطور','عبايات وجلابيب','أخرى'];
const conditions=['جديدة','شبه جديدة','جيدة','مستعملة'];
const states={active:'متاحة',sold:'مباعة',hidden:'مخفي من الإدارة',deleted:'محذوف',reserved:'محجوزة',pending:'قيد المراجعة',rejected:'تحتاج تعديل'};
const itemStatus=i=>i.status==='active'?(i.review==='pending'?'pending':i.review==='rejected'?'rejected':i.reserved?'reserved':'active'):i.status;
const canManageMarket=user=>user?.role==='admin'||user?.moderator===true;
const config={oauth:{},governorates:[],cities:[],categoryTree:[],otp:false,push:null,live:false,review_required:true};
const pageNames={favorites:'المفضلة',bag:'حقيبتي',mine:'إعلاناتي',new:'إضافة إعلان',chat:'المحادثات',account:'حسابي','account-settings':'إعدادات الحساب',support:'المساعدة والإبلاغ',admin:'لوحة الإدارة',notifications:'التنبيهات',seller:'خزانة البائعة',following:'المتابعات',alerts:'التنبيهات والبحوث'};
const state={user:null,page:'home',q:'',category:'',sort:'',location:'',governorate:'',adminQuery:'',pageNo:1,condition:'',size:'',brand:'',color:'',neighborhood:'',min_price:'',max_price:'',delivery:'',verified:'',sellerId:null,chatContext:null,favorites:new Set(),bag:new Set(),items:new Map(),threadId:null,threadSignature:null,older:[],threads:[],adminTab:'users',pending:null,view:0};
const esc=x=>String(x??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const money=x=>Number(x).toLocaleString('ar-JO',{maximumFractionDigits:3});
const img=id=>'/api/images/'+Number(id);
const date=x=>x?new Date(x).toLocaleDateString('ar-JO',{month:'short',day:'numeric',hour:'2-digit',minute:'2-digit'}):'';
const errMsg=e=>e instanceof Error?e.message:'حدث خطأ غير متوقع';
let toastTimer=0;
function toast(msg,error=false){const t=$('toast');t.textContent=msg;t.className='toast show'+(error?' error':'');clearTimeout(toastTimer);toastTimer=setTimeout(()=>t.className='toast',4200)}
async function api(path,method='GET',data){
 let resp;try{resp=await fetch('/api'+path,{method,credentials:'same-origin',headers:data===undefined?{}:{'Content-Type':'application/json'},body:data===undefined?undefined:JSON.stringify(data)})}catch{throw new Error('تعذر الاتصال بالخادم. تحققي من تشغيل الموقع والاتصال بالإنترنت.')}
 let payload;try{payload=await resp.json()}catch{throw new Error('استجابة غير متوقعة من الخادم')}
 if(!resp.ok){if(resp.status===401&&state.user){state.user=null;state.favorites.clear();state.bag.clear();state.threads=[];state.older=[];state.threadId=null;updateNav();go('home');toast('انتهت جلسة الدخول أو لم يعد الحساب متاحاً',true)}throw new Error(payload.error||'تعذر إكمال العملية')}
 return payload;
}
function updateNav(){
 const accountPages=['account','account-settings','favorites','bag','following','alerts','mine','admin','support','notifications'];
 const selected=accountPages.includes(state.page)?'account':state.page;
 for(const button of $('appNav').querySelectorAll('button')){
  if(button.dataset.page===selected)button.setAttribute('aria-current','page');
  else button.removeAttribute('aria-current');
 }


 $('accountLabel').textContent=state.user?'حسابي':'تسجيل الدخول';
 if(!state.user){updateUnread(0);updateNotices(0)}
}
function updateNotices(n){const el=$('noticeTop');el.hidden=!n;el.textContent=n>99?'99+':n}
function updateUnread(n){const el=$('unreadTop');el.hidden=!n;el.textContent=n>99?'99+':n}
function setModal(html,style='',keepPosition=false){
 const scroll=keepPosition?modal.scrollTop:0;
 modal.classList.toggle('product-modal',style==='product');
 const close=style==='product'?'':'<button type="button" class="modal-close" data-action="close" aria-label="إغلاق">×</button>';
 modalContent.innerHTML='<div class="modal-inner">'+close+html+'</div>';
 if(!modal.open)modal.showModal();
 modal.scrollTop=scroll;
}
function closeModal(){
 if(modal.open)modal.close();
 modal.classList.remove('product-modal');
 delete modal.dataset.product;
 modalContent.replaceChildren();
}
function dismissDetail(){
 if(history.state?.item)history.back();
 else closeModal();
}
window.addEventListener('popstate',async event=>{
 const route=event.state;
 if(!route?.market)return;
 closeModal();
 const previousFilters=JSON.stringify([filterParams(),state.pageNo]);
 if(route.page==='search')restoreSearch(new URLSearchParams(location.search));
 if(route.page==='home'&&state.page!=='home')restoreSearch(new URLSearchParams());
 const filtersChanged=route.page==='search'&&previousFilters!==JSON.stringify([filterParams(),state.pageNo]);
 if(state.page!==route.page||filtersChanged||(route.page==='chat'&&state.threadId!==route.key)||(route.page==='seller'&&state.sellerId!==route.key)){
  await go(route.page,route.key,{readHistory:true});
 }
 if(route.item)await openDetail(route.item,false).catch(e=>toast(errMsg(e),true));
});
modal.addEventListener('cancel',event=>{
 if(history.state?.item){event.preventDefault();dismissDetail()}
});
function field(label,name,value='',type='text',extra=''){return '<div class="field"><label for="f-'+name+'">'+esc(label)+'</label><input id="f-'+name+'" name="'+name+'" type="'+type+'" value="'+esc(value)+'" '+extra+'></div>'}
function select(label,name,options,value){return '<div class="field"><label for="f-'+name+'">'+esc(label)+'</label><select id="f-'+name+'" name="'+name+'" required>'+options.map(o=>'<option '+(o===value?'selected':'')+'>'+esc(o)+'</option>').join('')+'</select></div>'}
function textarea(label,name,value='',extra=''){return '<div class="field full"><label for="f-'+name+'">'+esc(label)+'</label><textarea id="f-'+name+'" name="'+name+'" '+extra+'>'+esc(value)+'</textarea></div>'}
function head(title,desc=''){return '<div class="page-head"><h1>'+esc(title)+'</h1>'+(desc?'<p class="muted">'+esc(desc)+'</p>':'')+'</div>'}
function empty(title,desc='',cta=false){return '<div class="empty"><h3>'+esc(title)+'</h3><p>'+esc(desc)+'</p>'+(cta?'<button class="btn primary" data-action="go" data-page="home">تصفحي السوق</button>':'')+'</div>'}
function action(name,text,id,cls='btn outline',extra=''){return '<button class="'+cls+'" data-action="'+name+'" data-id="'+Number(id)+'" '+extra+'>'+esc(text)+'</button>'}
function requireLogin(cb){if(state.user){return true}state.pending=cb;showAuth();return false}
function authPasswordField(register){
 const autocomplete=register?'new-password':'current-password';
 const minimum=register?' minlength="10"':'';
 return '<div class="field"><label for="f-password">كلمة المرور</label><div class="auth-password-control">'+
  '<input id="f-password" name="password" type="password" required maxlength="128"'+minimum+' autocomplete="'+autocomplete+'" autocapitalize="none" spellcheck="false">'+
  '<button type="button" class="btn outline" data-action="toggle-auth-password" aria-controls="f-password">إظهار</button></div></div>';
}
function showAuth(register=false){
 const title=register?'أنشئي حسابك':'أهلاً بعودتك';
 const social=[['google','Google','G'],['facebook','Facebook','f']].map(([provider,name,icon])=>'<button type="button" class="btn outline" data-action="oauth" data-value="'+provider+'" '+(config.oauth[provider]?'':'disabled')+'><span class="social-icon provider-'+provider+'">'+icon+'</span> متابعة باستخدام '+name+(config.oauth[provider]?'':'<small>قريباً</small>')+'</button>').join('');
 setModal('<div class="modal-head"><h2>'+title+'</h2><p class="muted">'+(register?'انضمي إلى مجتمع خزانة بنات الأردن.':'سجلي الدخول لإضافة الإعلانات والتواصل.')+'</p></div><div class="social-options">'+social+'</div><div class="form-note">أو تابعي برقم موبايل أردني</div><form id="authForm" data-register="'+register+'"><div class="form-grid">'+(register?field('الاسم الظاهر','name','','text','required minlength="2" maxlength="60" autocomplete="name"')+field('رقم الموبايل الأردني','phone','','tel','required dir="ltr" autocomplete="tel" placeholder="07XXXXXXXX"')+(!config.otp?'<p class="form-note full">يبقى الرقم خاصًا. ملكية الرقم غير موثّقة.</p>':'')+(config.otp?'<div class="field"><label>رمز التحقق</label><input name="otp" maxlength="10" inputmode="numeric" required><button type="button" class="btn outline" data-action="send-otp">إرسال رمز SMS</button></div>':'')+field('المدينة (اختياري)','location','','text','maxlength="80"'):field('رقم الهاتف أو البريد السابق','identifier','','text','required autocomplete="username"'))+authPasswordField(register)+'</div>'+(register&&config.turnstile?'<div id="humanCheck"></div>':'')+'<div class="form-error" aria-live="polite"></div><div class="form-actions"><button class="btn primary">'+(register?'إنشاء حساب':'تسجيل الدخول')+'</button></div></form><div class="modal-switch"><small>'+(register?'لديك حساب؟':'ليس لديك حساب؟')+'</small><button data-action="auth-switch" data-register="'+!register+'">'+(register?'سجلي الدخول':'إنشاء حساب')+'</button></div>'+(!register?'<div class="modal-switch"><button data-action="recover">نسيت كلمة المرور؟</button></div>':''));
 modalContent.querySelector('.modal-inner').insertAdjacentHTML('beforeend','<p class="auth-policy"><a href="/policies.html">الخصوصية والشروط</a></p>');
 if(register&&config.turnstile)renderTurnstile();
}
let turnstileLoad;
function renderTurnstile(){
 if(!turnstileLoad)turnstileLoad=new Promise((resolve,reject)=>{if(window.turnstile)return resolve();const script=document.createElement('script');script.src='https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';script.onload=resolve;script.onerror=reject;document.head.append(script)});
 turnstileLoad.then(()=>{const el=$('humanCheck');if(el&&el.isConnected)window.turnstile.render(el,{sitekey:config.turnstile,callback:token=>{const f=el.closest('form');if(f)f.dataset.turnstile=token},'expired-callback':()=>{const f=el.closest('form');if(f)f.dataset.turnstile=''}})}).catch(()=>toast('تعذر تحميل التحقق الأمني',true));
}
async function syncSaved(){
 if(!state.user){state.favorites.clear();state.bag.clear();return}
 const userId=state.user.id;
 const [fav,bag]=await Promise.all([api('/favorites'),api('/bag')]);
 if(state.user?.id===userId){state.favorites=new Set(fav.map(x=>x.id));state.bag=new Set(bag.map(x=>x.id))}
}
function recordRoute(page,key,replace){
 const url=new URL(location.pathname,location.origin);
 if(page==='seller'&&key)url.searchParams.set('seller',key);
 else if(page==='chat'&&key)url.searchParams.set('chat',key);
 else if(page!=='home')url.searchParams.set('page',page);
 if(page==='search'){
  for(const key of filterKeys)if(state[key])url.searchParams.set(key,state[key]);
  if(state.pageNo>1)url.searchParams.set('p',state.pageNo);
 }
 const route={market:true,page,key};
 if(replace||history.state?.item)history.replaceState(route,'',url);
 else if(location.pathname+location.search!==url.pathname+url.search)history.pushState(route,'',url);
 else if(!history.state?.market)history.replaceState(route,'',url);
}
async function go(page,thread=null,{readHistory=false,replace=false}={}){
 if(!Object.hasOwn(pageNames,page)&&!['home','search'].includes(page))page='home';
 if(!['home','search','seller'].includes(page)&&!state.user){requireLogin(()=>go(page,thread));return}
 if(page==='admin'&&!canManageMarket(state.user)){toast('هذه الصفحة للإدارة فقط',true);return}
 if(!readHistory)recordRoute(page,thread,replace);
 state.page=page;state.view++;state.threadId=page==='chat'?thread:null;if(page==='seller')state.sellerId=thread||state.sellerId;state.threadSignature=null;state.older=[];state.olderHasMore=false;state.threads=[];
 document.body.dataset.page=page;updateNav();closeModal();window.scrollTo({top:0});
 const view=state.view;main.innerHTML='<div class="loading">جارٍ التحميل…</div>';
 try{
  if(['home','search'].includes(page))await renderHome(view);
  else if(['favorites','bag','mine'].includes(page))await renderCollection(page,view);
  else if(page==='new')renderListingForm();
  else if(page==='chat')await renderChat(view,thread);
  else if(page==='account')renderAccount();
  else if(page==='account-settings')renderAccountSettings();
  else if(page==='support')renderSupport();
  else if(page==='admin')await renderAdmin(view);
  else if(page==='seller')await renderSeller(view,state.sellerId);
  else if(page==='notifications')await renderNotices(view);
  else if(page==='following')await renderFollowing(view);
  else if(page==='alerts')await renderAlerts(view);
 }catch(e){if(state.view===view)main.innerHTML=empty('تعذر تحميل الصفحة',errMsg(e))+'<div class="form-actions"><button class="btn primary" data-action="go" data-page="'+page+'">إعادة المحاولة</button></div>'}
}
function card(i,context){
 state.items.set(i.id,i);
 const managed=context==='mine',saved=state.favorites.has(i.id);
 const photo=i.image_ids?.[0]?'<img loading="lazy" decoding="async" src="'+img(i.image_ids[0])+'" alt="">':'<span class="photo-placeholder">لا توجد صورة</span>';
 const badge=managed||i.status!=='active'?states[itemStatus(i)]:i.reserved?'محجوزة':i.promoted?'مميزة':'';
 const favorite=managed?'':'<button type="button" aria-label="'+(saved?'إزالة من المفضلة':'إضافة للمفضلة')+'" aria-pressed="'+saved+'" class="favorite-icon '+(saved?'saved':'')+'" data-action="favorite" data-id="'+i.id+'">'+(saved?'♥':'♡')+'</button>';
 let manage='';
 if(managed){
  if(i.status!=='hidden'){
   manage+=action('edit','تعديل',i.id);
   if(i.status==='active'&&!i.reserved)manage+=action('set-status','حجز',i.id,'btn outline','data-status="reserved"');
   manage+=action('set-status',i.status==='active'&&!i.reserved?'تم البيع':i.reserved?'إلغاء الحجز':'إعادة النشر',i.id,'btn secondary','data-status="'+(i.status==='active'&&!i.reserved?'sold':'active')+'"');
  }
  manage+=action('delete','حذف',i.id,'btn danger');
  if(i.status==='active'&&i.review==='approved')manage+=action('promote','تمييز',i.id);
 }
 return '<article class="item-card"><div class="photo-wrap"><button type="button" class="item-photo" data-action="detail" data-id="'+i.id+'" aria-label="'+esc(i.title)+'">'+photo+'</button>'+
  (badge?'<span class="status-tag">'+esc(badge)+'</span>':'')+favorite+'</div><div class="card-body"><button class="card-title" data-action="detail" data-id="'+i.id+'">'+esc(i.title)+'</button>'+
  '<div class="card-price">'+money(i.price)+' <small>د.أ</small></div><p class="card-location">'+esc([i.location||'الأردن',i.size].filter(Boolean).join(' · '))+'</p>'+
  (managed&&i.review_note?'<p class="form-note">'+esc(i.review_note)+'</p>':'')+(manage?'<div class="card-actions">'+manage+'</div>':'')+'</div></article>';
}
function uiIcon(name){return '<span class="ui-icon icon-'+name+'" aria-hidden="true"></span>'}
const filterKeys=['q','category','location','governorate','sort','size','condition','brand','color','neighborhood','min_price','max_price','delivery','verified'];
function restoreSearch(params){
 for(const key of filterKeys)state[key]=params.get(key)??'';
 const page=Number(params.get('p')||1);
 state.pageNo=Number.isSafeInteger(page)&&page>0?Math.min(page,100000):1;
}
function filterParams(){return Object.fromEntries(filterKeys.map(k=>[k,state[k]||'']))}
function options(opts,value,placeholder){return '<option value="">'+esc(placeholder)+'</option>'+opts.map(o=>'<option '+(o===value?'selected':'')+'>'+esc(o)+'</option>').join('')}
function regionOptions(selected){
 const rows=[...config.governorates];
 if(selected?.code&&selected.name&&!rows.some(x=>x.code===selected.code))rows.push(selected);
 return '<option value="">كل المحافظات</option>'+rows.map(x=>'<option value="'+esc(x.code)+'" '+(x.code===selected?.code?'selected':'')+'>'+esc(x.name)+'</option>').join('');
}
function cityOptions(code){
 return config.cities.filter(x=>!code||x.code===code).map(x=>'<option value="'+esc(x.name)+'"></option>').join('');
}
function avatar(user,cls='profile-avatar'){
 return user.avatar?'<img class="'+cls+'" src="/api/avatars/'+Number(user.id)+'/'+esc(user.avatar)+'" alt="">':'<span class="'+cls+'" aria-hidden="true">'+esc(user.name.slice(0,1))+'</span>';
}
function photoTile(id,item,position){
 return '<div class="pic-tile"><img src="'+img(id)+'" alt="صورة الإعلان" loading="lazy" decoding="async">'+
 (position===0?'<span class="form-note">الصورة الرئيسية</span>':'<button type="button" class="btn outline" data-action="move-image" data-id="'+id+'" data-item="'+item+'">تقديم الصورة</button>')+
 '<button type="button" class="btn danger" data-action="delete-image" data-id="'+id+'" data-item="'+item+'">حذف الصورة</button></div>';
}
function marketCategories(list){
 const selected=list.find(c=>c.name===state.category);
 const visible=list.filter(c=>!c.parent_name||c.parent_name===state.category||c.parent_name===selected?.parent_name);
 const symbols={'الملابس النسائية':'coat','فساتين':'coat','أحذية':'shoe','حقائب':'bag','حقائب وإكسسوارات':'bag','عطور':'bottle','الإكسسوارات':'spark','المجوهرات':'spark','منتجات التجميل والعناية':'bottle'};
 return '<section class="category-panel" aria-labelledby="categoryHeading"><div class="section-head"><h2 id="categoryHeading">تصفحي الأقسام</h2></div><div class="market-categories">'+
  [{name:''},...visible].map(({name})=>'<button type="button" class="market-category" aria-pressed="'+(state.category===name)+'" data-action="category" data-value="'+esc(name)+'"><span class="category-icon">'+uiIcon(symbols[name]||'grid')+'</span><span>'+esc(name||'الكل')+'</span></button>').join('')+'</div></section>';
}
function marketSearch(search){
 const formId=search?'filterForm':'quickSearch';
 const query='<div class="market-search">'+uiIcon('search')+
  '<input type="search" name="q" aria-label="ابحثي عن قطعة" value="'+esc(state.q)+'" placeholder="ابحثي عن فستان، ماركة، حقيبة…"><button class="btn primary">بحث</button></div>';
 if(!search)return '<form id="'+formId+'" class="market-search-form">'+query+'</form>';
 const sortOptions=[['','الأحدث'],['cheap','الأقل سعراً'],['expensive','الأعلى سعراً'],['popular','الأكثر مشاهدة']];
 const showFilters=filterKeys.slice(2).some(k=>state[k]);
 const fields=[['location','المدينة'],['size','المقاس'],['brand','الماركة'],['color','اللون'],['neighborhood','الحي'],['min_price','من سعر'],['max_price','إلى سعر']];
 return '<form id="'+formId+'" class="market-search-form">'+query+
  '<details class="search-filter-panel" '+(showFilters?'open':'')+'><summary>'+uiIcon('filter')+' تصفية وترتيب</summary><div class="search-filter-grid">'+
  '<label>المحافظة<select name="governorate">'+regionOptions({code:state.governorate})+'</select></label>'+
  '<label>الترتيب<select name="sort">'+sortOptions.map(([value,label])=>'<option value="'+value+'" '+(value===state.sort?'selected':'')+'>'+label+'</option>').join('')+'</select></label>'+
  '<label>الحالة<select name="condition">'+options(conditions,state.condition,'كل الحالات')+'</select></label>'+
  fields.map(([key,label])=>'<label>'+label+'<input name="'+key+'" value="'+esc(state[key])+'"'+(key.endsWith('_price')?' type="number" min="0" max="100000" step="0.001"':'')+'></label>').join('')+
  '<label class="checkrow"><input type="checkbox" name="delivery" value="1" '+(state.delivery?'checked':'')+'> التوصيل</label>'+
  '<label class="checkrow"><input type="checkbox" name="verified" value="1" '+(state.verified?'checked':'')+'> حساب موثّق</label>'+
  '</div><div class="search-filter-actions"><button class="btn primary">تطبيق الفلاتر</button><button type="button" class="btn outline" data-action="clear-filters">مسح</button><button type="button" class="btn outline" data-action="save-search">حفظ البحث</button></div></details></form>';
}
async function renderHome(view){
 const params=new URLSearchParams({...filterParams(),page:state.pageNo});
 const data=await api('/items?'+params);
 if(state.view!==view)return;
 const pages=Math.max(1,Math.ceil(data.total/24));
 if(state.pageNo>pages){state.pageNo=pages;return go(state.page,null,{replace:true})}
 const search=state.page==='search';
 const feature='<section class="market-feature"><div><h1>أناقتك، بطريقتك.</h1><p>اكتشفي الأزياء من خزائن بنات الأردن.</p><button type="button" class="btn" data-action="go" data-page="new">أضيفي قطعتك '+uiIcon('plus')+'</button></div><img src="/fashion-banner.webp" fetchpriority="high" decoding="async" alt=""></section>';
 const pager=pages>1?'<div class="pager"><button class="btn outline" data-action="page-next" data-value="-1" '+(state.pageNo===1?'disabled':'')+'>السابق</button><small>'+state.pageNo+' / '+pages+'</small><button class="btn outline" data-action="page-next" data-value="1" '+(state.pageNo===pages?'disabled':'')+'>التالي</button></div>':'';
 main.innerHTML=(search?head('البحث'):'')+marketSearch(search)+(search?'':feature)+marketCategories(config.categoryTree)+
  '<section class="market-feed" aria-labelledby="feedHeading"><div class="section-head"><h2 id="feedHeading">'+(search?'نتائج البحث':'أحدث القطع')+'</h2><small>'+data.total+' إعلان</small></div>'+
  (data.items.length?'<div class="item-grid">'+data.items.map(x=>card(x,'home')).join('')+'</div>':empty('لا توجد قطع مطابقة','جربي تغيير الفلاتر أو اختاري قسمًا آخر.'))+pager+'</section>';
}
async function renderCollection(page,view){
 const items=await api(page==='mine'?'/my-items':'/'+page);if(state.view!==view)return;
 if(page==='favorites')state.favorites=new Set(items.map(x=>x.id));
 if(page==='bag')state.bag=new Set(items.map(x=>x.id));
 main.innerHTML=head(pageNames[page],page==='mine'?'أديري القطع والسعر وحالة البيع.':page==='bag'?'القطع المحفوظة للرجوع إليها. الحقيبة لا تعني إجراء عملية شراء.':'كل القطع التي أعجبتك في مكان واحد.')+(page==='mine'?'<div class="form-actions"><button class="btn primary" data-action="go" data-page="new">＋ أضيفي إعلاناً</button></div>':'')+'<div class="section-head"><small>'+items.length+' قطعة</small></div><div class="item-grid">'+(items.length?items.map(x=>card(x,page)).join(''):empty('لا توجد قطع بعد',page==='mine'?'ابدئي بإضافة إعلان لقطعة من خزانتك.':'احفظي القطع من السوق لتظهر هنا.',page!=='mine'))+'</div>';
}
function renderListingForm(item=null){
 const edit=!!item;state.items.set(item?.id,item);
 const oldPics=(item?.image_ids||[]).map((x,index)=>photoTile(x,item.id,index)).join('');
 const check=(name,label,checked)=>'<label class="checkrow"><input type="checkbox" name="'+name+'" value="1" '+(checked?'checked':'')+'> '+label+'</label>';
 main.innerHTML=head(edit?'تعديل الإعلان':'أضيفي قطعة من خزانتك',config.review_required?'الإعلانات الجديدة تمرّ بمراجعة الإدارة قبل ظهورها.':'اكتبي التفاصيل وأضيفي صوراً واضحة.')+'<form id="listingForm" class="panel" data-id="'+(item?.id||0)+'"><div class="form-grid">'+field('عنوان القطعة','title',item?.title,'text','required minlength="2" maxlength="90" placeholder="مثال: فستان سهرة أخضر"')+select('القسم','category',[...new Set([...categories,item?.category].filter(Boolean))],item?.category||'أخرى')+field('السعر (د.أ)','price',item?.price,'number','required min="0" max="100000" step="0.001"')+'<div class="field"><label for="governorate">المحافظة</label><select id="governorate" name="governorate" '+(!edit?'required':'')+'>'+regionOptions(item?.governorate).replace('كل المحافظات','اختاري المحافظة')+'</select></div>'+field('المدينة','location',item?.location||state.user.location,'text','required maxlength="80" placeholder="مثال: عمّان" list="listingCities"')+'<datalist id="listingCities">'+cityOptions(item?.governorate?.code)+'</datalist>'+field('الحي','neighborhood',item?.neighborhood,'text','maxlength="80"')+field('المقاس','size',item?.size,'text','maxlength="40" placeholder="S، M، 38…"')+field('الماركة','brand',item?.brand,'text','maxlength="60"')+field('اللون','color',item?.color,'text','maxlength="40"')+select('الحالة','condition',conditions,item?.condition||'جيدة')+'<div class="field">'+check('delivery','التوصيل متوفر',item?.delivery)+check('negotiable','السعر قابل للتفاوض',item?.negotiable)+'</div>'+textarea('الوصف','description',item?.description,'maxlength="1500" placeholder="أي تفاصيل مهمة عن القطعة"')+'<div class="field full"><label>صور القطعة</label><div class="upload-zone"><label for="images">اختاري من 1 إلى 4 صور بأي صيغة يدعمها جهازك</label><small>يتم ضغطها تلقائياً إلى 1 ميغابايت للصورة بدون رفض الحجم الأصلي. '+(edit?'· تضاف الصور الجديدة إلى الصور الحالية، بحد أقصى أربع صور.':'')+'</small><input id="images" type="file" multiple accept="image/*" '+(!edit?'required':'')+'><div class="previews" id="currentPhotos">'+oldPics+'</div><div class="previews" id="previews"></div></div></div></div><div class="form-error" aria-live="polite"></div><div class="form-actions"><button class="btn primary">'+(edit?'حفظ التعديلات':'نشر الإعلان')+'</button><button type="button" class="btn outline" data-action="go" data-page="'+(edit?'mine':'home')+'">إلغاء</button></div></form>';
}
async function openDetail(n,pushHistory=true){
 const i=await api('/items/'+n);state.items.set(i.id,i);const photos=i.image_ids||[],own=state.user?.id===i.user_id;
 if(pushHistory&&history.state?.item!==n){
  const route=history.state?.market?history.state:{market:true,page:state.page,key:state.threadId??state.sellerId??null};
  const url=new URL(location.href);
  url.searchParams.set('item',n);
  if(route.item)history.replaceState({...route,item:n},'',url);
  else history.pushState({...route,item:n},'',url);
 }
 if(!own&&i.status==='active'&&i.review==='approved')api('/items/'+n+'/view','POST',{}).catch(()=>{});
 const facts=[i.size&&'المقاس: '+i.size,i.brand&&'الماركة: '+i.brand,i.color&&'اللون: '+i.color,i.neighborhood&&'الحي: '+i.neighborhood,i.delivery?'التوصيل متاح':'التوصيل بالاتفاق',i.negotiable?'قابل للتفاوض':'السعر ثابت'].filter(Boolean);
 const saved=state.favorites.has(i.id),bagged=state.bag.has(i.id),keep=modal.dataset.product===String(i.id)&&modal.open;
 const listingLocation=[...new Set([i.governorate?.name,i.location].filter(Boolean))].join(' · ')||'الأردن';
 const canManage=(own||state.user?.role==='admin')&&!['deleted','hidden'].includes(i.status);
 const canChat=!own&&i.status==='active'&&i.review==='approved';
 const gallery=photos.length?'<div class="product-photo"><img id="detailImg" src="'+img(photos[0])+'" alt="'+esc(i.title)+'"></div>'+
  (photos.length>1?'<div class="thumbs">'+photos.map((x,index)=>'<button data-action="photo" data-id="'+x+'" aria-pressed="'+(index===0)+'" aria-label="عرض الصورة '+(index+1)+'"><img src="'+img(x)+'" alt=""></button>').join('')+'</div>':''):'<div class="product-photo photo-placeholder">لا توجد صور</div>';
 const mainActions=canManage?action('edit','تعديل الإعلان',i.id,'btn primary')+action('delete','حذف الإعلان',i.id,'btn danger'):
  (canChat?action('start-chat','مراسلة البائعة',i.id,'btn primary'):'')+(!own?action('favorite',saved?'إزالة من المفضلة':'إضافة للمفضلة',i.id):'');
 const extra=action('share','مشاركة',i.id)+action('bag-toggle',bagged?'إزالة من الحقيبة':'حفظ في الحقيبة',i.id)+
  (!own?action('price-alert','تنبيه السعر',i.id)+action('report','الإبلاغ',i.id):'');
 setModal('<div class="product-toolbar"><button type="button" class="product-back" data-action="close" aria-label="إغلاق">‹ رجوع</button><strong>تفاصيل الإعلان</strong></div>'+gallery+
  '<div class="product-content"><div class="product-meta">'+esc(i.category)+' · '+esc(i.condition)+'</div><h2>'+esc(i.title)+'</h2>'+
  '<div class="product-price">'+money(i.price)+' <small>د.أ</small></div><p class="product-place">'+esc(listingLocation)+' · '+esc(states[itemStatus(i)])+'</p>'+
  '<div class="product-seller">'+uiIcon('person')+'<button class="card-seller" data-action="seller" data-id="'+i.user_id+'">'+esc(i.seller_name)+(i.seller_verified?' ✓':'')+'</button></div>'+
  '<div class="product-description"><h3>الوصف</h3><p class="detail-text">'+esc(i.description||'لا يوجد وصف للإعلان.')+'</p>'+
  '<div class="product-facts">'+facts.map(x=>'<span>'+esc(x)+'</span>').join('')+'</div><small class="muted">'+Number(i.views||0)+' مشاهدة · '+esc(date(i.created_at))+'</small></div>'+
  '<div class="product-extra">'+extra+'</div><p class="form-note">افحصي القطعة قبل الدفع، واتّفقي على اللقاء في مكان عام.</p>'+
  (i.similar?.length?'<section class="similar-list"><h3>إعلانات مشابهة</h3><div class="item-grid">'+i.similar.map(x=>card(x,'similar')).join('')+'</div></section>':'')+
  '</div>'+(mainActions?'<div class="product-actions">'+mainActions+'</div>':''),'product',keep);
 modal.dataset.product=String(i.id);
}
function accountShortcut(page,title,icon){
 return '<button type="button" data-action="go" data-page="'+page+'">'+uiIcon(icon)+'<span>'+title+'</span></button>';
}
function accountSessionActions(){
 const admin=canManageMarket(state.user)?'<button type="button" class="btn primary" data-action="go" data-page="admin">لوحة الإدارة</button>':'';
 return '<section class="account-session-actions" aria-label="إدارة الحساب">'+admin+'<button type="button" class="btn outline" data-action="switch-account">تبديل الحساب</button><button type="button" class="btn danger" data-action="logout">تسجيل الخروج</button></section>';
}
function renderAccount(){
 const u=state.user;
 const repertoire=[['account-settings','إعدادات الحساب','gear'],['notifications','التنبيهات','bell'],['bag','حقيبتي','bag'],['following','المتابعات','person'],['alerts','البحوث المحفوظة','search'],['support','المساعدة والإبلاغ','help']];
 main.innerHTML='<section class="account-overview">'+avatar(u)+'<div><h1>'+esc(u.name)+'</h1><p>'+esc(u.location||'الأردن')+'</p></div>'+
  '<button type="button" class="btn outline" data-action="seller" data-id="'+u.id+'">خزانتي العامة</button></section>'+
  accountSessionActions()+'<div class="account-shortcuts">'+accountShortcut('mine','إعلاناتي','coat')+accountShortcut('favorites','المفضلة','heart')+accountShortcut('chat','المحادثات','chat')+'</div>'+
  '<section class="account-directory" aria-label="خيارات الحساب">'+repertoire.map(([page,title,icon])=>accountShortcut(page,title,icon)).join('')+
  '<a href="/policies.html">'+uiIcon('file')+'<span>سياسات السوق</span></a></section>';
}
function renderAccountSettings(){
 const u=state.user;main.innerHTML='<button data-action="go" data-page="account" class="screen-back">‹ حسابي</button>'+head('إعدادات الحساب')+accountSessionActions()+'<div class="account-grid"><form class="panel" id="profileForm"><h2>البيانات الشخصية</h2><div class="profile-intro">'+avatar(u)+'<p class="muted">عضوة منذ '+esc(new Date(u.created_at).toLocaleDateString('ar-JO',{month:'long',year:'numeric'}))+'</p></div><div class="form-grid"><div class="field"><label for="profileAvatar">صورة الحساب العامة</label><input id="profileAvatar" type="file" accept="image/*"></div>'+(u.avatar?'<label class="checkrow"><input type="checkbox" name="removeAvatar"> إزالة الصورة الحالية</label>':'')+''+field('الاسم الظاهر','name',u.name,'text','required minlength="2" maxlength="60"')+field('المدينة','location',u.location,'text','maxlength="80"')+textarea('نبذة عن خزانتك','bio',u.bio,'maxlength="300"')+field('رقم الهاتف','phone',u.phone,'tel','disabled')+field('البريد الإلكتروني','email',u.email,'email','disabled')+'</div><p class="form-error"></p><button class="btn primary">حفظ البيانات</button></form><form class="panel" id="passwordForm"><h2>تغيير كلمة المرور</h2><div class="form-grid">'+field('كلمة المرور الحالية','currentPassword','','password','required autocomplete="current-password"')+field('كلمة المرور الجديدة','newPassword','','password','required minlength="10" maxlength="128" autocomplete="new-password"')+'</div><p class="form-error"></p><button class="btn primary">حفظ كلمة المرور</button></form></div><div class="panel recovery-panel"><h3>رمز استعادة الحساب</h3><p class="muted">أنشئي رمزاً احتياطياً واحفظيه في مكان آمن؛ يمكن استخدامه مرة واحدة إذا نسيتِ كلمة المرور.</p><button class="btn outline" data-action="create-recovery">إنشاء رمز استعادة</button></div><div class="form-actions account-settings-actions"><button class="btn outline" data-action="seller" data-id="'+u.id+'">عرض خزانتي العامة</button><button class="btn outline" data-action="push-enable">تفعيل إشعارات الهاتف</button><button class="btn outline" data-action="push-disable">إيقاف الإشعارات</button><button class="btn outline" data-action="blocked-list">المحظورون</button>'+(u.role!=='admin'?'<button class="btn outline" data-action="privacy-request">طلب حذف الحساب</button>':'')+'</div>';if(!u.password_login){$('passwordForm')?.remove();document.querySelector('.recovery-panel')?.remove()}
}
function renderSupport(itemId=null,pairId=null,reportedUser=null){
 const html='<form id="reportForm" data-id="'+(itemId||0)+'" data-pair="'+(pairId||0)+'" data-reported="'+(reportedUser||0)+'" class="'+(itemId?'':'panel')+'"><div class="form-grid">'+field('الموضوع','subject',itemId?'بلاغ عن إعلان':'','text','required minlength="2" maxlength="120"')+textarea('التفاصيل','body','','required minlength="3" maxlength="2000"')+'</div><p class="form-error"></p><button class="btn primary">إرسال للإدارة</button></form>';
 if(itemId||pairId||reportedUser)setModal('<div class="modal-head"><h2>إرسال بلاغ للإدارة</h2><p class="muted">اشرحي المشكلة للإدارة.</p></div>'+html);
 else main.innerHTML=head('المساعدة والإبلاغ','أرسلي أي مشكلة أو استفسار إلى إدارة الخزنة.')+html;
}
async function renderSeller(view,id){
 const data=await api('/sellers/'+id);if(view!==state.view)return;const s=data.seller,own=state.user?.id===s.id;
 main.innerHTML='<section class="panel seller-profile">'+avatar(s,'seller-avatar')+'<div class="seller-info"><h1>'+esc(s.name)+'</h1><p class="muted">'+esc(s.location||'الأردن')+' · عضوة منذ '+esc(new Date(s.created_at).toLocaleDateString('ar-JO',{year:'numeric',month:'long'}))+'</p><p class="verified">'+(s.verified?'✓ موثّقة من الإدارة':s.phone_verified?'✓ هاتف موثّق':'')+'</p><p class="detail-text">'+esc(s.bio)+'</p><div class="seller-stats"><div><strong>'+data.items.length+'</strong>قطعة</div><div><strong>'+s.followers+'</strong>متابعة</div><div><strong>'+(s.rating?'★ '+s.rating:'—')+'</strong>'+s.rating_count+' تقييم</div></div><div class="form-actions">'+(!own?action('follow',data.following?'إلغاء المتابعة':'متابعة',s.id,'btn primary','data-follow="'+Number(data.following)+'"')+action('review-seller','تقييم البائعة',s.id)+action('report-seller','إبلاغ',s.id):action('go-account','تعديل الملف',s.id))+action('share-seller','مشاركة الخزانة',s.id)+'</div></div></section><div class="section-head"><h2>القطع المعروضة</h2></div><div class="item-grid">'+(data.items.length?data.items.map(i=>card(i,'home')).join(''):empty('لا توجد قطع متاحة'))+'</div><div class="section-head"><h2>التقييمات</h2></div><div class="seller-review-list">'+(data.reviews.length?data.reviews.map(r=>'<div class="seller-review"><div><strong>'+esc(r.reviewer)+'</strong><p>'+esc(r.body||'')+'</p></div><span class="stars">'+('★'.repeat(r.rating))+' · '+r.rating+'/5</span></div>').join(''):empty('لا يوجد تقييم بعد'))+'</div>';
}
async function renderFollowing(view){
 const rows=await api('/following');if(view!==state.view)return;main.innerHTML=head('المتابعات','الخزائن التي تتابعينها.')+'<div class="panel">'+(rows.length?rows.map(s=>'<div class="seller-review"><div><strong>'+esc(s.name)+'</strong><p class="muted">'+esc(s.location)+'</p></div>'+action('seller','عرض الخزانة',s.id)+action('follow','إلغاء المتابعة',s.id,'btn outline','data-follow="1"')+'</div>').join(''):empty('لا توجد متابعات بعد','تابعي البائعات المفضلات من صفحاتهن.'))+'</div>';
}
async function renderNotices(view){
 const d=await api('/notifications');if(view!==state.view)return;updateNotices(d.unread);
 main.innerHTML=head('التنبيهات','أخبار القطع والرسائل والمتابعات.')+'<div class="form-actions"><button class="btn outline" data-action="notice-read">تحديد الكل كمقروء</button><button class="btn primary" data-action="push-enable">تفعيل تنبيهات الهاتف</button></div><div class="notice-list">'+(d.items.length?d.items.map(n=>'<div class="notice '+(!n.read_at?'unread':'')+'"><div><strong>'+esc(n.title)+'</strong><p>'+esc(n.body)+'</p><small>'+esc(date(n.created_at))+'</small></div>'+(n.thread_id?action('notice-chat','فتح المحادثة',n.thread_id):n.item_id?action('detail','فتح الإعلان',n.item_id):'')+'</div>').join(''):empty('لا توجد تنبيهات بعد'))+'</div>';
}
async function renderAlerts(view){
 const [searches,prices]=await Promise.all([api('/searches'),api('/price-alerts')]);if(view!==state.view)return;state.searches=searches;
 main.innerHTML=head('التنبيهات والبحوث','احفظي بحثاً من السوق وتلقي تنبيهاً عند ظهور قطع مطابقة.')+'<section class="panel"><h2>بحوثي المحفوظة</h2>'+(searches.length?searches.map(s=>'<div class="search-card"><div><strong>'+esc(s.label)+'</strong><p class="muted">'+[s.q,s.category,s.location,s.size,s.condition].filter(Boolean).map(esc).join(' · ')+'</p></div>'+action('run-search','عرض',s.id)+action('delete-search','حذف',s.id,'btn danger')+'</div>').join(''):empty('لا توجد بحوث محفوظة'))+'</section><section class="panel recovery-panel"><h2>تنبيهات انخفاض السعر</h2>'+(prices.length?prices.map(p=>'<div class="search-card"><span>'+esc(p.title)+'</span>'+action('detail','عرض',p.item_id)+action('remove-price','إيقاف',p.item_id,'btn danger')+'</div>').join(''):empty('لا توجد تنبيهات أسعار'))+'</section>';
}
async function showBlocks(){const data=await api('/blocks');setModal('<div class="modal-head"><h2>المستخدمون المحظورون</h2></div>'+(data.length?data.map(x=>'<div class="search-card"><span>'+esc(x.name)+'</span>'+action('unblock','إلغاء الحظر',x.id)+'</div>').join(''):empty('لا يوجد مستخدمون محظورون')))}
async function shareLink(params,title){
 const link=new URL('/',location.origin);Object.entries(params).forEach(([k,v])=>link.searchParams.set(k,v));
 if(navigator.share){try{await navigator.share({title,url:link.href});return}catch(e){if(e?.name==='AbortError')return}}
 try{await navigator.clipboard.writeText(link.href);toast('تم نسخ الرابط')}catch{setModal('<div class="modal-head"><h2>رابط المشاركة</h2></div><input readonly dir="ltr" value="'+esc(link.href)+'" aria-label="رابط المشاركة">')}
}
function policyModal(){setModal('<div class="modal-head"><h2>الخصوصية والسلامة</h2></div><div class="detail-text"><p>نستخدم بيانات الحساب والإعلانات والرسائل لتشغيل خدمة التواصل والبيع. رقم الهاتف والبريد الخاص لا يظهران للعامة؛ تبقى الرسائل بين طرفي المحادثة، ولا تستخدم تشفيراً من طرف إلى طرف.</p><p>تجنبي إرسال مبالغ مسبقاً أو معلومات مالية وشخصية. افحصي القطعة قبل الدفع، واختاري مكاناً عاماً للتسليم. يمكنك حظر المستخدمين والإبلاغ عن الإساءة. لا تُنشر صور الآخرين دون إذن.</p><p>يمكنك طلب مساعدة أو حذف بيانات الحساب عبر صفحة الدعم. لا توجد عمليات دفع أو شحن تلقائية حالياً.</p></div>')}
let socket=null,socketRetry=0,socketUser=null,liveReady=false;
function stopLive(){if(socket){socket.onclose=null;socket.close();socket=null}clearTimeout(socketRetry);socketUser=null;liveReady=false}
function connectLive(){
 const user=state.user?.id;if(!config.live||!user){stopLive();return}if(socketUser===user&&socket&&(socket.readyState===0||socket.readyState===1))return;stopLive();socketUser=user;
 try{const url=new URL('/api/live',location.href);url.protocol=location.protocol==='https:'?'wss:':'ws:';socket=new WebSocket(url);socket.onopen=()=>{liveReady=true;poll()};socket.onmessage=e=>{if(e.data==='refresh')poll()};socket.onerror=()=>{};socket.onclose=()=>{liveReady=false;socket=null;socketRetry=setTimeout(connectLive,5000)}}catch{socketRetry=setTimeout(connectLive,10000)}
}
let swRegistration;
async function serviceWorker(){if(!('serviceWorker' in navigator))throw new Error('متصفحك لا يدعم إشعارات الموقع');if(!swRegistration)swRegistration=await navigator.serviceWorker.register('/sw.js',{scope:'/'});return navigator.serviceWorker.ready}
function b64bytes(str){const b=atob(str.replace(/-/g,'+').replace(/_/g,'/')+'='.repeat((4-str.length%4)%4));return Uint8Array.from(b,c=>c.charCodeAt(0))}
async function enablePush(){
 if(!requireLogin(enablePush))return;if(!config.push)throw new Error('إشعارات الهاتف غير مفعّلة حالياً. ستظهر تنبيهاتك داخل الموقع.');
 if(!('Notification' in window)||!('PushManager' in window))throw new Error('متصفحك لا يدعم إشعارات الويب. على الآيفون، أضيفي الموقع إلى الشاشة الرئيسية ثم افتحيه.');
 const permission=await Notification.requestPermission();if(permission!=='granted')throw new Error('لم يتم منح إذن الإشعارات');
 const reg=await serviceWorker(),sub=await reg.pushManager.getSubscription()||await reg.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:b64bytes(config.push)});
 await api('/push','POST',sub.toJSON());toast('تم تفعيل إشعارات الهاتف');
}
async function disablePush(silent=false){
 try{if(!('serviceWorker' in navigator))return;const reg=await navigator.serviceWorker.getRegistration('/');const sub=await reg?.pushManager?.getSubscription();if(sub){if(state.user)await api('/push','DELETE',{endpoint:sub.endpoint}).catch(()=>{});await sub.unsubscribe()}if(!silent)toast('تم إيقاف التنبيهات')}catch{if(!silent)toast('تعذر إيقاف التنبيهات',true)}
}
async function renderChat(view,thread){
 const list=await api('/conversations');if(state.view!==view)return;
 state.threads=list;state.threadId=thread&&list.some(x=>x.id===thread)?thread:null;
 main.innerHTML=head('المحادثات')+'<div id="chatShell" class="chat-shell '+(state.threadId?'chat-open':'')+'"><div class="threads"><div class="thread-head">الرسائل</div><div id="threadList"></div></div><div class="chat-main" id="chatMain"></div></div>';
 drawThreads();
 if(state.threadId)await openThread(state.threadId);else $('chatMain').innerHTML='<div class="chat-empty"><div><h3>اختاري محادثة</h3><p>يمكنك بدء محادثة من أي إعلان متاح.</p></div></div>';
}
function drawThreads(){

 const el=$('threadList');if(!el)return;
 const old=el.scrollTop;el.innerHTML=state.threads.length?state.threads.map(t=>'<button class="thread '+(t.id===state.threadId?'active':'')+'" data-action="thread" data-id="'+t.id+'"><span class="avatar">'+esc(t.other_name.slice(0,1))+'</span><div class="thread-info"><strong>'+esc(t.other_name)+'</strong><small>'+esc(t.item_title)+'</small><small>'+esc(t.last_message||'ابدئي المحادثة')+'</small></div>'+(t.unread?'<i class="count">'+t.unread+'</i>':'')+'</button>').join(''):empty('لا توجد محادثات','ابدئي من إعلان يهمك.');el.scrollTop=old;
 updateUnread(state.threads.reduce((n,t)=>n+t.unread,0));
}
let threadOpening=0;
async function openThread(n){
 const opening=++threadOpening;
 const t=state.threads.find(x=>x.id===n);if(!t)return;const c=await api('/conversations/'+n+'/context');if(state.page!=='chat'||opening!==threadOpening)return;state.threadId=n;state.threadSignature=null;state.older=[];state.olderHasMore=false;state.threadItems=c.items;state.chatContext=c.items.some(i=>i.id===state.chatContext)?state.chatContext:(c.items[0]?.id||null);
 $('chatShell').classList.add('chat-open');drawThreads();
 const opts='<option value="">محادثة عامة</option>'+c.items.map(i=>'<option value="'+i.id+'" '+(i.id===state.chatContext?'selected':'')+'>'+esc(i.title)+' · '+money(i.price)+' د.أ'+(i.status!=='active'?' ('+esc(states[i.status]||i.status)+')':'')+'</option>').join('');
 const noSend=c.blocked||c.other_status!=='active';
 $('chatMain').innerHTML='<div class="chat-top"><button class="btn outline mobile-back" data-action="chat-back">رجوع</button><span class="avatar">'+esc(t.other_name[0])+'</span><div><h3>'+esc(t.other_name)+'</h3><small id="presenceText">'+(c.online?'متصلة الآن':'غير متصلة')+'</small></div><details class="chat-menu"><summary aria-label="خيارات المحادثة">⋯</summary><div class="chat-controls">'+action('report-chat','إبلاغ',n,'btn outline','data-other="'+c.other_id+'"')+action('hide-chat','إخفاء المحادثة',n)+action(c.blocked_by_me?'unblock-chat':'block-chat',c.blocked_by_me?'إلغاء الحظر':'حظر',c.other_id,'btn outline')+'</div></details></div><div class="chat-context"><small>الحديث عن:</small><select id="chatItem" aria-label="الإعلان المرتبط">'+opts+'</select></div><div id="chatListing"></div><div class="message-scroll" id="messageScroll"><div class="loading">جارٍ تحميل الرسائل…</div></div><div id="typingLine" class="typing" hidden>تكتب الآن…</div>'+(noSend?'<div class="panel">لا يمكنك إرسال رسائل في هذه المحادثة حالياً.</div>':'<form id="composer" class="composer"><div id="composePreview" class="compose-preview"></div><label class="attach" for="chatImage" title="إرفاق صورة">＋</label><input type="file" accept="image/*" id="chatImage" class="chat-upload"><textarea name="body" aria-label="اكتبي رسالة" maxlength="2000" rows="1" placeholder="اكتبي رسالة..."></textarea><button class="btn primary">إرسال</button></form>');
 renderChatListing();
 await refreshMessages(true);
}
let messageBusy=false;
function renderChatListing(){
 const el=$('chatListing'),item=state.threadItems?.find(i=>i.id===state.chatContext);
 if(!el)return;
 el.innerHTML=item?'<div class="chat-listing">'+(item.image_id?'<img src="'+img(item.image_id)+'" alt="" decoding="async">':'')+
 '<div><strong>'+esc(item.title)+'</strong><small>'+money(item.price)+' د.أ</small></div>'+
 (['active','sold'].includes(item.status)?'<a class="btn outline" href="/?item='+Number(item.id)+'">رابط الإعلان</a>':'')+'</div>':'';
}
async function refreshMessages(force=false){
 const n=state.threadId,el=$('messageScroll');if(!n||!el)return;
 if(messageBusy&&!force)return;
 messageBusy=true;
 try{
  const data=await api('/conversations/'+n+'/messages');
  if(state.page!=='chat'||state.threadId!==n||$('messageScroll')!==el)return;
  const line=$('typingLine');if(line)line.hidden=!data.typing;const msgs=data.messages,sig=JSON.stringify(msgs.map(m=>[m.id,m.read_at]));
  if(force||sig!==state.threadSignature){
   const nearBottom=el.scrollHeight-el.clientHeight-el.scrollTop<100,oldTop=el.scrollTop;
   state.threadSignature=sig;
   const full=[...state.older.filter(o=>!msgs.some(m=>m.id===o.id)),...msgs];
   el.innerHTML=((state.older.length?state.olderHasMore:data.hasMore)?'<button class="btn outline" data-action="older">عرض الرسائل الأقدم</button>':'')+(full.length?full.map(m=>'<div class="bubble '+(m.sender_id===state.user.id?'mine':'')+'">'+(m.item_id&&m.item_title?action('detail',m.item_title,m.item_id,'message-item'):'')+(m.has_image?'<img class="message-attachment" loading="lazy" src="/api/message-images/'+m.id+'" alt="صورة مرفقة">':'')+(m.has_image&&m.body==='[صورة]'?'':esc(m.body))+'<small>'+esc(date(m.created_at))+(m.sender_id===state.user.id?(m.read_at?' · تمت القراءة ✓✓':' · أُرسلت ✓'):'')+'</small></div>').join(''):'<div class="chat-empty"><p>ابدئي المحادثة برسالة لطيفة عن القطعة.</p></div>');
   if(force||nearBottom)el.scrollTop=el.scrollHeight;else el.scrollTop=oldTop;
  }
  const last=msgs.at(-1);
  if(last&&document.visibilityState==='visible'&&msgs.some(m=>m.sender_id!==state.user.id&&!m.read_at)){
   await api('/conversations/'+n+'/read','POST',{last_id:last.id});
  }
 }finally{messageBusy=false}
}
async function loadOlder(){
 const n=state.threadId,el=$('messageScroll');if(!n||!el)return;
 const latest=await api('/conversations/'+n+'/messages');
 const before=state.older[0]?.id||latest.messages[0]?.id;
 if(!before)return;
 const data=await api('/conversations/'+n+'/messages?before='+before);
 if(n!==state.threadId)return;
 const height=el.scrollHeight,top=el.scrollTop;
 state.older=[...data.messages,...state.older];state.olderHasMore=data.hasMore;
 await refreshMessages(true);el.scrollTop=el.scrollHeight-height+top;
}
let pollBusy=false;
async function poll(){
 if(!state.user||pollBusy||document.visibilityState!=='visible')return;
 pollBusy=true;const userId=state.user.id;
 try{const [threads,notices]=await Promise.all([api('/conversations'),api('/notifications?count=1')]);if(state.user?.id!==userId)return;updateNotices(notices.unread);
  if(state.page==='chat'&&$('threadList')){state.threads=threads;drawThreads();const current=threads.find(t=>t.id===state.threadId);if(current){const label=$('presenceText');if(label)label.textContent=current.online?'متصلة الآن':'غير متصلة';if((current.blocked||current.other_status!=='active')&&$('composer'))await openThread(current.id);else await refreshMessages()}}
  else updateUnread(threads.reduce((n,t)=>n+t.unread,0));
 }catch(e){if(state.page==='chat'){const top=$('chatMain')?.querySelector('.chat-top small');if(top)top.textContent='تعذر تحديث المحادثة — سيعاد الاتصال تلقائياً'}}finally{pollBusy=false}
}
async function renderAdmin(view){
 const owner=state.user.role==='admin',tabs=owner?{users:'المستخدمون',items:'الإعلانات والمراجعة',reports:'البلاغات والدعم',analytics:'الإحصائيات والمخالفات',categories:'الأقسام',locations:'المحافظات والمدن',promotions:'التمييز',settings:'الإعدادات',audit:'السجل'}:{items:'الإعلانات والمراجعة',reports:'البلاغات والدعم'};
 if(!tabs[state.adminTab])state.adminTab='items';
 const tab=state.adminTab,[stats,data]=await Promise.all([api('/admin/stats'),api('/admin/'+tab+(tab==='users'?'?q='+encodeURIComponent(state.adminQuery):''))]);if(view!==state.view||tab!==state.adminTab)return;
 const statLabels={users:'الحسابات',items:'الإعلانات المنشورة',sold:'الإعلانات المباعة',pending:'قيد المراجعة',reports:'البلاغات المفتوحة',messages:'الرسائل',visitors:'زوار اليوم (تقديري)',views:'مشاهدات اليوم',promotions:'طلبات التمييز'};
 const tbl=(headers,body)=>'<div class="table-wrap"><table class="data-table"><thead><tr>'+headers.map(h=>'<th>'+esc(h)+'</th>').join('')+'</tr></thead><tbody>'+body+'</tbody></table></div>';
 let content='';
 if(tab==='users')content='<form id="adminSearch" class="panel form-actions"><label for="adminQuery">البحث عن مستخدم</label><input id="adminQuery" name="q" value="'+esc(state.adminQuery)+'" maxlength="120" placeholder="الاسم أو الهاتف أو البريد"><button class="btn primary">بحث</button></form>'+tbl(['المستخدم','الهاتف','الإعلانات / البلاغات','حالة الحساب','الإجراءات'],data.map(u=>'<tr><td><strong>'+esc(u.name)+'</strong><br><small>'+esc(u.role==='admin'?'مالك المشروع':u.moderator?'مشرفة':u.location||'عضوة')+'</small></td><td dir="ltr">'+esc(u.phone||'حساب اجتماعي')+'</td><td>'+u.items_count+' / '+u.reports_count+'</td><td>'+esc(u.status==='suspended'?'موقوف':u.needs_reset?'يحتاج تعيين كلمة مرور':'نشط')+'<br><small>'+esc(u.verified?'موثّق إدارياً':u.phone_verified?'هاتف موثّق':'غير موثّق')+'</small></td><td><div class="admin-row-actions">'+(u.role==='admin'?'<span class="badge">محمي</span>':action('admin-user',u.status==='active'?'إيقاف':'تفعيل',u.id,'btn outline','data-status="'+(u.status==='active'?'suspended':'active')+'"')+action('admin-verify',u.verified?'إلغاء التوثيق':'توثيق',u.id,'btn outline','data-value="'+Number(!u.verified)+'"')+action('admin-moderator',u.moderator?'إزالة الإشراف':'تعيين مشرفة',u.id,'btn secondary','data-value="'+Number(!u.moderator)+'"'))+'</div></td></tr>').join(''));
 else if(tab==='items')content=tbl(['الإعلان','البائعة','السعر','الحالة','الإجراءات'],data.map(i=>'<tr><td>'+(i.image_ids[0]?'<img class="admin-img" src="'+img(i.image_ids[0])+'" alt=""> ':'')+'<button class="card-seller" data-action="detail" data-id="'+i.id+'">'+esc(i.title)+'</button></td><td>'+esc(i.seller_name)+'</td><td>'+money(i.price)+' د.أ</td><td class="review-'+esc(i.review)+'">'+esc(states[itemStatus(i)])+'<br><small>'+esc(i.review_note||'')+'</small></td><td><div class="admin-row-actions">'+(i.status==='deleted'?'—':(i.review!=='approved'?action('admin-review','موافقة',i.id,'btn primary','data-value="approved"'):'' )+(i.review!=='rejected'?action('admin-review','إرجاع للتعديل',i.id,'btn outline','data-value="rejected"'):'')+(i.status==='sold'?'':action('admin-item',i.status==='hidden'?'إظهار':'إخفاء',i.id,'btn outline','data-status="'+(i.status==='hidden'?'active':'hidden')+'"'))+action('admin-item','حذف',i.id,'btn danger','data-status="deleted"'))+'</div></td></tr>').join(''));
 else if(tab==='reports')content='<div class="panel">'+(data.length?data.map(r=>'<div class="report-card"><div><span class="badge">'+(r.status==='new'?'جديد':'مغلق')+'</span> <small>'+esc(date(r.created_at))+'</small></div><h3>'+esc(r.subject)+'</h3><small>'+esc(r.user_name)+(r.item_title?' · الإعلان: '+esc(r.item_title):'')+(r.reported_name?' · ضد: '+esc(r.reported_name):'')+'</small><p>'+esc(r.body)+'</p>'+(r.status==='new'?action('close-report','إغلاق البلاغ',r.id):'')+'</div>').join(''):empty('لا توجد بلاغات'))+'</div>';
 else if(tab==='analytics')content='<section class="panel"><h2>زيارات آخر 30 يوماً</h2>'+(data.daily.length?data.daily.map(x=>'<div class="analytics-row"><span>'+esc(x.day)+'</span><strong>'+x.visitors+'</strong></div>').join(''):empty('لا توجد زيارات مسجلة'))+'</section><section class="panel recovery-panel"><h2>الأكثر مشاهدة</h2>'+(data.popular.length?data.popular.map(x=>'<div class="analytics-row"><button class="card-seller" data-action="detail" data-id="'+x.id+'">'+esc(x.title)+'</button><strong>'+x.views+'</strong></div>').join(''):empty('لا توجد مشاهدات'))+'</section><section class="panel recovery-panel"><h2>تنبيهات تكرار الإعلانات</h2><p class="muted">إشارات للمراجعة اليدوية وليست إثبات إساءة.</p>'+(data.flagged.length?data.flagged.map(x=>'<div class="analytics-row"><button class="card-seller" data-action="detail" data-id="'+x.id+'">'+esc(x.title)+'</button><strong>'+x.duplicates+' تكرار</strong></div>').join(''):empty('لا توجد تكرارات مكتشفة'))+'</section>';
 else if(tab==='categories')content='<section class="panel"><form id="categoryForm" class="form-actions"><input name="name" placeholder="اسم القسم الجديد" required minlength="2" maxlength="80"><select name="parent" aria-label="القسم الرئيسي">'+options(data.filter(c=>!c.parent_name).map(c=>c.name),'','قسم رئيسي')+'</select><button class="btn primary">حفظ القسم</button><p class="form-error"></p></form>'+data.map(c=>'<div class="analytics-row"><span>'+esc(c.name)+(c.parent_name?' · '+esc(c.parent_name):'')+'</span><button class="btn outline" data-action="category-admin" data-name="'+esc(c.name)+'" data-value="'+Number(!c.active)+'">'+(c.active?'تعطيل للقوائم الجديدة':'تفعيل')+'</button></div>').join('')+'</section>';
 else if(tab==='locations'){
  const toggle=(label,code,name,active)=>'<div class="analytics-row"><span>'+esc(label)+'</span><button class="btn outline" data-action="location-admin" data-code="'+esc(code)+'" data-city="'+esc(name||'')+'" data-value="'+Number(!active)+'">'+(active?'تعطيل':'تفعيل')+'</button></div>';
  content='<section class="panel"><form id="cityForm" class="form-actions"><select name="code" aria-label="المحافظة" required>'+data.governorates.map(g=>'<option value="'+esc(g.code)+'">'+esc(g.name)+'</option>').join('')+'</select><input name="city" aria-label="اسم المدينة" placeholder="اسم المدينة" required minlength="2" maxlength="80"><button class="btn primary">إضافة مدينة</button><p class="form-error"></p></form>'+
   data.governorates.map(g=>toggle(g.name,g.code,'',g.active)+data.cities.filter(c=>c.code===g.code).map(c=>toggle(c.name,g.code,c.name,c.active)).join('')).join('')+'</section>';
 }
 else if(tab==='promotions')content=tbl(['الإعلان','المستخدم','المدة','الحالة','القرار'],data.map(r=>'<tr><td>'+esc(r.title)+'</td><td>'+esc(r.name)+'</td><td>'+r.days+' أيام</td><td>'+esc(({pending:'قيد المراجعة',approved:'مقبول',rejected:'مرفوض'})[r.status])+'</td><td>'+(r.status==='pending'?action('admin-promo','موافقة',r.id,'btn primary','data-value="approved"')+action('admin-promo','رفض',r.id,'btn outline','data-value="rejected"'):'—')+'</td></tr>').join(''));
 else if(tab==='settings')content='<div class="tab-panel"><section class="panel"><h2>حالة الخدمات والتخزين</h2><p>وسائط مخزنة: '+Math.ceil(data.media_bytes/1024/1024)+' من '+(data.media_limit/1024/1024)+' ميغابايت</p><dl class="service-list">'+Object.entries({Google:data.services.oauth.google,Facebook:data.services.oauth.facebook,Turnstile:data.services.turnstile,'الإشعارات':data.services.push,'التحديث اللحظي':data.services.live}).map(([name,on])=>'<dt>'+esc(name)+'</dt><dd>'+(on?'مهيّأ':'غير مهيّأ')+'</dd>').join('')+'</dl></section><form class="panel" id="settingsForm"><h2>إعدادات النشر</h2><label class="checkrow"><input type="checkbox" name="review_required" '+(data.review_required?'checked':'')+'> مراجعة الإعلان الجديد قبل ظهوره</label><p class="form-error"></p><button class="btn primary">حفظ</button></form><form class="panel" id="announcementForm"><h2>إرسال إشعار عام داخل الموقع</h2><div class="form-grid">'+field('العنوان','title','','text','required minlength="2" maxlength="100"')+textarea('الرسالة','body','','maxlength="500"')+'</div><p class="form-error"></p><button class="btn primary">إرسال للجميع</button></form></div>';
 else content=tbl(['الوقت','المدير','العملية','المعرف'],data.map(a=>'<tr><td>'+esc(date(a.created_at))+'</td><td>'+esc(a.actor_name)+'</td><td>'+esc(a.action)+'</td><td>'+a.target_id+'</td></tr>').join(''));
 main.innerHTML=head('لوحة الإدارة','إدارة الحسابات والإعلانات والبلاغات دون الاطلاع على الرسائل الخاصة.')+'<div class="stat-grid">'+Object.entries(statLabels).map(([k,v])=>'<div class="stat"><small>'+v+'</small><strong>'+Number(stats[k]||0)+'</strong></div>').join('')+'</div><div class="tabs">'+Object.entries(tabs).map(([k,v])=>'<button class="chip '+(tab===k?'active':'')+'" data-action="admin-tab" data-value="'+k+'">'+v+'</button>').join('')+'</div>'+content;
}
async function savedToggle(kind,n){
 if(!requireLogin(()=>savedToggle(kind,n)))return;
 const set=kind==='favorites'?state.favorites:state.bag,saved=set.has(n);
 await api('/'+kind+'/'+n,saved?'DELETE':'PUT');
 if(saved)set.delete(n);else set.add(n);
 toast(saved?'تمت الإزالة':'تم الحفظ بنجاح');
 const detail=modal.open;if(detail)await openDetail(n);else await go(state.page,state.sellerId);
}
async function startChat(n){
 if(!requireLogin(()=>startChat(n)))return;
 const {id,item_id}=await api('/conversations','POST',{item_id:n});state.chatContext=item_id;await go('chat',id)
}
let endingSession=false;
document.addEventListener('click',async e=>{
 const b=e.target.closest('[data-action]');if(!b)return;
 const n=Number(b.dataset.id||0),act=b.dataset.action;
 const chatMenu=b.closest('details.chat-menu');if(chatMenu)chatMenu.open=false;
 // Use one handler per clicked button and avoid double submission.
 if(b.disabled)return;
 b.disabled=true;
 try{
  switch(act){
   case 'go':
    await initialNavigation;
    if(b.dataset.page==='home')restoreSearch(new URLSearchParams());
    await go(b.dataset.page);break;
   case 'account':state.user?await go('account'):showAuth();break;
   case 'oauth':if(config.oauth[b.dataset.value])location.assign('/api/oauth/'+b.dataset.value+'/start');break;
   case 'toggle-auth-password':{
    const input=$('f-password');
    const show=input.type==='password';
    input.type=show?'text':'password';
    b.textContent=show?'إخفاء':'إظهار';
    break;
   }
   case 'send-otp':{const phone=$('authForm')?.elements.phone?.value;if(!phone)throw new Error('أدخلي رقم الهاتف');await api('/otp/send','POST',{phone});toast('تم إرسال الرمز');break}
   case 'seller':await go('seller',n);break;
   case 'go-account':await go('account');break;
   case 'follow':if(requireLogin(()=>go('seller',n))){await api('/sellers/'+n+'/follow',b.dataset.follow==='1'?'DELETE':'PUT');toast(b.dataset.follow==='1'?'ألغيت المتابعة':'تمت المتابعة');await go(state.page==='following'?'following':'seller',n)}break;
   case 'review-seller':if(requireLogin(()=>go('seller',n)))setModal('<div class="modal-head"><h2>تقييم البائعة</h2><p class="muted">التقييم متاح بعد تبادل الرسائل.</p></div><form id="reviewForm" data-id="'+n+'">'+select('النجوم','rating',['5','4','3','2','1'],'5')+textarea('تعليقك','body','','maxlength="500"')+'<p class="form-error"></p><button class="btn primary">حفظ التقييم</button></form>');break;
   case 'report-seller':if(requireLogin(()=>renderSupport(null,null,n)))renderSupport(null,null,n);break;
   case 'share':await shareLink({item:n},state.items.get(n)?.title||'WESAM FASHION');break;
   case 'share-seller':await shareLink({seller:n},'WESAM FASHION — خزانة بائعة');break;
   case 'save-search':if(requireLogin(()=>go('home'))){const f=$('filterForm'),values=f?dataOf(f):filterParams();await api('/searches','POST',{...values,category:state.category,label:values.q||state.category||'بحثي'});toast('تم حفظ البحث')}break;
   case 'clear-filters':for(const k of filterKeys)state[k]='';state.pageNo=1;await go('search');break;
   case 'run-search':{const x=state.searches?.find(v=>v.id===n);if(x){for(const k of filterKeys)state[k]='';Object.assign(state,{q:x.q,category:x.category,location:x.location,governorate:x.governorate||'',size:x.size,condition:x.condition,brand:x.brand||'',color:x.color||'',neighborhood:x.neighborhood||'',min_price:x.min_price?String(x.min_price/1000):'',max_price:x.max_price===100000000?'':String(x.max_price/1000),delivery:x.delivery?'1':'',verified:x.verified?'1':'',pageNo:1});await go('search')}break}
   case 'delete-search':await api('/searches/'+n,'DELETE');await go('alerts');break;
   case 'price-alert':if(requireLogin(()=>openDetail(n))){await api('/items/'+n+'/price-alert','PUT');toast('سيصلك تنبيه عند انخفاض السعر')}break;
   case 'remove-price':await api('/items/'+n+'/price-alert','DELETE');await go('alerts');break;
   case 'notice-read':await api('/notifications/read','POST',{});await go('notifications');break;
   case 'notice-chat':state.chatContext=null;await go('chat',n);break;
   case 'push-enable':await enablePush();break;
   case 'push-disable':await disablePush();break;
   case 'blocked-list':await showBlocks();break;
   case 'unblock':await api('/blocks/'+n,'DELETE');await showBlocks();break;
   case 'block-chat':if(confirm('حظر هذا المستخدم؟ لن تصل رسائل جديدة بينكما.')){await api('/blocks/'+n,'PUT');await go('chat',state.threadId)}break;
   case 'unblock-chat':await api('/blocks/'+n,'DELETE');await go('chat',state.threadId);break;
   case 'report-chat':renderSupport(null,n,Number(b.dataset.other));break;
   case 'chat-detail':if(state.chatContext)await openDetail(state.chatContext);break;
   case 'hide-chat':if(confirm('إخفاء المحادثة من قائمتك حتى تصلك رسالة جديدة؟')){await api('/conversations/'+n+'/hide','PUT');await go('chat')}break;
   case 'move-image':{
    const item=state.items.get(Number(b.dataset.item)),order=[...item.image_ids],index=order.indexOf(n);
    if(index>0){[order[index-1],order[index]]=[order[index],order[index-1]];await api('/items/'+item.id+'/image-order','PUT',{ids:order});item.image_ids=order;$('currentPhotos').innerHTML=order.map((x,k)=>photoTile(x,item.id,k)).join('')}
    break;
   }
   case 'privacy-request':
    setModal('<div class="modal-head"><h2>طلب حذف الحساب</h2><p>ستراجع الإدارة الطلب وتأثيره على بياناتك.</p></div><form id="privacyForm">'+
     (state.user.password_login?field('كلمة المرور الحالية','password','','password','required autocomplete="current-password"'):'')+
     '<label class="checkrow"><input name="confirmation" type="checkbox" required> أؤكد طلب حذف حسابي</label><div class="form-error" aria-live="polite"></div><button class="btn danger">إرسال للمراجعة</button></form>');break;
   case 'delete-image':{const item=Number(b.dataset.item);if(confirm('حذف هذه الصورة فقط؟')){await api('/items/'+item+'/images/'+n,'DELETE');b.closest('.pic-tile')?.remove();const current=state.items.get(item);if(current){current.image_ids=current.image_ids.filter(x=>x!==n);$('currentPhotos').innerHTML=current.image_ids.map((x,k)=>photoTile(x,current.id,k)).join('')}toast('تم حذف الصورة')}break}
   case 'promote':if(confirm('إرسال طلب تمييز الإعلان لمدة 7 أيام للإدارة؟ لا توجد عملية دفع الآن.')){await api('/items/'+n+'/promote','POST',{days:7});toast('تم إرسال الطلب')}break;
   case 'admin-review':{let note='';if(b.dataset.value==='rejected'){note=prompt('سبب الإرجاع للتعديل (اختياري)','');if(note===null)break}await api('/admin/items/'+n+'/review','PATCH',{review:b.dataset.value,note});toast('تمت مراجعة الإعلان');await go('admin');break}
   case 'admin-verify':if(confirm('تغيير شارة التوثيق؟ تحقّق من هوية صاحبة الحساب أولاً.')){await api('/admin/users/'+n,'PATCH',{verified:b.dataset.value==='1'});await go('admin')}break;
   case 'admin-moderator':if(confirm('تغيير صلاحيات الإشراف لهذا الحساب؟')){await api('/admin/users/'+n,'PATCH',{moderator:b.dataset.value==='1'});await go('admin')}break;
   case 'admin-promo':await api('/admin/promotions/'+n,'PATCH',{status:b.dataset.value});await go('admin');break;
   case 'category-admin':await api('/admin/categories','POST',{name:b.dataset.name,active:b.dataset.value==='1'});Object.assign(config,await api('/config'));categories=config.categories;await go('admin');break;
   case 'location-admin':await api('/admin/locations','PUT',{code:b.dataset.code,city:b.dataset.city,active:b.dataset.value==='1'});Object.assign(config,await api('/config'));await go('admin');break;
   case 'policy':policyModal();break;
   case 'close':dismissDetail();break;
   case 'auth-switch':showAuth(b.dataset.register==='true');break;
   case 'recover':setModal('<div class="modal-head"><h2>استعادة كلمة المرور</h2><p class="muted">استخدمي رمز الاستعادة الذي حفظته من حسابك. إذا لم يكن لديكِ رمز، تحتاجين مراجعة الإدارة للتحقق من هويتك.</p></div><form id="recoverForm"><div class="form-grid">'+field('رقم الهاتف','phone','','tel','required')+field('رمز الاستعادة','code','','text','required minlength="32" maxlength="32" autocomplete="off"')+field('كلمة المرور الجديدة','newPassword','','password','required minlength="10" maxlength="128" autocomplete="new-password"')+'</div><p class="form-error"></p><button class="btn primary">تعيين كلمة المرور</button></form><div class="modal-switch"><button data-action="auth-switch" data-register="false">عودة لتسجيل الدخول</button></div>');break;
   case 'create-recovery':setModal('<div class="modal-head"><h2>إنشاء رمز احتياطي</h2><p class="muted">الرمز الجديد يلغي أي رمز سابق. أدخلي كلمة المرور لتأكيد هويتك.</p></div><form id="recoveryCodeForm">'+field('كلمة المرور','password','','password','required autocomplete="current-password"')+'<p class="form-error"></p><button class="btn primary">إنشاء الرمز</button></form>');break;
   case 'category':state.category=b.dataset.value;state.pageNo=1;await go('search');break;
   case 'page-next':state.pageNo+=Number(b.dataset.value);await go(state.page);break;
   case 'detail':await openDetail(n);break;
   case 'photo':
    $('detailImg').src=img(n);
    for(const thumb of modal.querySelectorAll('.thumbs button'))thumb.setAttribute('aria-pressed',String(Number(thumb.dataset.id)===n));
    break;
   case 'favorite':await savedToggle('favorites',n);break;
   case 'bag-toggle':await savedToggle('bag',n);break;
   case 'start-chat':await startChat(n);break;
   case 'report':if(requireLogin(()=>renderSupport(n)))renderSupport(n);break;
   case 'edit':
    if(!requireLogin(()=>document.querySelector('[data-action="edit"][data-id="'+n+'"]')?.click()))break;
    {const item=await api('/items/'+n);if(item.user_id!==state.user.id&&state.user.role!=='admin')throw new Error('لا تملكين هذا الإعلان');recordRoute('new',null,false);state.page='new';document.body.dataset.page='new';state.view++;updateNav();closeModal();renderListingForm(item);window.scrollTo({top:0});}break;
   case 'set-status':await api('/items/'+n+'/status','PATCH',{status:b.dataset.status});toast('تم تحديث حالة القطعة');await go('mine');break;
   case 'delete':if(confirm('هل تريدين حذف الإعلان؟ ستبقى المحادثات السابقة محفوظة.')){await api('/items/'+n,'DELETE');toast('تم حذف الإعلان');await go('mine')}break;
   case 'logout':
   case 'switch-account':
    if(endingSession)break;
    endingSession=true;
    try{
     await disablePush(true);
     await api('/logout','POST');
     stopLive();
     location.replace(act==='switch-account'?'/?page=account&signedout=1':'/?signedout=1');
    }catch(err){endingSession=false;throw err}
    break;
   case 'thread':state.chatContext=null;await go('chat',n);break;
   case 'chat-back':threadOpening++;await go('chat',null,{replace:true});break;
   case 'older':await loadOlder();break;
   case 'admin-tab':state.adminTab=b.dataset.value;await go('admin');break;
   case 'admin-user':if(confirm('هل تريد تغيير حالة هذا الحساب؟')){await api('/admin/users/'+n,'PATCH',{status:b.dataset.status});toast('تم تحديث الحساب');await go('admin')}break;
   case 'admin-item':if(confirm('هل تريد تغيير حالة الإعلان؟')){await api('/admin/items/'+n,'PATCH',{status:b.dataset.status});toast('تم تحديث الإعلان');await go('admin')}break;
   case 'close-report':await api('/admin/reports/'+n,'PATCH',{});toast('تم إغلاق البلاغ');await go('admin');break;
  }
 }catch(e){toast(errMsg(e),true)}finally{b.disabled=false}
});
modal.addEventListener('click',e=>{if(e.target===modal)dismissDetail()});
modal.addEventListener('close',()=>{modalContent.replaceChildren();if(state.user===null)state.pending=null});
document.querySelector('.brand').addEventListener('click',e=>{e.preventDefault();for(const k of filterKeys)state[k]='';state.pageNo=1;go('home')});
function dataOf(form){return Object.fromEntries(new FormData(form))}
// Decode supported device formats, remove metadata by re-encoding, and target <= 1 MiB.
async function fileData(file,maxBytes=1024*1024,maxEdge=1600){
 let image,release=()=>{};
 try{
  if(typeof createImageBitmap==='function')try{image=await createImageBitmap(file,{imageOrientation:'from-image'});release=()=>image.close()}catch{}
  if(!image){const url=URL.createObjectURL(file);release=()=>URL.revokeObjectURL(url);image=await new Promise((resolve,reject)=>{const im=new Image();im.onload=()=>resolve(im);im.onerror=()=>reject(new Error('صيغة الصورة لا يدعمها متصفحك. جرّبي تحويلها إلى صورة عادية.'));im.src=url})}
  const w=image.width||image.naturalWidth,h=image.height||image.naturalHeight;if(!w||!h)throw new Error('الصورة غير صالحة');
  let scale=Math.min(1,maxEdge/Math.max(w,h)),canvas=document.createElement('canvas'),blob;
  for(let i=0;i<10;i++){canvas.width=Math.max(1,Math.round(w*scale));canvas.height=Math.max(1,Math.round(h*scale));const c=canvas.getContext('2d');c.fillStyle='#fff';c.fillRect(0,0,canvas.width,canvas.height);c.drawImage(image,0,0,canvas.width,canvas.height);
   for(const quality of [.9,.78,.65,.5,.38]){blob=await new Promise(r=>canvas.toBlob(r,'image/jpeg',quality));if(blob&&blob.size<=maxBytes)break}
   if(blob&&blob.size<=maxBytes)break;scale*=.75;
  }
  if(!blob||blob.size>maxBytes)throw new Error('تعذر ضغط الصورة؛ جرّبي صورة أخرى.');
  return await new Promise((res,rej)=>{const r=new FileReader();r.onload=()=>res(r.result);r.onerror=()=>rej(new Error('تعذرت قراءة الصورة'));r.readAsDataURL(blob)});
 }finally{release()}
}
function checkFiles(files,existing=0){if(files.length+existing>4)throw new Error('يمكن إضافة 4 صور كحد أقصى')}
let imageCache=new WeakMap(),lastTyping=0;
function compressed(file){if(!imageCache.has(file))imageCache.set(file,fileData(file));return imageCache.get(file)}
document.addEventListener('change',async e=>{
 if(e.target.id==='governorate'){$('listingCities').innerHTML=cityOptions(e.target.value);return}
 if(e.target.id==='chatItem'){state.chatContext=Number(e.target.value)||null;renderChatListing();return}
 if(e.target.id==='chatImage'){const el=e.target,f=el.files[0],preview=$('composePreview');if(preview){preview.textContent=f?'صورة مرفقة · '+f.name:'';preview.classList.toggle('visible',!!f)}return}
 if(e.target.id!=='images')return;const el=e.target,files=[...el.files],preview=$('previews');if(!files.length){preview.replaceChildren();return}
 try{checkFiles(files,state.items.get(Number($('listingForm')?.dataset.id))?.image_ids.length??0);const urls=[];for(const file of files)urls.push(await compressed(file));if($('images')!==el||files.some((file,i)=>el.files[i]!==file))return;preview.innerHTML=urls.map(url=>'<img src="'+esc(url)+'" alt="معاينة الصورة">').join('')}catch(x){if($('images')!==el||files.some((file,i)=>el.files[i]!==file))return;el.value='';preview.replaceChildren();toast(errMsg(x),true)}
});
document.addEventListener('input',e=>{if(e.target.matches('#composer textarea')&&state.threadId&&Date.now()-lastTyping>4500){lastTyping=Date.now();api('/conversations/'+state.threadId+'/typing','POST',{}).catch(()=>{})}});
document.addEventListener('submit',async e=>{
 const f=e.target;if(!(f instanceof HTMLFormElement))return;e.preventDefault();
 const btn=f.querySelector('button:not([type="button"])');if(btn?.disabled)return;if(btn)btn.disabled=true;
 const error=f.querySelector('.form-error');if(error)error.textContent='';
 try{
  const d=dataOf(f);
  switch(f.id){
   case 'quickSearch':restoreSearch(new URLSearchParams());state.q=d.q.trim();await go('search');break;
   case 'filterForm':for(const k of filterKeys){if(k!=='category')state[k]=d[k]||''}state.pageNo=1;await go('search');break;
   case 'authForm':{
    const data=await api(f.dataset.register==='true'?'/register':'/login','POST',{...d,turnstile:f.dataset.turnstile||''});
    state.user=data.user;const pending=state.pending;state.pending=null;closeModal();updateNav();
    await syncSaved();connectLive();api('/presence','POST',{}).catch(()=>{});toast('أهلاً '+state.user.name);if(pending)await pending();else await go('home');await poll();break;
   }
   case 'listingForm':{
    const id=Number(f.dataset.id),files=[...$('images').files];checkFiles(files,state.items.get(id)?.image_ids.length??0);
    if(files.length){d.images=[];for(const file of files)d.images.push(await compressed(file))}else if(!id)throw new Error('أضيفي صورة واحدة على الأقل');
    const result=await api('/items'+(id?'/'+id:''),id?'PUT':'POST',d);toast(result.review==='pending'?'تم حفظ الإعلان، بانتظار موافقة الإدارة':id?'تم حفظ التعديلات':'تم نشر الإعلان');await go('mine');break;
   }
   case 'recoverForm':await api('/forgot-password','POST',d);toast('تم تحديث كلمة المرور، سجلي الدخول');showAuth();break;
   case 'recoveryCodeForm':{const r=await api('/recovery-code','POST',d);setModal('<div class="modal-head"><h2>رمز الاستعادة</h2><p class="muted">احفظي هذا الرمز الآن في مكان آمن. لا تشاركيه مع أحد؛ لن يظهر مرة أخرى.</p></div><div class="field"><input readonly dir="ltr" value="'+esc(r.code)+'" aria-label="رمز الاستعادة"></div><div class="form-actions"><button class="btn outline" data-action="close">تم الحفظ</button></div>');break;}
   case 'profileForm':{const image=$('profileAvatar').files[0];if(image)d.avatar=await fileData(image,128*1024,480);else if(d.removeAvatar)d.avatar=null;state.user=(await api('/me','PUT',d)).user;updateNav();renderAccountSettings();toast('تم حفظ البيانات');break;}
   case 'privacyForm':await api('/me/deletion-request','POST',{password:d.password,confirm:d.confirmation==='on'});closeModal();toast('أُرسل طلب الحذف للمراجعة');break;
   case 'passwordForm':await api('/me/password','PUT',d);f.reset();toast('تم تغيير كلمة المرور وإنهاء الجلسات الأخرى');break;
   case 'reportForm':{
    const id=Number(f.dataset.id);await api('/reports','POST',{...d,item_id:id||null,pair_id:Number(f.dataset.pair)||null,reported_user:Number(f.dataset.reported)||null});toast('تم إرسال البلاغ للإدارة');f.reset();closeModal();break;
   }
   case 'reviewForm':await api('/sellers/'+Number(f.dataset.id)+'/review','POST',{rating:Number(d.rating),body:d.body});closeModal();toast('تم حفظ تقييمك');await go('seller',Number(f.dataset.id));break;
   case 'categoryForm':await api('/admin/categories','POST',{name:d.name,parent:d.parent,active:true});Object.assign(config,await api('/config'));categories=config.categories;await go('admin');break;
   case 'cityForm':await api('/admin/locations','PUT',{code:d.code,city:d.city,active:true});Object.assign(config,await api('/config'));await go('admin');break;
   case 'adminSearch':state.adminQuery=d.q;await go('admin');break;
   case 'settingsForm':await api('/admin/settings','PUT',{review_required:!!d.review_required});Object.assign(config,await api('/config'));toast('تم حفظ الإعدادات');await go('admin');break;
   case 'announcementForm':if(confirm('إرسال الإشعار العام لجميع الحسابات النشطة؟')){await api('/admin/announce','POST',d);toast('تم إرسال الإشعار');f.reset()}break;
   case 'composer':{
    const thread=state.threadId;const box=f.elements.body;
    const file=$('chatImage')?.files[0],image=file?await compressed(file):null;if(!d.body.trim()&&!image)throw new Error('اكتبي رسالة أو اختاري صورة');await api('/conversations/'+thread+'/messages','POST',{body:d.body,item_id:state.chatContext,image});if(state.threadId===thread&&$('composer')===f){box.value='';if($('chatImage'))$('chatImage').value='';$('composePreview')?.classList.remove('visible');await refreshMessages(true);box.focus()}await poll();break;
   }
  }
 }catch(x){if(f.id==='authForm'&&config.turnstile&&window.turnstile){try{window.turnstile.reset();f.dataset.turnstile=''}catch{}}if(error)error.textContent=errMsg(x);else toast(errMsg(x),true)}finally{if(btn)btn.disabled=false}
});
document.addEventListener('keydown',e=>{if(e.key==='Enter'&&!e.shiftKey&&e.target.matches('#composer textarea')){e.preventDefault();e.target.form.requestSubmit()}});
const initialNavigation=(async()=>{
 const [settings,account]=await Promise.allSettled([api('/config'),api('/me')]);
 if(settings.status==='fulfilled'){
  Object.assign(config,settings.value);
  if(config.categories?.length)categories=config.categories;
 }else toast(errMsg(settings.reason),true);
 if(account.status==='fulfilled')state.user=account.value.user;
 else toast(errMsg(account.reason),true);
 updateNav();
 try{await syncSaved()}catch(e){toast(errMsg(e),true)}
 const params=new URLSearchParams(location.search);
 const page=params.get('page');
 if(page==='search')restoreSearch(params);
 await go(['home','search'].includes(page)?page:'home',null,{readHistory:true});
 recordRoute(state.page,null,true);
 if(params.get('seller')&&/^\d+$/.test(params.get('seller')))await go('seller',Number(params.get('seller')));
 else if(params.get('item')&&/^\d+$/.test(params.get('item')))try{await openDetail(Number(params.get('item')))}catch(e){toast(errMsg(e),true)}
 else if(params.get('chat')&&/^\d+$/.test(params.get('chat')))await go('chat',Number(params.get('chat')));
 else if(params.has('notifications'))await go('notifications');
 else if(params.has('support'))await go('support');
 else if(page&&Object.hasOwn(pageNames,page))await go(page);
 if(params.has('signedin')){toast('تم تسجيل الدخول');recordRoute(state.page,state.threadId??state.sellerId??null,true)}
 if(params.has('signedout')&&!state.user)toast('تم تسجيل الخروج');
})();
(async()=>{
 await initialNavigation;
 connectLive();await poll();
 try{if(sessionStorage.getItem('wesam-visit')!==new Date().toISOString().slice(0,10)){sessionStorage.setItem('wesam-visit',new Date().toISOString().slice(0,10));api('/visit','POST',{}).catch(()=>{})}}catch{}
 if(state.user)api('/presence','POST',{}).catch(()=>{});
 setInterval(()=>{if(!liveReady&&state.page==='chat')poll()},10000);setInterval(()=>{if(state.user&&document.visibilityState==='visible'){api('/presence','POST',{}).catch(()=>{});if(state.page!=='chat'||liveReady)poll();connectLive()}},60000);
 document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible'){poll();connectLive()}});
 if('serviceWorker' in navigator)navigator.serviceWorker.register('/sw.js',{scope:'/'}).catch(()=>{});
})();
