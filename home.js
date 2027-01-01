(() => {
  const build = new URL(document.currentScript.src).searchParams.get('v');
  const css = `#jh{position:fixed;top:0;left:0;right:0;bottom:0;z-index:1050;overflow-y:auto;background:linear-gradient(#000 0%,#09041a 46%,#1e0b42 100%);color:#fff;font-family:Inter,system-ui,sans-serif;padding:0 4vw 48px}
#jh[hidden]{display:none}
#jh nav{display:flex;flex-wrap:wrap;gap:22px;padding:20px 0}
#jh a,#jh button{color:inherit;text-decoration:none;background:none;border:0;font:inherit;cursor:pointer;padding:0}
#jh h2{font-size:1.25rem;margin:28px 0 12px}
#jh .row{display:flex;gap:14px;overflow-x:auto;padding:4px 4px 12px;scroll-snap-type:x proximity}
#jh .card{flex:0 0 clamp(120px,12vw,180px);scroll-snap-align:start;font-size:.9rem}
#jh .art{height:0;padding-top:150%;border-radius:16px;border:1px solid rgba(129,140,248,.48);box-shadow:0 12px 40px #0008;background:#101424 center/cover;overflow:hidden;margin-bottom:6px;position:relative}
#jh .bar{position:absolute;left:0;bottom:0;height:4px;background:#818cf8}
#jh a:focus-visible,#jh button:focus-visible{outline:2px solid #818cf8;outline-offset:2px}
#jh .art img{position:absolute;top:0;left:0;width:100%;height:100%;object-fit:cover}
#jh .wide{flex-basis:clamp(220px,22vw,320px)}
#jh .wide .art{padding-top:56.25%}
#jh .sub{opacity:.7;font-size:.8rem}
#jh .art img.logo{top:auto;left:8%;bottom:10%;width:auto;height:auto;max-width:60%;max-height:35%;object-fit:contain;filter:drop-shadow(0 2px 6px #000)}
#jh input[type=search]{width:min(420px,100%);padding:10px 18px;border-radius:99px;border:1px solid #818cf855;background:#0007;color:#fff}
#jh dialog{background:#0c101c;color:#fff;border:1px solid #818cf877;border-radius:16px;padding:24px;width:min(360px,90vw)}
#jh dialog::backdrop{background:#000b}
#jh label{display:block;padding:4px 0}
#jh .go{background:linear-gradient(135deg,#6366f1,#d946ef);border-radius:12px;padding:10px 20px;margin-right:16px}
#jh button:disabled{opacity:.4}`;

  let root, shown = false, classic = false, run = 0;
  const api = () => window.ApiClient;

  async function get(path, params = {}) {
    const res = await fetch(api().getUrl(path, params), {
      headers: { Authorization: `MediaBrowser Token="${api().accessToken()}"` }
    });
    if (!res.ok) throw new Error(res.status);
    return res.json();
  }

  const el = (tag, props = {}, ...kids) => {
    const n = Object.assign(document.createElement(tag), props);
    n.append(...kids);
    return n;
  };

  const detail = id => `#/details?id=${id}&serverId=${api().serverId()}`;

  async function ask(item) {
    const note = el('p', {}, 'Checking your limit…');
    const box = el('div', {});
    const send = el('button', { className: 'go', disabled: true }, 'Request');
    const d = el('dialog', {}, el('h2', {}, item.title), note, box, send,
      el('button', { onclick: () => d.close() }, 'Close'));
    d.onclose = () => d.remove();
    root.append(d);
    d.showModal();
    try {
      const o = await get(`JellyHome/options/${item.type}/${item.id}`);
      const unit = item.type === 'tv' ? 'seasons' : 'movies';
      note.textContent = o.limit ? `${o.remaining} of ${o.limit} ${unit} left.` : 'No request limit.';
      box.append(...o.seasons.map(n => el('label', {}, el('input', { type: 'checkbox', value: n }), ` Season ${n}`)));
      send.disabled = !!o.limit && o.remaining < 1;
    } catch { note.textContent = 'Could not reach Seerr, or you have no Seerr account.'; }
    send.onclick = async () => {
      send.disabled = true;
      const seasons = [...box.querySelectorAll('input:checked')].map(c => +c.value);
      const res = await fetch(api().getUrl('JellyHome/request'), {
        method: 'POST',
        headers: { Authorization: `MediaBrowser Token="${api().accessToken()}"`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ type: item.type, id: item.id, seasons })
      });
      const reply = await res.json().catch(() => null);
      note.textContent = res.ok ? reply.message : typeof reply === 'string' ? reply : 'Request failed.';
      send.disabled = res.ok;
    };
  }

  const lazy = (art, url) => art.append(el('img', { src: url, loading: 'lazy', alt: '' }));

  // Prefers Fanart/TMDb Thumb, then backdrops, then the item's own image.
  function wideUrl(i) {
    const w = { fillWidth: 480 }, at = (id, type) => api().getUrl(`Items/${id}/Images/${type}`, w);
    if (i.ImageTags?.Thumb) return at(i.Id, 'Thumb');
    if (i.ParentThumbItemId) return at(i.ParentThumbItemId, 'Thumb');
    if (i.BackdropImageTags?.length) return at(i.Id, 'Backdrop');
    if (i.ParentBackdropItemId) return at(i.ParentBackdropItemId, 'Backdrop');
    return at(i.Id, 'Primary');
  }

  function card(i, canRequest, wide) {
    const art = el('div', { className: 'art' });
    let href, title, sub = '';
    if (i.Id) {
      const ep = i.Type === 'Episode' && i.SeriesId;
      lazy(art, wide ? wideUrl(i) : api().getUrl(`Items/${ep ? i.SeriesId : i.Id}/Images/Primary`, { fillWidth: 240 }));
      href = detail(i.Id);
      title = ep ? i.SeriesName : i.Name;
      if (ep) sub = `S${i.ParentIndexNumber || '?'} E${i.IndexNumber || '?'} · ${i.Name}`;
      const logoId = i.ImageTags?.Logo ? i.Id : i.ParentLogoItemId;
      if (wide && logoId) {
        const logo = el('img', { className: 'logo', loading: 'lazy', alt: '', src: api().getUrl(`Items/${logoId}/Images/Logo`, { fillWidth: 240 }) });
        logo.onerror = () => logo.remove();
        art.append(logo);
      }
      const pct = i.UserData?.PlayedPercentage;
      if (pct && pct < 100) art.append(el('div', { className: 'bar', style: `width:${pct}%` }));
    } else {
      if (i.poster) lazy(art, `https://image.tmdb.org/t/p/w185${i.poster}`);
      href = i.jellyfinId ? detail(i.jellyfinId) : i.url;
      title = i.title;
    }
    const a = el('a', { className: wide ? 'card wide' : 'card', href }, art, el('div', {}, title),
      ...(sub ? [el('div', { className: 'sub' }, sub)] : []));
    if (canRequest && !i.Id && !i.jellyfinId) a.onclick = e => { e.preventDefault(); ask(i); };
    else if (!href.startsWith('#')) { a.target = '_blank'; a.rel = 'noopener'; }
    return a;
  }

  function sections(userId) {
    const q = extra => ({ userId, Recursive: true, Limit: 16, ...extra });
    const items = async p => (await get('Items', q(p))).Items;
    const movies = 'Movie,Series';

    let title = 'Because you watched';
    // Blend titles similar to recent watches and favourites; repeats and shared genres rank higher.
    const similar = async () => {
      const base = { IncludeItemTypes: 'Movie,Episode', Filters: 'IsPlayed', SortBy: 'DatePlayed', SortOrder: 'Descending', Limit: 40 };
      const [played, favs] = await Promise.all([items(base), items({ IncludeItemTypes: movies, Filters: 'IsFavorite', Limit: 5 })]);
      const seeds = new Map();
      for (const i of played) {
        const id = i.SeriesId || i.Id;
        if (!seeds.has(id) && seeds.size < 8) seeds.set(id, { name: i.SeriesName || i.Name, weight: 1 / (1 + seeds.size * 0.3) });
      }
      for (const f of favs) if (!seeds.has(f.Id)) seeds.set(f.Id, { name: f.Name, weight: 0.8 });
      if (!seeds.size) return [];
      title = `Because you watched ${[...seeds.values()][0].name}${seeds.size > 1 ? ' and more' : ''}`;
      const details = (await get('Items', { userId, Ids: [...seeds.keys()].join(), Fields: 'Genres' })).Items;
      const taste = {};
      for (const d of details) for (const g of d.Genres || []) taste[g] = (taste[g] || 0) + seeds.get(d.Id).weight;
      const top = Math.max(1, ...Object.values(taste));
      const found = new Map();
      await Promise.all([...seeds].map(async ([id, seed]) => {
        const list = (await get(`Items/${id}/Similar`, { userId, Limit: 20, Fields: 'Genres' })).Items;
        list.forEach((c, n) => {
          if (seeds.has(c.Id) || c.UserData?.Played) return;
          const genres = c.Genres || [];
          const fit = genres.reduce((t, g) => t + (taste[g] || 0), 0) / top / (genres.length || 1);
          const entry = found.get(c.Id) || { item: c, score: fit };
          entry.score += seed.weight * (1 - n / 25);
          found.set(c.Id, entry);
        });
      }));
      return [...found.values()].sort((x, y) => y.score - x.score).slice(0, 24).map(e => e.item);
    };

    return [
      ['Continue watching and next up', async () => {
        const [a, b] = await Promise.all([
          get('UserItems/Resume', { userId, Limit: 12, MediaTypes: 'Video' }),
          get('Shows/NextUp', { userId, Limit: 12 })]);
        const seen = new Set(a.Items.map(i => i.SeriesId || i.Id));
        return [...a.Items, ...b.Items.filter(i => !seen.has(i.SeriesId))];
      }],
      ['My list', () => items({ IncludeItemTypes: movies, Filters: 'IsFavorite', SortBy: 'SortName' })],
      ['My requests', () => get('JellyHome/requests')],
      [() => title, similar],
      ['Latest movies and shows', () => items({ IncludeItemTypes: movies, SortBy: 'DateLastContentAdded,DateCreated', SortOrder: 'Descending' })],
      ['Recommended to request', async () => {
        const base = { IncludeItemTypes: 'Movie', Fields: 'ProviderIds' };
        const [played, favs] = await Promise.all([
          items({ ...base, Filters: 'IsPlayed', SortBy: 'DatePlayed', SortOrder: 'Descending', Limit: 8 }),
          items({ ...base, Filters: 'IsFavorite', Limit: 4 })]);
        const ids = [...new Set([...played, ...favs].map(i => i.ProviderIds?.Tmdb).filter(Boolean))];
        return ids.length ? get('JellyHome/recommended', { ids: ids.join() }) : [];
      }],
      ['Discover movies and shows', async () => {
        const [m, t] = await Promise.all([get('JellyHome/discover/movies'), get('JellyHome/discover/tv')]);
        return m.flatMap((x, n) => t[n] ? [x, t[n]] : [x]).concat(t.slice(m.length)).slice(0, 24);
      }],
      ['Collections', () => items({ IncludeItemTypes: 'BoxSet', SortBy: 'SortName', Limit: 100 })],
      ['Watch again', () => items({ IncludeItemTypes: movies, Filters: 'IsPlayed', SortBy: 'DatePlayed,SortName', SortOrder: 'Descending' })]
    ];
  }

  async function render() {
    const mine = ++run, userId = api().getCurrentUserId();
    const nav = el('nav', {},
      el('button', { onclick: () => { sessionStorage.setItem('jh_classic', '1'); tick(); } }, 'Classic home'),
      el('button', { onclick: () => window.jhSwitchUser() }, 'Switch user'),
      el('span', {}, `Build ${build}`));
    const blocks = sections(userId).map(([name, load]) => {
      const h = el('h2', {}, typeof name === 'string' ? name : name());
      const row = el('div', { className: 'row' }, 'Loading…');
      const box = el('section', {}, h, row);
      load().then(list => {
        if (typeof name !== 'string') h.textContent = name();
        if (list.length) row.replaceChildren(...list.map(i => card(i, name !== 'My requests', name === 'Continue watching and next up')));
        else box.hidden = true;
      }).catch(() => { row.textContent = 'Could not load this row.'; });
      return box;
    });
    const results = el('div', { className: 'row', hidden: true });
    const find = el('input', { type: 'search', placeholder: 'Find something to request' });
    find.onkeydown = async e => {
      if (e.key !== 'Enter' || !find.value.trim()) return;
      results.hidden = false;
      results.textContent = 'Searching…';
      try {
        const list = await get('JellyHome/search', { q: find.value });
        results.replaceChildren(...(list.length ? list.map(i => card(i, true)) : ['No matches.']));
      } catch { results.textContent = 'Search failed.'; }
    };
    root.replaceChildren(nav, find, results, ...blocks);
  }

  let wasVisible = false, back;
  const tick = () => {
    const home = /^#\/home(\.html)?(\?|$)/.test(location.hash) && !!api()?.accessToken();
    classic = sessionStorage.getItem('jh_classic') === '1';
    if (!root) {
      document.head.append(el('style', {}, css + `#jhback[hidden]{display:none}
#jhback{position:fixed;right:24px;bottom:24px;z-index:1050;padding:10px 18px;border-radius:99px;border:1px solid #818cf8;background:#0c101c;color:#fff;cursor:pointer}`));
      root = document.body.appendChild(el('div', { id: 'jh', hidden: true }));
      back = document.body.appendChild(el('button', { id: 'jhback', hidden: true,
        onclick: () => { sessionStorage.removeItem('jh_classic'); tick(); } }, 'Custom home'));
    }
    const visible = home && !classic;
    if (visible) {
      const bars = [...document.querySelectorAll('.MuiAppBar-root, .skinHeader')].map(b => b.getBoundingClientRect())
        .filter(r => r.height && r.height < 200 && r.top < 100);
      root.style.top = `${Math.max(0, ...bars.map(r => r.bottom))}px`;
    }
    root.hidden = !visible;
    back.hidden = !(home && classic);
    if (visible && !wasVisible) render();
    wasVisible = visible;
  };
  setInterval(tick, 1500);
  window.addEventListener('hashchange', tick);
})();

// "Who's watching?" profile picker. Profiles are remembered per browser or device.
(() => {
  const LIST = 'jh_profiles', CREDS = 'jellyfin_credentials', SEEN = 'jh_seen';
  const read = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) || d; } catch { return d; } };
  const write = (k, v) => localStorage.setItem(k, JSON.stringify(v));
  const api = () => window.ApiClient;
  const auth = token => ({ Authorization: `MediaBrowser Token="${token}"` });
  let screen, saved = '', opened = false;

  const el = (tag, props = {}, ...kids) => {
    const n = Object.assign(document.createElement(tag), props);
    n.append(...kids);
    return n;
  };
  document.head.append(el('style', {}, `
#jhw{position:fixed;top:0;left:0;right:0;bottom:0;z-index:1300;overflow:auto;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:36px;background:linear-gradient(#000 0%,#09041a 46%,#1e0b42 100%);color:#fff;font-family:Inter,system-ui,sans-serif}
#jhw h1{margin:0;font-size:clamp(1.8rem,4vw,3rem)}
#jhw .people{display:flex;flex-wrap:wrap;justify-content:center;gap:32px;padding:0 24px}
#jhw button{background:none;border:0;color:inherit;font:inherit;cursor:pointer}
#jhw .face{position:relative;display:flex;align-items:center;justify-content:center;width:clamp(96px,11vw,168px);height:clamp(96px,11vw,168px);margin:0 auto 12px;border-radius:50%;overflow:hidden;font-size:3rem;background:linear-gradient(135deg,#6366f1,#d946ef);border:3px solid #818cf877}
#jhw .face img{position:absolute;top:0;left:0;right:0;bottom:0;width:100%;height:100%;object-fit:cover}
#jhw button:focus{outline:0}
#jhw button:hover .face,#jhw button:focus .face{border-color:#fff;box-shadow:0 0 28px #6366f1}
#jhw .small:focus{text-decoration:underline}`));

  // Point the Jellyfin client at another saved login (or none), then reload.
  function use(profile) {
    const creds = read(CREDS, { Servers: [] });
    const server = creds.Servers.find(s => s.Id === api().serverId());
    if (!server) return;
    server.UserId = profile ? profile.id : null;
    server.AccessToken = profile ? profile.token : null;
    write(CREDS, creds);
    sessionStorage.setItem(SEEN, '1');
    location.hash = profile ? '#/home' : '#/login';
    location.reload();
  }

  const profiles = () => read(LIST, []).filter(p => p.server === api().serverId());
  const forget = id => write(LIST, read(LIST, []).filter(p => !(p.id === id && p.server === api().serverId())));
  const close = () => { screen?.remove(); screen = null; };

  async function pick(p, manage) {
    if (manage) {
      fetch(api().getUrl('Sessions/Logout'), { method: 'POST', headers: auth(p.token) }).catch(() => {});
      forget(p.id);
      if (p.token === api().accessToken()) use(null);
      else show(true);
      return;
    }
    if (p.token === api().accessToken()) return close();
    let res;
    try { res = await fetch(api().getUrl('Users/Me'), { headers: auth(p.token) }); }
    catch { return; }
    if (res.ok) return use(p);
    if (res.status === 401) { forget(p.id); use(null); }
  }

  function show(manage) {
    close();
    const person = (name, face, onclick) =>
      el('button', { onclick }, el('div', { className: 'face' }, ...face), name);
    const people = profiles().map(p => {
      const img = el('img', { src: api().getUrl('UserImage', { userId: p.id }), alt: '' });
      img.onerror = () => img.remove();
      return person(manage ? `Remove ${p.name}` : p.name, [p.name[0].toUpperCase(), img], () => pick(p, manage));
    });
    people.push(person('Add user', ['+'], () => use(null)));
    screen = el('div', { id: 'jhw' },
      el('h1', {}, manage ? 'Remove a profile' : "Who's watching?"),
      el('div', { className: 'people' }, ...people),
      el('button', { className: 'small', onclick: () => show(!manage) }, manage ? 'Done' : 'Manage profiles'));
    document.body.append(screen);
    screen.querySelector('button').focus();
  }
  window.jhSwitchUser = () => show(false);

  // Arrow keys and TV remotes move between the circles.
  window.addEventListener('keydown', e => {
    if (!screen) return;
    e.stopPropagation();
    const step = { ArrowLeft: -1, ArrowUp: -1, ArrowRight: 1, ArrowDown: 1 }[e.key];
    if (!step) return;
    e.preventDefault();
    const all = [...screen.querySelectorAll('button')];
    all[(all.indexOf(document.activeElement) + step + all.length) % all.length].focus();
  }, true);

  setInterval(async () => {
    if (!api()?.serverId()) return;
    const token = api().accessToken(), server = api().serverId();
    if (token && token !== saved) {
      saved = token;
      try {
        const res = await fetch(api().getUrl('Users/Me'), { headers: auth(token) });
        if (res.ok) {
          const u = await res.json();
          forget(u.Id);
          write(LIST, [...read(LIST, []), { id: u.Id, name: u.Name, token, server }]);
        } else saved = '';
      } catch { saved = ''; }
    }
    if (!opened && !sessionStorage.getItem(SEEN) && profiles().length) {
      opened = true;
      sessionStorage.setItem(SEEN, '1');
      show(false);
    }
  }, 1500);
})();
