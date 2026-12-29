const cloudConfig = {"url":"https://yusvuvyewtawfpnvdtie.supabase.co","key":"sb_publishable_PYOt1s-xRlZEj5nFAuzhRQ_JwI2H2Ke"};
const db = cloudConfig.url && cloudConfig.key && window.supabase
  ? window.supabase.createClient(cloudConfig.url,cloudConfig.key,{auth:{storageKey:KEY+'_auth'}}) : null;
let revision=0,dirty=false,busy=false,conflict=null,epoch=0,ready=false;
const localKey=()=>KEY+'_'+account.id;
function statusText(text){
  const b=document.querySelector('#sync');
  b.textContent=text;
  b.title=account ? account.email : 'Вход в расписание';
}
function persist(){
  if(!account) return;
  try{localStorage.setItem(localKey(),JSON.stringify({state,revision,dirty}));}
  catch{memoryOnly=true;}
}
function queueSave(){
  if(!account) return;
  dirty=true; persist(); statusText('Сохранение…'); sync();
}
function replaceJournal(data){
  state=migrate(structuredClone(data)); cache.clear();closeCtx();closeToast();window.__undo=null;render();
}
function switchUser(user){
  if(account?.id===user?.id && ready) return;
  epoch++; ready=true; busy=false;conflict=null;revision=0;dirty=false;
  closeModal(); account=user;
  if(!account){replaceJournal(load());statusText('Войти для синхронизации');return;}
  let saved;
  try{saved=JSON.parse(localStorage.getItem(localKey()));}catch{}
  revision=saved?.revision||0;dirty=!!saved?.dirty;
  replaceJournal(saved?.state||seed());
  statusText('Синхронизация…');sync();
}
async function sync(){
  if(!db||!account||busy||conflict||!navigator.onLine){
    if(account && conflict) statusText('Две версии');
    else if(account && !navigator.onLine) statusText('Нет связи');
    return;
  }
  const token=epoch,owner=account.id;
  busy=true;
  try{
    const {data:row,error}=await db.from('module_journals').select('revision,payload').eq('owner',owner).maybeSingle();
    if(token!==epoch)return;
    if(error)throw error;
    if((row?.revision||0)!==revision){
      if(dirty || !row){
        if(row && JSON.stringify(sortKeys(row.payload))===JSON.stringify(sortKeys(state))){
          revision=row.revision;dirty=false;persist();
        }else{conflict={row};statusText('Две версии');return;}
      }else{
        if(document.querySelector('.modal, #ctx')){statusText('Есть обновление');return;}
        replaceJournal(row.payload);revision=row.revision;persist();
      }
    }
    while(dirty && token===epoch){
      const payload=structuredClone(state);
      const table=db.from('module_journals');
      const query=revision ? table.update({payload,revision:revision+1}).eq('owner',owner).eq('revision',revision)
                           : table.insert({owner,payload});
      const res=await query.select('revision').single();
      if(token!==epoch)return;
      if(res.error)throw res.error;
      revision=res.data.revision;
      dirty=JSON.stringify(payload)!==JSON.stringify(state);
      persist();
    }
    statusText(revision?'Синхронизировано':load().groups.length?'Перенести расписание':'Мой аккаунт');
  }catch(err){
    if(token===epoch)statusText(err.code==='42501'?'Нет доступа':dirty?'Не отправлено':'Нет связи');
  }finally{if(token===epoch)busy=false;}
}
function sortKeys(o){
  if(Array.isArray(o))return o.map(sortKeys);
  if(o && typeof o==='object')return Object.fromEntries(Object.keys(o).sort().map(k=>[k,sortKeys(o[k])]));
  return o;
}
function accountDialog(){
  if(!db)return toast('Не удалось загрузить модуль синхронизации. Обновите страницу.');
  if(!account){
    openModal(`<h3>Вход в расписание</h3>
    <form id="login"><div class="field"><label for="email">Электронная почта</label><input id="email" type="email" autocomplete="email" required></div>
    <div class="field"><label for="pass">Пароль</label><input type="password" id="pass" autocomplete="current-password" required></div>
    <p class="lead">При первом входе создайте аккаунт. Расписание из этого браузера можно перенести после входа.</p>
    <div class="foot"><button type="submit" value="login" class="btn primary">Войти</button><button class="btn" type="submit" value="signup">Создать аккаунт</button></div></form>`);
    document.querySelector('#login').onsubmit=async e=>{
      e.preventDefault();
      const signup=e.submitter?.value==='signup',form=e.target;
      const credentials={email:form.querySelector('#email').value.trim(),password:form.querySelector('#pass').value};
      form.querySelectorAll('button').forEach(b=>b.disabled=true);
      try{
        const result=signup?await db.auth.signUp({...credentials,options:{emailRedirectTo:location.origin+location.pathname}}):await db.auth.signInWithPassword(credentials);
        if(result.error)throw result.error;
        if(!result.data.session){
          openModal('<h3>Проверьте почту</h3><p>Перейдите по ссылке в письме Supabase. Затем вернитесь сюда и войдите с тем же адресом и паролем.</p>');
          return;
        }
        closeModal();
      }catch(err){toast(err.message);form.querySelectorAll('button').forEach(b=>b.disabled=false);}
    };
    return;
  }
  const local=load();
  openModal(`<h3>Мой аккаунт</h3><p>${esc(account.email)}</p>
    <p>${esc(document.querySelector('#sync').textContent)}. Групп в расписании — ${state.groups.length}.</p>
    ${conflict?'<p>Расписание менялось на двух устройствах. Скачайте копию перед выбором версии.</p>':''}
    <div class="foot">
    <button class="btn" id="backup">Скачать копию</button>
    ${conflict?'<button class="btn" id="remote">Взять из облака</button><button class="btn" id="mine">Оставить эту версию</button>':'<button class="btn" id="refresh">Обновить</button>'}
    ${!revision&&!dirty&&!conflict&&!busy&&local.groups.length?`<button class="btn primary" id="importLocal">Перенести из браузера (${local.groups.length})</button>`:''}
    <button class="btn danger" id="logout">Выйти</button></div>`);
  const bind=(id,fn)=>{const el=document.getElementById(id);if(el)el.onclick=fn;};
  bind('backup',()=>{
    const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([JSON.stringify(state,null,2)],{type:'application/json'}));
    a.download='schedule.json';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),10000);
  });
  bind('refresh',()=>{closeModal();sync();});
  bind('importLocal',()=>{if(revision||dirty||busy||conflict)return;closeModal();replaceJournal(local);save();});
  bind('remote',()=>{
    if(!conflict||!confirm('Заменить локальное расписание облачным?'))return;
    const row=conflict.row;closeModal();replaceJournal(row?.payload||seed());revision=row?.revision||0;dirty=false;conflict=null;persist();sync();
  });
  bind('mine',()=>{
    if(!conflict||!confirm('Записать эту версию поверх облачной?'))return;
    revision=conflict.row?.revision||0;conflict=null;closeModal();queueSave();
  });
  bind('logout',async()=>{
    if(dirty||busy||conflict)return toast('Перед выходом завершите синхронизацию.');
    const key=localKey();
    const {error}=await db.auth.signOut({scope:'local'});
    if(error)return toast(error.message);
    localStorage.removeItem(key);switchUser(null);
  });
}
document.querySelector('#sync').onclick=accountDialog;
if(db){
  db.auth.onAuthStateChange((event,session)=>setTimeout(()=>switchUser(session?.user||null),0));
  window.addEventListener('online',sync);
  window.addEventListener('focus',sync);
  setInterval(()=>{if(!document.hidden)sync();},30000);
}
