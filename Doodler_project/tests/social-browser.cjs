// In-browser REST fixture; validates UI wiring, not Supabase's server policies.
exports.init = `(${function () {
  Object.defineProperty(window,'DOODLER_SOCIAL_CONFIG',{value:{url:'https://example.supabase.co',publishableKey:'sb_publishable_test'},configurable:true});
  const owner = '11111111-1111-4111-8111-111111111111';
  const other = '22222222-2222-4222-8222-222222222222';
  const state = window.socialFixture = {requests:[],artworks:[],profiles:[],likes:[],follows:[],failUpload:false,failFeed:false};
  const stranger = {id:other,handle:'leaf',display_name:'풀잎',bio:'정원'};
  window.fetch = async (url, options = {}) => {
    state.requests.push(url);
    const u = new URL(url), path = u.pathname, method = options.method || 'GET';
    const body = typeof options.body === 'string' ? JSON.parse(options.body) : {};
    let data = {};
    if(state.expireNext){state.expireNext=false;return new Response(JSON.stringify({message:'session expired'}),{status:401});}
    if (path.endsWith('/token')) data = {access_token:'fixture',refresh_token:'refresh',expires_in:3600,user:{id:body.email==='other@example.com'?other:owner,email:body.email||'test@example.com'}};
    else if (path.endsWith('/profiles')) {
      if (method === 'POST') state.profiles = [body];
      else {
        const term = (u.searchParams.get('or')?.match(/handle\.ilike\.\*([^*]*)\*/)?.[1] || '').toLowerCase();
        const idFilter=u.searchParams.get('id');
        data = idFilter?.startsWith('eq.') ? state.profiles : [...state.profiles,stranger].filter(profile => (!idFilter || idFilter.includes(profile.id)) && [profile.handle,profile.display_name,profile.bio].join(' ').toLowerCase().includes(term));
      }
    } else if (path.endsWith('/artworks')) {
      if (method === 'POST') state.artworks.push({...body,image_path:owner+'/'+body.id+'.png',created_at:new Date().toISOString(),profiles:{display_name:'내 이름'},likes:[{count:0}]});
      else if (method === 'PATCH') state.artworks.find(art => 'eq.'+art.id === u.searchParams.get('id')).visibility = body.visibility;
      else if (method === 'GET') {
        if (state.failSources && u.searchParams.get('select') === 'id,source_id,visibility') return new Response(JSON.stringify({message:'status unavailable'}),{status:503});
        const select = u.searchParams.get('select');
        if (select && select !== 'id,source_id,visibility' && (!select.includes('profiles!artworks_owner_id_fkey(') || !select.includes('likes!likes_artwork_id_fkey('))) return new Response(JSON.stringify({message:'Could not embed because more than one relationship was found'}),{status:300});
        if (select && select !== 'id,source_id,visibility' && state.failFeed) return new Response(JSON.stringify({message:'gallery unavailable'}),{status:503});
        data = state.artworks.filter(art => (!u.searchParams.has('source_id') || 'eq.'+art.source_id === u.searchParams.get('source_id') || (u.searchParams.get('source_id').startsWith('in.') && JSON.parse('['+u.searchParams.get('source_id').slice(4,-1)+']').includes(art.source_id))) && (!u.searchParams.has('owner_id') || 'eq.'+art.owner_id === u.searchParams.get('owner_id')) && (!u.searchParams.has('visibility') || art.visibility === 'public'));
      }
    } else if (path.endsWith('/likes')) {
      if (method === 'POST') state.likes.push(body);
      else if (method === 'DELETE') state.likes = [];
      else data = state.likes;
    } else if (path.endsWith('/follows')) {
      if (method === 'POST') state.follows.push(body);
      else if (method === 'DELETE') state.follows = [];
      else data = state.follows;
    } else if (path.includes('/object/sign/')) data = {signedURL:'/object/sign/fixture'};
    else if (path.includes('/object/drawings/') && state.failUpload) return new Response(JSON.stringify({message:'upload unavailable'}),{status:503});
    return new Response(JSON.stringify(data));
  };
}.toString()})();`;
exports.check = `(${async function () {
  let checks=0; const el=id=>document.getElementById(id);
  function assert(value,label){if(!value)throw Error('Reorganization: '+label);checks++;}
  async function wait(){await new Promise(r=>setTimeout(r,350));for(let i=0;i<150;i++){if(el('social-connected').getAttribute('aria-busy')!=='true'&&el('social-account-connected').getAttribute('aria-busy')!=='true')return;await new Promise(r=>setTimeout(r,20));}throw Error('busy timeout');}
  async function route(name){location.hash=name;await wait();}
  await wait();
  assert(!el('profiles').hidden&&!el('social-auth').hidden,'guest account route');
  assert(el('profiles').contains(el('social-auth'))&&el('profiles').contains(el('social-upload')),'auth and upload moved');
  assert(!el('community').contains(el('social-auth'))&&!el('community').contains(el('social-profile'))&&!el('community').contains(el('social-upload')),'community has no account controls');
  assert(el('community').contains(el('profile-search')),'search relocated');
  assert(!el('gallery')&&!document.querySelector('[data-page="gallery"]'),'example gallery removed');
  const guestCanvas=document.createElement('canvas');guestCanvas.width=10;guestCanvas.height=10;
  saved=[{id:'guest-seed',image:guestCanvas.toDataURL(),date:new Date().toISOString(),title:'Guest original',caption:'guest',mode:'daily',topicId:'guest',day:dayKey()}];
  persist('jogak-drawings',saved);
  function draft(caption){resetCanvas();ctx.fillStyle='#292b36';ctx.fillRect(5,5,15,15);hasDrawing=true;startTimer();el('caption').value=caption;saveDraft();}
  draft('guest draft');
  const auth=el('social-auth');auth.elements.email.value='test@example.com';auth.elements.password.value='password123';
  socialFixture.failFeed=true;auth.requestSubmit();await wait();
  assert(!el('social-member').hidden&&auth.elements.password.value==='','login and password clearing');
  assert(saved.length===0&&!hasDrawing,'account excludes guest drawings and draft');
  assert(el('account-status').textContent.includes('로그인했습니다.')&&el('account-status').textContent.includes('gallery unavailable'),'feed failure preserves login');
  socialFixture.failFeed=false;el('social-mine').click();await wait();
  const oldConfirm=window.confirm;window.confirm=()=>false;el('guest-artwork').value='guest-seed';el('guest-import').requestSubmit();await wait();
  assert(saved.length===0,'cancelled guest copy preserves account');
  window.confirm=()=>true;el('guest-import').requestSubmit();await wait();window.confirm=oldConfirm;
  assert(saved.length===1&&saved[0].ownerId===collectionOwner&&readStore('jogak-drawings',[]).length===1&&socialFixture.artworks.length===0,'guest copy requires selection, retains original, no upload');
  const profile=el('social-profile');profile.elements.handle.value='tester';profile.elements.display_name.value='내 이름';profile.elements.bio.value='<img src=x onerror=alert(1)>';profile.requestSubmit();await wait();
  assert(socialFixture.profiles[0].display_name==='내 이름','profile save');
  const c=document.createElement('canvas');c.width=10;c.height=10;
  saved.push({id:'social-1',image:c.toDataURL(),date:'2026-11-09T00:00:00Z',title:'내 그림',caption:'<script>example</script>',topicId:'garden',mode:'daily',day:'2026-11-09'});
  window.dispatchEvent(new HashChangeEvent('hashchange'));await wait();el('social-local').value='social-1';
  el('social-upload').requestSubmit();await wait();
  assert(socialFixture.artworks.length===1&&socialFixture.artworks[0].visibility==='private','private explicit upload');
  assert(el('profiles').contains(el('social-artworks')),'cloud results located in my profile');
  assert(el('social-artworks').textContent.includes('<script>example</script>')&&!el('social-artworks').querySelector('script'),'caption plain text');
  const confirm=window.confirm;window.confirm=()=>true;
  [...el('social-artworks').querySelectorAll('button')].find(b=>b.textContent==='전체 공개로 변경').click();await wait();window.confirm=confirm;
  assert(socialFixture.artworks[0].visibility==='public','visibility control preserved');
  await route('community');
  assert(el('community').contains(el('social-artworks'))&&!el('community').contains(el('social-mine')),'public gallery only in community');
  el('social-artworks').querySelector('button[aria-pressed]').click();await wait();assert(socialFixture.likes.length===1,'like retained');
  el('profile-query').value='leaf';el('profile-query').dispatchEvent(new Event('input'));await wait();
  assert(el('profile-grid').children.length===1&&el('profile-grid').textContent.includes('@leaf'),'remote search');
  assert(!el('profile-grid').querySelector('img'),'profile injection safe');
  el('profile-grid').querySelector('button[aria-pressed]').click();await wait();assert(socialFixture.follows.length===1,'follow retained');
  el('reset-search').click();await wait();el('following-only').checked=true;el('following-only').dispatchEvent(new Event('change'));await wait();
  assert(el('profile-grid').children.length===1&&el('profile-grid').textContent.includes('@leaf'),'followed only');
  el('profile-grid').querySelector('button').click();await wait();
  assert(el('social-feed-label').textContent.includes('선택한 사람')&&el('social-artworks').children.length===0,'owner feed retained');
  el('profile-grid').querySelector('button[aria-pressed]').click();await wait();
  assert(socialFixture.follows.length===0&&el('profile-grid').children.length===0&&!el('profile-empty').hidden,'unfollow immediately removes from followed list');
  el('following-only').checked=false;el('following-only').dispatchEvent(new Event('change'));await wait();
  assert(el('profile-grid').children.length===2,'all users restored');
  el('profile-query').value='nobody';el('profile-search').requestSubmit();await wait();assert(!el('profile-empty').hidden,'empty search');el('reset-search').click();await wait();assert(el('profile-grid').children.length===2,'search reset');
  await route('profiles');assert(el('profiles').contains(el('social-artworks')),'route restores private collection');
  saved.push({...saved[saved.length-1],id:'social-2'});window.dispatchEvent(new HashChangeEvent('hashchange'));await wait();el('social-local').value='social-2';socialFixture.failUpload=true;el('social-upload').requestSubmit();await wait();
  assert(el('account-status').textContent==='upload unavailable'&&saved.some(e=>e.id==='social-2'),'failed upload preserves local');
  // Local collection can switch cloud visibility without visiting the upload form.
  socialFixture.failUpload=false;
  saved[saved.length-1].date='2026-11-09T00:00:00Z';saved[0].date='2026-11-09T00:00:00Z';
  await route('mine');
  const sharing=()=>[...el('mine-grid').querySelectorAll('.local-sharing')].find(node=>node.dataset.sourceId==='social-2');
  assert(sharing()&&sharing().textContent.includes('나만 보기 · 이 브라우저'),'local-only status');
  let before=socialFixture.artworks.length;
  window.confirm=()=>false;sharing().querySelector('button').click();await wait();
  assert(socialFixture.artworks.length===before,'cancel public keeps local only');
  window.confirm=()=>true;sharing().querySelector('button').click();await wait();
  assert(socialFixture.artworks.find(art=>art.source_id==='social-2')?.visibility==='public','card explicitly uploads public');
  assert(sharing().textContent.includes('커뮤니티 전체 공개')&&sharing().querySelector('button').textContent.includes('나만 보기'),'public card state');
  sharing().querySelector('button').click();await wait();
  assert(socialFixture.artworks.find(art=>art.source_id==='social-2').visibility==='private','card changes cloud to private');
  assert(sharing().textContent.includes('나만 보기 · 클라우드 보관'),'private card state');
  sharing().querySelector('button').click();await wait();
  assert(socialFixture.artworks.length===before+1,'republish does not duplicate upload');
  // Existing cloud changes are re-read on returning to the collection.
  socialFixture.artworks.find(art=>art.source_id==='social-2').visibility='private';
  await route('community');await route('mine');
  assert(sharing().textContent.includes('나만 보기 · 클라우드'),'server state refresh');
  socialFixture.failSources=true;renderMine();await wait();
  assert(sharing().textContent.includes('공개 상태 확인 실패')&&sharing().querySelector('button').textContent==='다시 확인','failed status never claims local private');
  socialFixture.failSources=false;sharing().querySelector('button').click();await wait();
  assert(sharing().textContent.includes('나만 보기 · 클라우드'),'failed status retry only reads state');
  saved.push({...saved[saved.length-1],id:'social-failed',date:'2026-11-09T00:00:00Z'});renderMine();await wait();
  const failedPanel=()=>[...el('mine-grid').querySelectorAll('.local-sharing')].find(node=>node.dataset.sourceId==='social-failed');
  socialFixture.failUpload=true;failedPanel().querySelector('button').click();await wait();
  assert(!socialFixture.artworks.some(art=>art.source_id==='social-failed')&&saved.some(e=>e.id==='social-failed'),'card failed upload preserves local');
  socialFixture.failUpload=false;window.confirm=confirm;
  persist(collectionKey('jogak-drawings'),saved);draft('account A draft');
  const aIds=saved.map(entry=>entry.id),aOwner=collectionOwner;
  el('social-logout').click();await wait();assert(el('social-member').hidden&&!el('social-auth').hidden,'logout retained');
  assert(el('mine-grid').querySelector('.local-sharing button').textContent==='내 프로필에서 로그인','logout clears per-account visibility');
  assert(saved.length===1&&saved[0].id==='guest-seed'&&el('caption').value==='guest draft'&&hasDrawing,'logout restores only guest originals and guest draft');
  assert(!el('cloud-feed-host').contains(el('social-artworks')),'logout clears private collection');
  await route('community');el('following-only').checked=true;el('following-only').dispatchEvent(new Event('change'));await wait();
  assert(el('profile-grid').children.length===0&&el('profile-empty').textContent.includes('로그인'),'guest followed list asks login');
  await route('profiles');auth.elements.email.value='other@example.com';auth.elements.password.value='password123';auth.requestSubmit();await wait();
  assert(collectionOwner!==aOwner&&saved.length===0&&!hasDrawing,'second account has no first account drawings or draft');
  assert(el('social-local').options.length===1&&!el('mine-grid').querySelector('.art-card'),'second account upload selector and cards isolated');
  draft('account B completed');finish();await wait();
  assert(saved.length===1&&saved[0].ownerId===collectionOwner,'completed drawing attributed to second account');
  const bOwner=collectionOwner,bId=saved[0].id;
  draft('account B draft');await route('profiles');el('social-logout').click();await wait();
  // Simulate a fresh page's empty in-memory cache: reloads must use owner-scoped keys.
  collectionCache.clear();auth.elements.email.value='test@example.com';auth.elements.password.value='password123';auth.requestSubmit();await wait();
  assert(collectionOwner===aOwner&&aIds.every(id=>saved.some(entry=>entry.id===id))&&!saved.some(entry=>entry.id===bId),'first account records persist independently');
  assert(hasDrawing&&el('caption').value==='account A draft','first account draft restored from its scoped key');
  assert(readStore('jogak-drawings:account:'+bOwner,[]).some(entry=>entry.id===bId)&&readStore('jogak-draft:account:'+bOwner,null)?.caption==='account B draft','second account records and draft stay intact');
  await route('mine');el('mine-grid').querySelector('.card-actions button:last-child').click();
  // Simulate authentication revocation during a read; cleanup must hide the old account.
  socialFixture.expireNext=true;await route('profiles');el('social-mine').click();await wait();
  assert(collectionOwner===null&&!el('delete-dialog').open&&saved.every(entry=>entry.id==='guest-seed'),'revoked session clears account records and pending dialogs');
  assert(document.documentElement.scrollWidth<=innerWidth,'mobile layout');
  return checks;
}.toString()})()`;
