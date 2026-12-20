'use strict';
const $=id=>document.getElementById(id),main=$('main'),modal=$('modal'),modalContent=$('modalContent');
const categories=['فساتين','بلوزات وقمصان','بناطيل وتنانير','جاكيتات ومعاطف','أحذية','حقائب وإكسسوارات','ملابس أطفال','أخرى'];
const conditions=['جديدة','شبه جديدة','جيدة','مستعملة'];
const states={active:'متاح',sold:'مباعة',hidden:'مخفي من الإدارة',deleted:'محذوف'};
const pageNames={favorites:'المفضلة',bag:'حقيبتي',mine:'إعلاناتي',new:'إضافة إعلان',chat:'المحادثات',account:'حسابي',support:'المساعدة والإبلاغ',admin:'لوحة الإدارة'};
const state={user:null,page:'home',q:'',category:'',sort:'',location:'',pageNo:1,favorites:new Set(),bag:new Set(),items:new Map(),threadId:null,threadSignature:null,older:[],threads:[],adminTab:'users',pending:null,view:0};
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
 $('accountButton').textContent=state.user?state.user.name.slice(0,15):'دخول';
 $('adminNav').hidden=state.user?.role!=='admin';
 for(const b of $('nav').querySelectorAll('button'))b.classList.toggle('selected',b.dataset.page===state.page);
 if(!state.user)updateUnread(0);
}
function updateUnread(n){for(const el of [$('unreadTop'),$('unreadSide')]){el.hidden=!n;el.textContent=n>99?'99+':n}}
function setModal(html){modalContent.innerHTML='<div class="modal-inner"><button class="modal-close" data-action="close" aria-label="إغلاق">×</button>'+html+'</div>';if(!modal.open)modal.showModal()}
function closeModal(){if(modal.open)modal.close();modalContent.replaceChildren()}
function field(label,name,value='',type='text',extra=''){return '<div class="field"><label for="f-'+name+'">'+esc(label)+'</label><input id="f-'+name+'" name="'+name+'" type="'+type+'" value="'+esc(value)+'" '+extra+'></div>'}
function select(label,name,options,value){return '<div class="field"><label for="f-'+name+'">'+esc(label)+'</label><select id="f-'+name+'" name="'+name+'" required>'+options.map(o=>'<option '+(o===value?'selected':'')+'>'+esc(o)+'</option>').join('')+'</select></div>'}
function textarea(label,name,value='',extra=''){return '<div class="field full"><label for="f-'+name+'">'+esc(label)+'</label><textarea id="f-'+name+'" name="'+name+'" '+extra+'>'+esc(value)+'</textarea></div>'}
function head(title,desc=''){return '<div class="page-head"><h1>'+esc(title)+'</h1>'+(desc?'<p class="muted">'+esc(desc)+'</p>':'')+'</div>'}
function empty(title,desc='',cta=false){return '<div class="empty"><h3>'+esc(title)+'</h3><p>'+esc(desc)+'</p>'+(cta?'<button class="btn primary" data-action="go" data-page="home">تصفحي السوق</button>':'')+'</div>'}
function action(name,text,id,cls='btn outline',extra=''){return '<button class="'+cls+'" data-action="'+name+'" data-id="'+Number(id)+'" '+extra+'>'+esc(text)+'</button>'}
function requireLogin(cb){if(state.user){return true}state.pending=cb;showAuth();return false}
function showAuth(register=false){
 const title=register?'أنشئي حسابك':'أهلاً بعودتك';
 setModal('<div class="modal-head"><h2>'+title+'</h2><p class="muted">'+(register?'انضمي إلى خزنة بنات الأردن.':'سجلي الدخول لإضافة الإعلانات والتواصل مع البائعات.')+'</p></div><form id="authForm" data-register="'+register+'"><div class="form-grid">'+(register?field('الاسم الظاهر','name','','text','required minlength="2" maxlength="60" autocomplete="name"')+field('رقم الهاتف','phone','','tel','required autocomplete="tel" placeholder="07XXXXXXXX"')+field('البريد الإلكتروني (اختياري)','email','','email','autocomplete="email"')+field('المدينة (اختياري)','location','','text','maxlength="80"'):field('رقم الهاتف أو البريد الإلكتروني','identifier','','text','required autocomplete="username"'))+field('كلمة المرور','password','','password','required maxlength="128" '+(register?'minlength="10" autocomplete="new-password"':'autocomplete="current-password"'))+'</div><div class="form-error" aria-live="polite"></div><div class="form-actions"><button class="btn primary">'+(register?'إنشاء حساب':'تسجيل الدخول')+'</button></div></form><div class="modal-switch"><small>'+(register?'لديك حساب؟':'ليس لديك حساب؟')+'</small><button data-action="auth-switch" data-register="'+!register+'">'+(register?'سجلي الدخول':'إنشاء حساب')+'</button></div>'+(!register?'<div class="modal-switch"><button data-action="recover">نسيت كلمة المرور؟</button></div>':''));
}
async function syncSaved(){
 if(!state.user){state.favorites.clear();state.bag.clear();return}
 const userId=state.user.id;
 const [fav,bag]=await Promise.all([api('/favorites'),api('/bag')]);
 if(state.user?.id===userId){state.favorites=new Set(fav.map(x=>x.id));state.bag=new Set(bag.map(x=>x.id))}
}
async function go(page,thread=null){
 if(page!=='home'&&!state.user){requireLogin(()=>go(page,thread));return}
 if(page==='admin'&&state.user.role!=='admin'){toast('هذه الصفحة للإدارة فقط',true);return}
 state.page=page;state.view++;state.threadId=thread;state.threadSignature=null;state.older=[];state.olderHasMore=false;state.threads=[];
 updateNav();closeModal();window.scrollTo({top:0});
 const view=state.view;main.innerHTML='<div class="loading">جارٍ التحميل…</div>';
 try{
  if(page==='home')await renderHome(view);
  else if(['favorites','bag','mine'].includes(page))await renderCollection(page,view);
  else if(page==='new')renderListingForm();
  else if(page==='chat')await renderChat(view,thread);
  else if(page==='account')renderAccount();
  else if(page==='support')renderSupport();
  else if(page==='admin')await renderAdmin(view);
 }catch(e){if(state.view===view)main.innerHTML=empty('تعذر تحميل الصفحة',errMsg(e))+'<div class="form-actions"><button class="btn primary" data-action="go" data-page="'+page+'">إعادة المحاولة</button></div>'}
}
function card(i,context){
 state.items.set(i.id,i);
 const own=state.user?.id===i.user_id,saved=state.favorites.has(i.id),bagged=state.bag.has(i.id);
 const photo=i.image_ids?.[0]?'<img loading="lazy" src="'+img(i.image_ids[0])+'" alt="'+esc(i.title)+'">':'<div class="photo-placeholder">لا توجد صورة</div>';
 const status=context==='mine'?states[i.status]:i.condition;
 let buttons='';
 if(context==='mine')buttons=(i.status==='hidden'?'':action('edit','تعديل',i.id)+action('set-status',i.status==='active'?'تم البيع':'إعادة النشر',i.id,'btn secondary','data-status="'+(i.status==='active'?'sold':'active')+'"')+action('delete','حذف',i.id,'btn danger'));
 else buttons=(own?action('edit','تعديل إعلاني',i.id):action('start-chat','راسلي البائعة',i.id,'btn primary'))+action('bag-toggle',bagged?'في الحقيبة ✓':'حفظ بالحقيبة',i.id,bagged?'btn secondary':'btn outline');
 return '<article class="item-card"><div class="photo-wrap"><button class="item-photo" data-action="detail" data-id="'+i.id+'">'+photo+'</button><span class="status-tag">'+esc(status)+'</span>'+(context==='mine'?'':'<button aria-label="المفضلة" aria-pressed="'+saved+'" class="favorite-icon '+(saved?'saved':'')+'" data-action="favorite" data-id="'+i.id+'">'+(saved?'♥':'♡')+'</button>')+'</div><div class="card-body"><div class="card-meta"><span>'+esc(i.category)+'</span><span>'+esc(i.size||'')+'</span></div><button class="card-title" data-action="detail" data-id="'+i.id+'">'+esc(i.title)+'</button><div class="card-price">'+money(i.price)+' <small>د.أ</small></div><p class="card-location">⌖ '+esc(i.location||'الأردن')+' · '+esc(own?'إعلانك':i.seller_name)+'</p><div class="card-actions">'+buttons+'</div></div></article>';
}
async function renderHome(view){
 const params=new URLSearchParams({q:state.q,category:state.category,location:state.location,sort:state.sort,page:state.pageNo});
 const data=await api('/items?'+params);if(state.view!==view)return;
 const pages=Math.max(1,Math.ceil(data.total/24));
 if(state.pageNo>pages){state.pageNo=pages;return go('home')}
 main.innerHTML='<section class="hero"><div class="hero-content"><p class="eyebrow">ملابس من خزانة لخزانة</p><h1>جدّدي خزانتك،<br>بطريقة أذكى.</h1><p>تصفحي قطع الملابس المستعملة المعروضة من عضوات المجتمع، أو اعرضي القطع التي لم تعودي بحاجة إليها.</p><button class="btn" data-action="go" data-page="new">＋ اعرضي أول قطعة</button></div><div class="hero-symbol" aria-hidden="true">خزنة.</div></section><div class="section-head"><h2>تسوقي حسب القسم</h2></div><div class="categories">'+['',...categories].map(c=>'<button class="chip '+(state.category===c?'active':'')+'" data-action="category" data-value="'+esc(c)+'">'+esc(c||'كل القطع')+'</button>').join('')+'</div><div class="section-head"><h2>أحدث القطع</h2><small>'+data.total+' إعلان متاح</small></div><form class="filters" id="filterForm"><input name="q" aria-label="بحث" value="'+esc(state.q)+'" placeholder="اسم القطعة أو المقاس"><input name="location" aria-label="المدينة" value="'+esc(state.location)+'" placeholder="المدينة"><select name="sort" aria-label="الترتيب"><option value="">الأحدث أولاً</option><option value="cheap" '+(state.sort==='cheap'?'selected':'')+'>الأقل سعراً</option><option value="expensive" '+(state.sort==='expensive'?'selected':'')+'>الأعلى سعراً</option></select><button class="btn outline">فلترة</button></form><div class="item-grid">'+(data.items.length?data.items.map(x=>card(x,'home')).join(''):empty('لا توجد قطع مطابقة','جربي البحث بقسم آخر أو تغيير المدينة.'))+'</div>'+(pages>1?'<div class="pager"><button class="btn outline" data-action="page-next" data-value="-1" '+(state.pageNo===1?'disabled':'')+'>السابق</button><small>'+state.pageNo+' / '+pages+'</small><button class="btn outline" data-action="page-next" data-value="1" '+(state.pageNo===pages?'disabled':'')+'>التالي</button></div>':'');
}
async function renderCollection(page,view){
 const items=await api(page==='mine'?'/my-items':'/'+page);if(state.view!==view)return;
 if(page==='favorites')state.favorites=new Set(items.map(x=>x.id));
 if(page==='bag')state.bag=new Set(items.map(x=>x.id));
 main.innerHTML=head(pageNames[page],page==='mine'?'أديري القطع والسعر وحالة البيع.':page==='bag'?'القطع المحفوظة للرجوع إليها. الحقيبة لا تعني إجراء عملية شراء.':'كل القطع التي أعجبتك في مكان واحد.')+(page==='mine'?'<div class="form-actions"><button class="btn primary" data-action="go" data-page="new">＋ أضيفي إعلاناً</button></div>':'')+'<div class="section-head"><small>'+items.length+' قطعة</small></div><div class="item-grid">'+(items.length?items.map(x=>card(x,page)).join(''):empty('لا توجد قطع بعد',page==='mine'?'ابدئي بإضافة إعلان لقطعة من خزانتك.':'احفظي القطع من السوق لتظهر هنا.',page!=='mine'))+'</div>';
}
function renderListingForm(item=null){
 const edit=!!item;state.items.set(item?.id,item);
 main.innerHTML=head(edit?'تعديل الإعلان':'أضيفي قطعة من خزانتك','اكتبي التفاصيل التي تحتاجها المشتريّة واتركي صوراً واضحة للقطعة.')+'<form id="listingForm" class="panel" data-id="'+(item?.id||0)+'"><div class="form-grid">'+field('عنوان القطعة','title',item?.title,'text','required minlength="2" maxlength="90" placeholder="مثال: فستان سهرة أخضر"')+select('القسم','category',categories,item?.category||'أخرى')+field('السعر (د.أ)','price',item?.price,'number','required min="0" max="100000" step="0.001"')+field('المدينة','location',item?.location||state.user.location,'text','required maxlength="80" placeholder="مثال: عمّان"')+field('المقاس','size',item?.size,'text','maxlength="40" placeholder="S، M، 38…"')+select('الحالة','condition',conditions,item?.condition||'جيدة')+textarea('الوصف','description',item?.description,'maxlength="1500" placeholder="اللون، الحالة، وأي تفاصيل مهمة"')+'<div class="field full"><label>صور القطعة</label><div class="upload-zone"><label for="images">اختاري من 1 إلى 4 صور (JPEG، PNG، WebP)</label><small>حتى 4 ميغابايت لكل صورة '+(edit?'· اتركيها فارغة للاحتفاظ بالصور الحالية':'')+'</small><input id="images" type="file" multiple accept="image/jpeg,image/png,image/webp" '+(!edit?'required':'')+'><div class="previews" id="previews">'+(item?.image_ids||[]).map(x=>'<img src="'+img(x)+'" alt="الصورة الحالية">').join('')+'</div></div></div></div><div class="form-error" aria-live="polite"></div><div class="form-actions"><button class="btn primary">'+(edit?'حفظ التعديلات':'نشر الإعلان')+'</button><button type="button" class="btn outline" data-action="go" data-page="'+(edit?'mine':'home')+'">إلغاء</button></div></form>';
}
async function openDetail(n){
 const i=await api('/items/'+n);state.items.set(i.id,i);
 const photos=i.image_ids||[],own=state.user?.id===i.user_id;
 setModal('<div class="modal-head"><h2>'+esc(i.title)+'</h2><p class="muted">'+esc(i.category)+' · '+esc(i.condition)+' · '+esc(states[i.status])+'</p></div>'+(photos.length?'<img class="detail-image" id="detailImg" src="'+img(photos[0])+'" alt="'+esc(i.title)+'"><div class="thumbs">'+photos.map(x=>'<button data-action="photo" data-id="'+x+'"><img src="'+img(x)+'" alt="عرض الصورة"></button>').join('')+'</div>':'')+'<div class="card-price">'+money(i.price)+' <small>د.أ</small></div><p class="muted">'+esc(i.location||'الأردن')+' · '+esc(i.seller_name)+(i.size?' · المقاس: '+esc(i.size):'')+'</p><p class="detail-text">'+esc(i.description||'لم يضف صاحب الإعلان وصفاً.')+'</p><div class="card-actions">'+(own?action('edit','تعديل إعلاني',i.id):i.status==='active'?action('start-chat','مراسلة البائعة',i.id,'btn primary'):'')+action('favorite',state.favorites.has(i.id)?'إزالة من المفضلة':'إضافة للمفضلة',i.id)+action('report','الإبلاغ',i.id)+'</div>');
}
function renderAccount(){
 const u=state.user;main.innerHTML=head('حسابي','إدارة بياناتك وخصوصيتك.')+'<div class="account-grid"><form class="panel" id="profileForm"><h2>البيانات الشخصية</h2><div class="form-grid">'+field('الاسم الظاهر','name',u.name,'text','required minlength="2" maxlength="60"')+field('المدينة','location',u.location,'text','maxlength="80"')+field('رقم الهاتف','phone',u.phone,'tel','disabled')+field('البريد الإلكتروني','email',u.email,'email','disabled')+'</div><p class="form-error"></p><button class="btn primary">حفظ البيانات</button></form><form class="panel" id="passwordForm"><h2>تغيير كلمة المرور</h2><div class="form-grid">'+field('كلمة المرور الحالية','currentPassword','','password','required autocomplete="current-password"')+field('كلمة المرور الجديدة','newPassword','','password','required minlength="10" maxlength="128" autocomplete="new-password"')+'</div><p class="form-error"></p><button class="btn primary">حفظ كلمة المرور</button></form></div><div class="panel recovery-panel"><h3>رمز استعادة الحساب</h3><p class="muted">أنشئي رمزاً احتياطياً واحفظيه في مكان آمن؛ يمكن استخدامه مرة واحدة إذا نسيتِ كلمة المرور.</p><button class="btn outline" data-action="create-recovery">إنشاء رمز استعادة</button></div><div class="form-actions"><button class="btn danger" data-action="logout">تسجيل الخروج</button></div>';
}
function renderSupport(itemId=null){
 const html='<form id="reportForm" data-id="'+(itemId||0)+'" class="'+(itemId?'':'panel')+'"><div class="form-grid">'+field('الموضوع','subject',itemId?'بلاغ عن إعلان':'','text','required minlength="2" maxlength="120"')+textarea('التفاصيل','body','','required minlength="3" maxlength="2000"')+'</div><p class="form-error"></p><button class="btn primary">إرسال للإدارة</button></form>';
 if(itemId)setModal('<div class="modal-head"><h2>الإبلاغ عن إعلان</h2><p class="muted">اشرحي المشكلة للإدارة.</p></div>'+html);
 else main.innerHTML=head('المساعدة والإبلاغ','أرسلي أي مشكلة أو استفسار إلى إدارة الخزنة.')+html;
}
async function renderChat(view,thread){
 const list=await api('/conversations');if(state.view!==view)return;
 state.threads=list;state.threadId=thread&&list.some(x=>x.id===thread)?thread:null;
 main.innerHTML=head('المحادثات','تواصلي مع البائعة أو المشتريّة واتّفقي على التفاصيل داخل الموقع.')+'<div id="chatShell" class="chat-shell '+(state.threadId?'chat-open':'')+'"><div class="threads"><div class="thread-head">الرسائل</div><div id="threadList"></div></div><div class="chat-main" id="chatMain"></div></div>';
 drawThreads();
 if(state.threadId)await openThread(state.threadId);else $('chatMain').innerHTML='<div class="chat-empty"><div><h3>اختاري محادثة</h3><p>يمكنك بدء محادثة من أي إعلان متاح.</p></div></div>';
}
function drawThreads(){
 const el=$('threadList');if(!el)return;
 const old=el.scrollTop;el.innerHTML=state.threads.length?state.threads.map(t=>'<button class="thread '+(t.id===state.threadId?'active':'')+'" data-action="thread" data-id="'+t.id+'"><span class="avatar">'+esc(t.other_name.slice(0,1))+'</span><div class="thread-info"><strong>'+esc(t.other_name)+'</strong><small>'+esc(t.item_title)+'</small><small>'+esc(t.last_message||'ابدئي المحادثة')+'</small></div>'+(t.unread?'<i class="count">'+t.unread+'</i>':'')+'</button>').join(''):empty('لا توجد محادثات','ابدئي من إعلان يهمك.');el.scrollTop=old;
 updateUnread(state.threads.reduce((n,t)=>n+t.unread,0));
}
async function openThread(n){
 const t=state.threads.find(x=>x.id===n);if(!t)return;
 state.threadId=n;state.threadSignature=null;state.older=[];state.olderHasMore=false;$('chatShell').classList.add('chat-open');drawThreads();
 $('chatMain').innerHTML='<div class="chat-top"><button class="btn outline mobile-back" data-action="chat-back">رجوع</button><span class="avatar">'+esc(t.other_name[0])+'</span><div><h3>'+esc(t.other_name)+'</h3><small>'+esc(t.item_title)+' · '+esc(states[t.item_status])+'</small></div></div><div class="message-scroll" id="messageScroll"><div class="loading">جارٍ تحميل الرسائل…</div></div><form id="composer" class="composer"><textarea name="body" aria-label="اكتبي رسالة" maxlength="2000" rows="1" required placeholder="اكتبي رسالة..."></textarea><button class="btn primary">إرسال</button></form>';
 await refreshMessages(true);
}
let messageBusy=false;
async function refreshMessages(force=false){
 const n=state.threadId,el=$('messageScroll');if(!n||!el)return;
 if(messageBusy&&!force)return;
 messageBusy=true;
 try{
  const data=await api('/conversations/'+n+'/messages');
  if(state.page!=='chat'||state.threadId!==n||$('messageScroll')!==el)return;
  const msgs=data.messages,sig=JSON.stringify(msgs.map(m=>[m.id,m.read_at]));
  if(force||sig!==state.threadSignature){
   const nearBottom=el.scrollHeight-el.clientHeight-el.scrollTop<100,oldTop=el.scrollTop;
   state.threadSignature=sig;
   const full=[...state.older.filter(o=>!msgs.some(m=>m.id===o.id)),...msgs];
   el.innerHTML=((state.older.length?state.olderHasMore:data.hasMore)?'<button class="btn outline" data-action="older">عرض الرسائل الأقدم</button>':'')+(full.length?full.map(m=>'<div class="bubble '+(m.sender_id===state.user.id?'mine':'')+'">'+esc(m.body)+'<small>'+esc(date(m.created_at))+(m.sender_id===state.user.id?(m.read_at?' · تمت القراءة ✓✓':' · أُرسلت ✓'):'')+'</small></div>').join(''):'<div class="chat-empty"><p>ابدئي المحادثة برسالة لطيفة عن القطعة.</p></div>');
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
 try{const threads=await api('/conversations');if(state.user?.id!==userId)return;
  if(state.page==='chat'&&$('threadList')){state.threads=threads;drawThreads();await refreshMessages()}
  else updateUnread(threads.reduce((n,t)=>n+t.unread,0));
 }catch(e){if(state.page==='chat'){const top=$('chatMain')?.querySelector('.chat-top small');if(top)top.textContent='تعذر تحديث المحادثة — سيعاد الاتصال تلقائياً'}}finally{pollBusy=false}
}
async function renderAdmin(view){
 const tab=state.adminTab,[stats,data]=await Promise.all([api('/admin/stats'),api('/admin/'+tab)]);if(view!==state.view||tab!==state.adminTab)return;
 const statLabels={users:'الحسابات',items:'الإعلانات المتاحة',messages:'الرسائل المتبادلة',reports:'البلاغات المفتوحة'};
 const tabs={users:'المستخدمون',items:'الإعلانات',reports:'البلاغات والدعم',audit:'سجلّ الإدارة'};
 let content='';
 if(tab==='users')content='<div class="table-wrap"><table class="data-table"><thead><tr><th>المستخدم</th><th>الهاتف</th><th>البريد</th><th>الإعلانات</th><th>الحالة</th><th>الإجراء</th></tr></thead><tbody>'+data.map(u=>'<tr><td><strong>'+esc(u.name)+'</strong><br><small>'+esc(u.role==='admin'?'مالك المشروع':u.location||'عضوة')+'</small></td><td dir="ltr">'+esc(u.phone)+'</td><td>'+esc(u.email||'—')+'</td><td>'+u.items_count+'</td><td>'+esc(u.status==='suspended'?'موقوف':u.needs_reset?'يحتاج تعيين كلمة مرور':'نشط')+'</td><td>'+(u.role==='admin'?'<span class="badge">محمي</span>':action('admin-user',u.status==='active'?'إيقاف':'تفعيل',u.id,'btn outline','data-status="'+(u.status==='active'?'suspended':'active')+'"'))+'</td></tr>').join('')+'</tbody></table></div>';
 else if(tab==='items')content='<div class="table-wrap"><table class="data-table"><thead><tr><th>الإعلان</th><th>البائعة</th><th>السعر</th><th>الحالة</th><th>الإجراءات</th></tr></thead><tbody>'+data.map(i=>'<tr><td>'+esc(i.title)+'</td><td>'+esc(i.seller_name)+'</td><td>'+money(i.price)+' د.أ</td><td>'+esc(states[i.status])+'</td><td>'+(i.status==='deleted'?'—':(i.status==='sold'?'':action('admin-item',i.status==='hidden'?'إظهار':'إخفاء',i.id,'btn outline','data-status="'+(i.status==='hidden'?'active':'hidden')+'"')+' ')+action('admin-item','حذف',i.id,'btn danger','data-status="deleted"'))+'</td></tr>').join('')+'</tbody></table></div>';
 else if(tab==='reports')content='<div class="panel">'+(data.length?data.map(r=>'<div class="report-card"><div><span class="badge">'+(r.status==='new'?'جديد':'مغلق')+'</span> <small>'+esc(date(r.created_at))+'</small></div><h3>'+esc(r.subject)+'</h3><small>'+esc(r.user_name)+' · '+esc(r.user_phone)+(r.item_title?' · '+esc(r.item_title):'')+'</small><p>'+esc(r.body)+'</p>'+(r.status==='new'?action('close-report','إغلاق البلاغ',r.id):'')+'</div>').join(''):empty('لا توجد بلاغات'))+'</div>';
 else content='<div class="table-wrap"><table class="data-table"><thead><tr><th>الوقت</th><th>المدير</th><th>العملية</th><th>المعرف</th></tr></thead><tbody>'+data.map(a=>'<tr><td>'+esc(date(a.created_at))+'</td><td>'+esc(a.actor_name)+'</td><td>'+esc(({user_suspended:'إيقاف حساب',user_active:'تفعيل حساب',item_hidden:'إخفاء إعلان',item_active:'إظهار إعلان',item_deleted:'حذف إعلان',report_closed:'إغلاق بلاغ'})[a.action]||a.action)+'</td><td>'+a.target_id+'</td></tr>').join('')+'</tbody></table></div>';
 main.innerHTML=head('لوحة الإدارة','إدارة الحسابات والإعلانات والبلاغات. المحادثات الخاصة متاحة للمشاركين فقط.')+'<div class="stat-grid">'+Object.entries(statLabels).map(([k,v])=>'<div class="stat"><small>'+v+'</small><strong>'+stats[k]+'</strong></div>').join('')+'</div><div class="tabs">'+Object.entries(tabs).map(([k,v])=>'<button class="chip '+(tab===k?'active':'')+'" data-action="admin-tab" data-value="'+k+'">'+v+'</button>').join('')+'</div>'+content;
}
async function savedToggle(kind,n){
 if(!requireLogin(()=>savedToggle(kind,n)))return;
 const set=kind==='favorites'?state.favorites:state.bag,saved=set.has(n);
 await api('/'+kind+'/'+n,saved?'DELETE':'PUT');
 if(saved)set.delete(n);else set.add(n);
 toast(saved?'تمت الإزالة':'تم الحفظ بنجاح');
 const detail=modal.open;if(detail)await openDetail(n);else await go(state.page);
}
async function startChat(n){
 if(!requireLogin(()=>startChat(n)))return;
 const {id}=await api('/conversations','POST',{item_id:n});await go('chat',id)
}
document.addEventListener('click',async e=>{
 const b=e.target.closest('[data-action]');if(!b)return;
 const n=Number(b.dataset.id||0),act=b.dataset.action;
 // Use one handler per clicked button and avoid double submission.
 if(b.disabled)return;
 b.disabled=true;
 try{
  switch(act){
   case 'go':await go(b.dataset.page);break;
   case 'account':state.user?await go('account'):showAuth();break;
   case 'close':closeModal();break;
   case 'auth-switch':showAuth(b.dataset.register==='true');break;
   case 'recover':setModal('<div class="modal-head"><h2>استعادة كلمة المرور</h2><p class="muted">استخدمي رمز الاستعادة الذي حفظته من حسابك. إذا لم يكن لديكِ رمز، تحتاجين مراجعة الإدارة للتحقق من هويتك.</p></div><form id="recoverForm"><div class="form-grid">'+field('رقم الهاتف','phone','','tel','required')+field('رمز الاستعادة','code','','text','required minlength="32" maxlength="32" autocomplete="off"')+field('كلمة المرور الجديدة','newPassword','','password','required minlength="10" maxlength="128" autocomplete="new-password"')+'</div><p class="form-error"></p><button class="btn primary">تعيين كلمة المرور</button></form><div class="modal-switch"><button data-action="auth-switch" data-register="false">عودة لتسجيل الدخول</button></div>');break;
   case 'create-recovery':setModal('<div class="modal-head"><h2>إنشاء رمز احتياطي</h2><p class="muted">الرمز الجديد يلغي أي رمز سابق. أدخلي كلمة المرور لتأكيد هويتك.</p></div><form id="recoveryCodeForm">'+field('كلمة المرور','password','','password','required autocomplete="current-password"')+'<p class="form-error"></p><button class="btn primary">إنشاء الرمز</button></form>');break;
   case 'category':state.category=b.dataset.value;state.pageNo=1;await go('home');break;
   case 'page-next':state.pageNo+=Number(b.dataset.value);await go('home');break;
   case 'detail':await openDetail(n);break;
   case 'photo':$('detailImg').src=img(n);break;
   case 'favorite':await savedToggle('favorites',n);break;
   case 'bag-toggle':await savedToggle('bag',n);break;
   case 'start-chat':await startChat(n);break;
   case 'report':if(requireLogin(()=>renderSupport(n)))renderSupport(n);break;
   case 'edit':
    if(!requireLogin(()=>document.querySelector('[data-action="edit"][data-id="'+n+'"]')?.click()))break;
    {const item=await api('/items/'+n);if(item.user_id!==state.user.id)throw new Error('لا تملكين هذا الإعلان');state.page='new';state.view++;updateNav();closeModal();renderListingForm(item);window.scrollTo({top:0});}break;
   case 'set-status':await api('/items/'+n+'/status','PATCH',{status:b.dataset.status});toast('تم تحديث حالة القطعة');await go('mine');break;
   case 'delete':if(confirm('هل تريدين حذف الإعلان؟ ستبقى المحادثات السابقة محفوظة.')){await api('/items/'+n,'DELETE');toast('تم حذف الإعلان');await go('mine')}break;
   case 'logout':await api('/logout','POST');state.user=null;state.pending=null;state.items.clear();state.favorites.clear();state.bag.clear();await go('home');toast('تم تسجيل الخروج');break;
   case 'thread':await openThread(n);break;
   case 'chat-back':state.threadId=null;state.threadSignature=null;$('chatShell').classList.remove('chat-open');drawThreads();break;
   case 'older':await loadOlder();break;
   case 'admin-tab':state.adminTab=b.dataset.value;await go('admin');break;
   case 'admin-user':if(confirm('هل تريد تغيير حالة هذا الحساب؟')){await api('/admin/users/'+n,'PATCH',{status:b.dataset.status});toast('تم تحديث الحساب');await go('admin')}break;
   case 'admin-item':if(confirm('هل تريد تغيير حالة الإعلان؟')){await api('/admin/items/'+n,'PATCH',{status:b.dataset.status});toast('تم تحديث الإعلان');await go('admin')}break;
   case 'close-report':await api('/admin/reports/'+n,'PATCH',{});toast('تم إغلاق البلاغ');await go('admin');break;
  }
 }catch(e){toast(errMsg(e),true)}finally{b.disabled=false}
});
modal.addEventListener('click',e=>{if(e.target===modal)closeModal()});
modal.addEventListener('close',()=>{modalContent.replaceChildren();if(state.user===null)state.pending=null});
document.querySelector('.brand').addEventListener('click',e=>{e.preventDefault();state.q='';state.location='';state.category='';state.pageNo=1;go('home')});
function dataOf(form){return Object.fromEntries(new FormData(form))}
function fileData(file){return new Promise((resolve,reject)=>{const r=new FileReader();r.onerror=()=>reject(new Error('تعذرت قراءة الصورة'));r.onload=()=>resolve(r.result);r.readAsDataURL(file)})}
function checkFiles(files){if(files.length>4)throw new Error('يمكن إضافة 4 صور كحد أقصى');for(const f of files)if(f.size>4*1024*1024||!['image/jpeg','image/png','image/webp'].includes(f.type))throw new Error('الصورة يجب أن تكون JPEG أو PNG أو WebP وأقل من 4MB')}
document.addEventListener('change',async e=>{
 if(e.target.id!=='images')return;const el=e.target,files=[...el.files],preview=$('previews');
 try{checkFiles(files);const urls=await Promise.all(files.map(fileData));if($('images')!==el||!preview)return;preview.innerHTML=urls.map(url=>'<img src="'+esc(url)+'" alt="معاينة الصورة">').join('')}catch(x){el.value='';preview.replaceChildren();toast(errMsg(x),true)}
});
document.addEventListener('submit',async e=>{
 const f=e.target;if(!(f instanceof HTMLFormElement))return;e.preventDefault();
 const btn=f.querySelector('button:not([type="button"])');if(btn?.disabled)return;if(btn)btn.disabled=true;
 const error=f.querySelector('.form-error');if(error)error.textContent='';
 try{
  const d=dataOf(f);
  switch(f.id){
   case 'quickSearch':state.q=d.q;state.pageNo=1;state.category='';state.location='';await go('home');break;
   case 'filterForm':Object.assign(state,{q:d.q,location:d.location,sort:d.sort,pageNo:1});await go('home');break;
   case 'authForm':{
    const data=await api(f.dataset.register==='true'?'/register':'/login','POST',d);
    state.user=data.user;const pending=state.pending;state.pending=null;closeModal();updateNav();
    await syncSaved();toast('أهلاً '+state.user.name);if(pending)await pending();else await go('home');await poll();break;
   }
   case 'listingForm':{
    const id=Number(f.dataset.id),files=[...$('images').files];checkFiles(files);
    if(files.length)d.images=await Promise.all(files.map(fileData));else if(!id)throw new Error('أضيفي صورة واحدة على الأقل');
    await api('/items'+(id?'/'+id:''),id?'PUT':'POST',d);toast(id?'تم حفظ التعديلات':'تم نشر الإعلان، أصبح ظاهراً للجميع');await go('mine');break;
   }
   case 'recoverForm':await api('/forgot-password','POST',d);toast('تم تحديث كلمة المرور، سجلي الدخول');showAuth();break;
   case 'recoveryCodeForm':{const r=await api('/recovery-code','POST',d);setModal('<div class="modal-head"><h2>رمز الاستعادة</h2><p class="muted">احفظي هذا الرمز الآن في مكان آمن. لا تشاركيه مع أحد؛ لن يظهر مرة أخرى.</p></div><div class="field"><input readonly dir="ltr" value="'+esc(r.code)+'" aria-label="رمز الاستعادة"></div><div class="form-actions"><button class="btn outline" data-action="close">تم الحفظ</button></div>');break;}
   case 'profileForm':state.user=(await api('/me','PUT',d)).user;updateNav();toast('تم حفظ البيانات');break;
   case 'passwordForm':await api('/me/password','PUT',d);f.reset();toast('تم تغيير كلمة المرور وإنهاء الجلسات الأخرى');break;
   case 'reportForm':{
    const id=Number(f.dataset.id);await api('/reports','POST',{...d,item_id:id||null});toast('تم إرسال البلاغ للإدارة');f.reset();closeModal();break;
   }
   case 'composer':{
    const thread=state.threadId;const box=f.elements.body;
    await api('/conversations/'+thread+'/messages','POST',{body:d.body});if(state.threadId===thread&&$('composer')===f){box.value='';await refreshMessages(true);box.focus()}await poll();break;
   }
  }
 }catch(x){if(error)error.textContent=errMsg(x);else toast(errMsg(x),true)}finally{if(btn)btn.disabled=false}
});
document.addEventListener('keydown',e=>{if(e.key==='Enter'&&!e.shiftKey&&e.target.matches('#composer textarea')){e.preventDefault();e.target.form.requestSubmit()}});
(async()=>{
 try{state.user=(await api('/me')).user;updateNav();await syncSaved()}catch(e){toast(errMsg(e),true)}
 await go('home');await poll();setInterval(poll,2500);
 document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible')poll()});
})();
