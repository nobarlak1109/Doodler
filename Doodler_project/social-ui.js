/* Community is optional; no requests or uploads until configured. */
(() => {
  'use strict';
  const el = id => document.getElementById(id);
  let api;
  try { api = new DoodlerSocialAPI(window.DOODLER_SOCIAL_CONFIG); }
  catch (error) { el('social-status').textContent = error.message; el('account-status').textContent = error.message; return; }
  if (!api.configured) return;
  const status = message => { el('social-status').textContent = message; el('account-status').textContent = message; };
  let feed = {}, offset = 0, busy = false, pendingRoute = false;
  // Serialize actions to prevent double uploads and stale account/feed responses.
  async function run(task) {
    if (busy) return;
    busy = true;
    for (const id of ['social-connected','social-account-connected','profile-search']) { el(id).setAttribute('aria-busy','true'); el(id).inert = true; }
    status('불러오는 중…');
    try { await task(); }
    catch (error) {
      const message = error.message || '연결에 실패했습니다. 다시 시도하세요.';
      status(message);
      if(location.hash==='#mine')toast(message);
      if (location.hash === '#community') el('profile-result-count').textContent = message;
    }
    finally {
      busy = false;
      for (const id of ['social-connected','social-account-connected','profile-search']) { el(id).inert = false; el(id).removeAttribute('aria-busy'); }
      // An expired/revoked session returns the UI to the logged-out state.
      if (!api.session && !el('social-member').hidden) {
        accountView(); el('social-artworks').replaceChildren(); el('profile-grid').replaceChildren();
        el('social-more').hidden = true;
        feed = {}; offset = 0; el('community-feed-host').append(el('social-feed-panel'));
        renderProfiles();
      }
      paintSharingControls();
      if (pendingRoute) { pendingRoute = false; setTimeout(onRoute,0); }
    }
  }
  let sharingOwner=null, sharingRows=new Map(), sharingError=false, sharingTimer;
  function paintSharingControls(){
    el('mine-grid').querySelectorAll('.local-sharing').forEach(panel=>{
      const label=panel.querySelector('span'), control=panel.querySelector('button');
      const member=Boolean(api.session), known=member&&sharingOwner===api.session.user.id;
      const art=known?sharingRows.get(panel.dataset.sourceId):null;
      label.textContent=!member?'기기 공용 보관 · 로그아웃 상태':!known?(sharingError?'공개 상태 확인 실패':'공개 상태 확인 중…'):art?(art.visibility==='public'?'커뮤니티 전체 공개':'나만 보기 · 클라우드 보관'):'나만 보기 · 이 브라우저';
      control.textContent=!member?'내 프로필에서 로그인':!known?(sharingError?'다시 확인':'확인 중…'):art?.visibility==='public'?'나만 보기로 전환':'커뮤니티 전체 공개';
      control.disabled=busy||(member&&!known&&!sharingError);
      control.setAttribute('aria-label',(panel.dataset.title||'그림')+' · '+control.textContent);
      panel.classList.toggle('is-public',art?.visibility==='public');
    });
  }
  async function refreshSharing(){
    sharingError=false;
    if(!api.session){sharingOwner=null;sharingRows.clear();paintSharingControls();return;}
    const owner=api.session.user.id;
    try{
      const rows=await api.artworkSources(saved.map(entry=>String(entry.id)));
      if(api.session?.user.id!==owner)return;
      sharingRows=new Map(rows.map(art=>[String(art.source_id),art]));sharingOwner=owner;
    }catch(error){sharingOwner=null;sharingRows.clear();sharingError=true;throw error;}
    finally{paintSharingControls();}
  }
  window.localCollectionRendered=()=>{
    clearTimeout(sharingTimer);paintSharingControls();
    if(location.hash!=='#mine'||!api.session)return;
    sharingTimer=setTimeout(()=>{
      if(busy){window.localCollectionRendered();return;}
      run(refreshSharing);
    },120);
  };
  window.createLocalSharingControls=entry=>{
    const panel=document.createElement('div');panel.className='local-sharing';panel.dataset.sourceId=String(entry.id);panel.dataset.title=entry.title||'나의 그림';
    const label=document.createElement('span');label.setAttribute('role','status');
    const control=document.createElement('button');control.className='tool';control.type='button';
    control.onclick=()=>{
      if(!api.session){location.hash='profiles';toast('로그인 후 내 프로필에서 이전 기기 그림을 가져올 수 있습니다.');return;}
      const retryOnly=sharingOwner!==api.session.user.id;
      run(async()=>{
        // Read the owner-scoped server state again before writing, including after a failed upload.
        await refreshSharing();
        const art=sharingRows.get(String(entry.id));
        if(sharingError||retryOnly)return;
        if(!art || art.visibility!=='public'){
          if(!window.confirm('이 그림과 메모를 커뮤니티 전체에 공개할까요?')){toast('전체 공개를 취소했습니다.');return;}
          if(art)await api.visibility(art.id,'public');else await api.upload(entry,'public');
        }else await api.visibility(art.id,'private');
        await refreshSharing();
        const publicNow=sharingRows.get(String(entry.id))?.visibility==='public';
        toast(publicNow?'커뮤니티 전체에 공개했습니다.':'나만 볼 수 있도록 변경했습니다.');
        status(publicNow?'커뮤니티 전체에 공개했습니다.':'나만 볼 수 있도록 변경했습니다.');
      });
    };
    panel.append(label,control);return panel;
  };
  function button(label, task) {
    const node = document.createElement('button'); node.className = 'tool'; node.textContent = label;
    node.onclick = () => run(task); return node;
  }
  function localOptions() {
    const select = el('social-local'), value = select.value;
    select.replaceChildren(new Option('그림 선택',''));
    saved.forEach(entry => select.add(new Option(`${entry.day} · ${entry.title}`, String(entry.id))));
    if (saved.some(entry => String(entry.id) === value)) select.value = value;
  }
  function accountView() {
    const member = Boolean(api.session);
    el('social-auth').hidden = member; el('social-member').hidden = !member;
    el('social-mine').disabled = !member;
    el('cloud-guest-note').hidden = member;
    el('social-identity').textContent = member ? api.session.user.email : '';
    sharingOwner=null; sharingRows.clear(); sharingError=false;
    setLocalAccount(api.session?.user.id);
    renderMine();
    localOptions();
    const guestDrawings=collectionCache.get(null)?.saved || loadDrawings(readStore('jogak-drawings',[]));
    el('guest-artwork').replaceChildren(new Option('그림 선택',''));
    guestDrawings.forEach(entry=>el('guest-artwork').add(new Option(`${entry.day} · ${entry.title}`,String(entry.id))));
    el('guest-import').hidden=!member || !guestDrawings.length;
  }
  el('guest-import').onsubmit=event=>{
    event.preventDefault();
    run(async()=>{
      const owner=api.requireUser();
      const drawings=collectionCache.get(null)?.saved || loadDrawings(readStore('jogak-drawings',[]));
      const entry=drawings.find(item=>String(item.id)===el('guest-artwork').value);
      if(!entry)throw Error('가져올 그림을 선택하세요.');
      if(saved.some(item=>String(item.id)===String(entry.id)))throw Error('이미 내 기록에 있는 그림입니다.');
      if(!window.confirm('내가 그린 그림인가요? 선택한 그림과 메모를 현재 계정의 이 브라우저 기록에 복사합니다.'))return;
      const next=[{...entry,ownerId:owner},...saved];
      if(!persist(collectionKey('jogak-drawings'),next))throw Error('복사본을 저장하지 못했습니다. 기기 공용 원본은 유지됩니다.');
      saved=next;renderMine();localOptions();status('선택한 그림을 내 기록에 복사했습니다. 서버에는 업로드하지 않았습니다.');
    });
  };
  async function loadProfile() {
    el('social-profile').reset();
    const [profile] = await api.myProfile();
    if (profile) for (const key of ['handle','display_name','bio']) el('social-profile').elements[key].value = profile[key];
  }
  async function loadAfterLogin() {
    const failures = [];
    try { await loadProfile(); } catch (error) { failures.push('프로필을 불러오지 못했습니다: ' + error.message); }
    feed = {mine:location.hash === '#profiles'};
    try { await loadFeed(); } catch (error) { failures.push('그림을 불러오지 못했습니다: ' + error.message); }
    if (api.session) status('로그인했습니다. ' + (failures.join(' ') || '프로필을 저장한 뒤 그림을 업로드하세요.'));
    else status('로그인이 만료됐습니다. 다시 로그인하세요.');
    renderProfiles();
  }
  async function loadFeed(append = false) {
    const requestedFeed = {...feed};
    const nextOffset = append ? offset : 0;
    const rows = await api.artworks({...feed,offset:nextOffset});
    const liked = api.session ? new Set((await api.myLikes()).map(row => row.artwork_id)) : new Set();
    const cards = await Promise.all(rows.map(async art => {
      const {article} = imageCard('', art.title, `${art.profiles?.display_name || ''} · ${art.drawing_day} · ${art.visibility === 'public' ? '전체 공개' : '나만 보기'}`);
      const img = article.querySelector('img'); img.removeAttribute('src');
      try { img.src = await api.imageURL(art.image_path); }
      catch { img.alt = art.title + ' · 이미지를 불러오지 못했습니다. 새로고침해 주세요.'; }
      const caption = document.createElement('p'); caption.className = 'art-caption'; caption.textContent = art.caption; article.append(caption);
      const actions = document.createElement('div'); actions.className = 'card-actions';
      const count = art.likes?.[0]?.count || 0;
      if (api.session && art.visibility === 'public') {
        const like = button(`${liked.has(art.id) ? '♥' : '♡'} ${count}`, async () => { await api.like(art.id,!liked.has(art.id)); await loadFeed(); status('좋아요를 반영했습니다.'); });
        like.setAttribute('aria-pressed',String(liked.has(art.id))); actions.append(like);
      } else { const label = document.createElement('span'); label.textContent = '♡ ' + count; actions.append(label); }
      if (art.owner_id === api.session?.user.id) {
        actions.append(button(art.visibility === 'public' ? '나만 보기로 변경' : '전체 공개로 변경', async () => {
          if (art.visibility !== 'public' && !window.confirm('이 그림과 메모를 누구나 볼 수 있도록 공개할까요?')) { status('공개를 취소했습니다.'); return; }
          await api.visibility(art.id,art.visibility === 'public' ? 'private' : 'public'); await loadFeed(); status('공개 범위를 변경했습니다.');
        }), button('클라우드에서 삭제', async () => {
          if (!window.confirm('클라우드 그림을 삭제할까요? 이 브라우저의 원본은 유지됩니다.')) { status('삭제를 취소했습니다.'); return; }
          await api.removeArtwork(art); await loadFeed(); status('클라우드 그림을 삭제했습니다.');
        }));
      }
      article.append(actions); return article;
    }));
    el(requestedFeed.mine ? 'cloud-feed-host' : 'community-feed-host').append(el('social-feed-panel'));
    if (!append) el('social-artworks').replaceChildren();
    el('social-artworks').append(...cards);
    offset = nextOffset + rows.length;
    el('social-more').hidden = rows.length < 12;
    el('social-feed-label').textContent = (feed.mine ? '클라우드 내 그림' : feed.owner ? '선택한 사람의 공개 그림' : '공개 갤러리') + (offset ? ` · ${offset}장` : ' · 그림이 없습니다.');
  }
  el('social-auth').onsubmit = event => {
    event.preventDefault();
    const signup = event.submitter?.name === 'signup';
    const form = event.currentTarget, email = form.elements.email.value.trim(), password = form.elements.password.value;
    run(async () => {
      try { await (signup ? api.signUp(email,password) : api.signIn(email,password)); }
      finally { form.elements.password.value = ''; }
      accountView();
      if (api.session) await loadAfterLogin();
      else status('가입 요청을 보냈습니다. 이메일을 확인한 뒤 로그인하세요.');
    });
  };
  el('social-logout').onclick = () => run(async () => {
    try { await api.signOut(); }
    finally {
      accountView(); el('social-profile').reset(); el('social-artworks').replaceChildren(); el('profile-grid').replaceChildren(); el('social-more').hidden = true;
      feed = {}; offset = 0;
      el('community-feed-host').append(el('social-feed-panel'));
      renderProfiles();
    }
    await loadFeed(); status('로그아웃했습니다.');
  });
  el('social-profile').onsubmit = event => {
    event.preventDefault(); const form = event.currentTarget;
    run(async () => { await api.saveProfile({handle:form.elements.handle.value.trim(),display_name:form.elements.display_name.value.trim(),bio:form.elements.bio.value.trim()}); status('프로필을 저장했습니다.'); renderProfiles(); });
  };
  el('social-upload').onsubmit = event => {
    event.preventDefault();
    const entry = saved.find(item => String(item.id) === el('social-local').value), visibility = event.currentTarget.elements.visibility.value;
    run(async () => {
      if (!entry) throw Error('보관할 그림을 선택하세요.');
      await api.upload(entry,visibility); feed = {mine:true}; await loadFeed(); status('선택한 그림을 보관했습니다.');
    });
  };
  el('social-public').onclick = () => run(async () => { feed = {}; await loadFeed(); status('공개 그림을 불러왔습니다.'); });
  el('social-mine').onclick = () => run(async () => { feed = {mine:true}; await loadFeed(); status('클라우드 내 그림을 불러왔습니다.'); });
  el('social-refresh').onclick = () => run(async () => { await loadFeed(); status('새로고침했습니다.'); });
  el('social-more').onclick = () => run(async () => { await loadFeed(true); status('다음 그림을 불러왔습니다.'); });
  function remoteProfileCard(profile, follows) {
    const card = document.createElement('article'); card.className = 'profile-card';
    card.append(profileSummary({name:profile.display_name,handle:profile.handle,bio:profile.bio,tags:[]}));
    card.append(button('공개 그림 보기',async () => {
      // Route to the existing paginated gallery, without triggering its initial all-user load.
      opened = true; feed = {owner:profile.id}; location.hash = 'community';
      await loadFeed(); status('프로필의 공개 그림을 불러왔습니다.'); el('social-feed-label').scrollIntoView({block:'center'});
    }));
    if (api.session && profile.id !== api.session.user.id) {
      let following = follows.has(profile.id);
      const follow = button(following ? '팔로우 취소' : '팔로우',async () => {
        await api.follow(profile.id,!following); following = !following;
        follow.textContent = following ? '팔로우 취소' : '팔로우'; follow.setAttribute('aria-pressed',String(following)); status('팔로우를 반영했습니다.'); if(el('following-only').checked) renderProfiles();
      });
      follow.setAttribute('aria-pressed',String(following)); card.append(follow);
    }
    return card;
  }
  async function searchProfiles(query, target) {
      const follows = api.session ? new Set((await api.myFollows()).map(row => row.following_id)) : new Set();
      const followingOnly = el('following-only').checked;
      if (followingOnly && !api.session) {
        el(target).replaceChildren(); el('profile-empty').hidden = false;
        el('profile-empty').textContent = '내 프로필에서 로그인한 뒤 팔로우한 사람들을 확인하세요.';
        return 0;
      }
      const profiles = followingOnly ? await api.followedProfiles([...follows],query) : await api.profiles(query);
      // Ignore a response for a query edited while its request was in flight.
      if (target === 'profile-grid' && (el('profile-query').value.trim() !== query || el('following-only').checked !== followingOnly || location.hash !== '#community')) return null;
      el(target).replaceChildren(...profiles.map(profile => remoteProfileCard(profile,follows)));
      return profiles.length;
  }
  let profileSearchTimer;
  window.renderRemoteProfiles = () => {
    clearTimeout(profileSearchTimer);
    el('profile-grid').replaceChildren(); el('profile-detail').hidden = true; el('profile-empty').hidden = true;
    if (location.hash !== '#community') return;
    el('profile-result-count').textContent = '프로필을 찾는 중…';
    profileSearchTimer = setTimeout(() => {
      if (busy) { window.renderRemoteProfiles(); return; }
      const query = el('profile-query').value.trim();
      run(async () => {
        try {
          const count = await searchProfiles(query,'profile-grid');
          if (count === null) return;
          el('profile-result-count').textContent = el('following-only').checked ? `팔로우한 사람 ${count}명` : `프로필 ${count}명 · 최대 30명`;
          el('profile-empty').textContent = el('following-only').checked ? (api.session ? '팔로우한 사람이 없거나 검색 조건에 맞는 사람이 없습니다.' : '내 프로필에서 로그인한 뒤 팔로우한 사람들을 확인하세요.') : '검색 결과가 없습니다. 다른 이름이나 주제로 찾아보세요.';
          el('profile-empty').hidden = count > 0;
          status(`프로필 ${count}명을 찾았습니다.`);
        } catch (error) { el('profile-result-count').textContent = '프로필을 불러오지 못했습니다. ' + error.message; throw error; }
      });
    },200);
  };
  el('community').querySelector('.preview-notice').textContent = '가입 후 프로필을 저장한 사람들을 찾을 수 있습니다. 아이디, 닉네임, 소개로 검색하세요.';
  el('profile-query').placeholder = '아이디, 닉네임, 관심 주제';
  el('profile-query').maxLength = 40;
  renderProfiles();
  // Confirmation links can return with a token fragment. Password login remains explicit.
  if (/^#(?:access_token|error)=/.test(location.hash)) {
    history.replaceState(null,'',location.pathname + location.search + '#profiles'); navigate();
  }
  el('social-connected').hidden = false; el('social-account-connected').hidden = false; accountView();
  status('내 프로필에서 로그인하면 그림 보관, 좋아요와 팔로우를 사용할 수 있어요.');
  let opened = false;
  function onRoute() {
    if(location.hash==='#mine'){window.localCollectionRendered();return;}
    if (!['#community','#profiles'].includes(location.hash)) return;
    localOptions();
    if (busy) { pendingRoute = true; return; }
    if (location.hash === '#profiles') {
      if (api.session && (!feed.mine || !el('cloud-feed-host').contains(el('social-feed-panel')))) {
        run(async () => { feed = {mine:true}; await loadFeed(); status('클라우드 내 그림을 불러왔습니다.'); });
      }
    } else if (!opened || feed.mine) {
      opened = true;
      run(async () => { feed = {}; await loadFeed(); status('공개 그림을 불러왔습니다.'); });
    }
  }
  window.addEventListener('hashchange',onRoute); onRoute();
})();
