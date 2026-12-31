// Only this site's spectator links are accepted. The capability stays in the
// fragment and is never placed in a request URL.
export function spectatorFragment(input,origin) {
  const text=String(input??'').trim()
  if(/^[a-f0-9]{48}$/.test(text))return '#'+text
  try {
    const url=new URL(text,origin)
    if(url.origin!==origin || !['/spectator','/spectator.html'].includes(url.pathname) ||
       url.search || url.username || url.password || !/^#[a-f0-9]{48}$/.test(url.hash))return null
    return url.hash
  } catch {return null}
}
