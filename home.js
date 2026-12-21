(() => {
  const css = `#jh{position:fixed;inset:0;z-index:1200;overflow-y:auto;background:#10141f;color:#eef0f6;padding:0 4vw 48px}
#jh[hidden]{display:none}
#jh nav{display:flex;flex-wrap:wrap;gap:22px;padding:20px 0}
#jh a,#jh button{color:inherit;text-decoration:none;background:none;border:0;font:inherit;cursor:pointer;padding:0}
#jh h2{font-size:1.25rem;margin:28px 0 12px}
#jh .row{display:flex;gap:14px;overflow-x:auto;padding:4px 4px 12px;scroll-snap-type:x proximity}
#jh .card{flex:0 0 clamp(120px,12vw,180px);scroll-snap-align:start;font-size:.9rem}
#jh .art{aspect-ratio:2/3;border-radius:6px;background:#252c3f center/cover;margin-bottom:6px;position:relative}
#jh .bar{position:absolute;left:0;bottom:0;height:4px;background:#f2b84b}
#jh a:focus-visible,#jh button:focus-visible{outline:2px solid #f2b84b;outline-offset:2px}`;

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

  function card(i) {
    const art = el('div', { className: 'art' });
    let href, title;
    if (i.Id) {
      const series = i.Type === 'Episode' && i.SeriesId;
      const img = series ? i.SeriesId : i.Id;
      art.style.backgroundImage = `url("${api().getUrl(`Items/${img}/Images/Primary`, { fillWidth: 360 })}")`;
      href = detail(i.Id);
      title = series ? `${i.SeriesName}: ${i.Name}` : i.Name;
      const pct = i.UserData?.PlayedPercentage;
      if (pct && pct < 100) art.append(el('div', { className: 'bar', style: `width:${pct}%` }));
    } else {
      if (i.poster) art.style.backgroundImage = `url("https://image.tmdb.org/t/p/w342${i.poster}")`;
      href = i.jellyfinId ? detail(i.jellyfinId) : i.url;
      title = i.title;
    }
    const a = el('a', { className: 'card', href }, art, title);
    if (!href.startsWith('#')) { a.target = '_blank'; a.rel = 'noopener'; }
    return a;
  }

  function sections(userId) {
    const q = extra => ({ userId, Recursive: true, Limit: 24, ...extra });
    const items = async p => (await get('Items', q(p))).Items;
    const movies = 'Movie,Series';

    let title = 'Because you watched';
    const similar = async () => {
      const [last] = await items({ IncludeItemTypes: 'Movie,Episode', Filters: 'IsPlayed', SortBy: 'DatePlayed', SortOrder: 'Descending', Limit: 1 });
      if (!last) return [];
      title = `Because you watched ${last.SeriesName || last.Name}`;
      return (await get(`Items/${last.SeriesId || last.Id}/Similar`, { userId, Limit: 24 })).Items;
    };

    return [
      ['Continue watching and next up', async () => {
        const [a, b] = await Promise.all([
          get('UserItems/Resume', { userId, Limit: 24, MediaTypes: 'Video' }),
          get('Shows/NextUp', { userId, Limit: 24 })]);
        const seen = new Set(a.Items.map(i => i.SeriesId || i.Id));
        return [...a.Items, ...b.Items.filter(i => !seen.has(i.SeriesId))];
      }],
      ['My list', () => items({ IncludeItemTypes: movies, Filters: 'IsFavorite', SortBy: 'SortName' })],
      ['My requests', () => get('JellyHome/requests')],
      [() => title, similar],
      ['Latest movies and shows', () => get('Items/Latest', { userId, IncludeItemTypes: 'Movie,Episode', Limit: 24 })],
      ['Discover movies and shows', async () => {
        const [m, t] = await Promise.all([get('JellyHome/discover/movies'), get('JellyHome/discover/tv')]);
        return m.flatMap((x, n) => t[n] ? [x, t[n]] : [x]).concat(t.slice(m.length));
      }],
      ['Collections', () => items({ IncludeItemTypes: 'BoxSet', SortBy: 'SortName', Limit: 100 })],
      ['Watch again', () => items({ IncludeItemTypes: movies, Filters: 'IsPlayed', SortBy: 'DatePlayed,SortName', SortOrder: 'Descending' })]
    ];
  }

  async function render() {
    const mine = ++run, userId = api().getCurrentUserId();
    const link = (text, href) => el('a', { href }, text);
    const nav = el('nav', {}, link('Search', '#/search'), link('Settings', '#/mypreferencesmenu'),
      el('button', { onclick: () => { classic = true; root.hidden = true; } }, 'Classic home'));
    const blocks = sections(userId).map(([name, load]) => {
      const h = el('h2', {}, typeof name === 'string' ? name : name());
      const row = el('div', { className: 'row' }, 'Loading…');
      const box = el('section', {}, h, row);
      load().then(list => {
        if (typeof name !== 'string') h.textContent = name();
        if (list.length) row.replaceChildren(...list.map(card));
        else box.hidden = true;
      }).catch(() => { row.textContent = 'Could not load this row.'; });
      return box;
    });
    root.replaceChildren(nav, ...blocks);
    try {
      const views = await get('UserViews', { userId });
      if (mine === run) nav.prepend(...views.Items.map(v => link(v.Name, detail(v.Id))));
    } catch { /* library links are optional */ }
  }

  setInterval(() => {
    const home = /^#\/home(\.html)?(\?|$)/.test(location.hash) && !!api()?.accessToken();
    if (home === shown) return;
    shown = home;
    if (!root) {
      document.head.append(el('style', {}, css));
      root = document.body.appendChild(el('div', { id: 'jh', hidden: true }));
    }
    root.hidden = !home || classic;
    if (home && !classic) render();
  }, 300);
})();
