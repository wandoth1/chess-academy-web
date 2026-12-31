import {pathToFileURL} from 'node:url'
import {dailyLimit,invitationLimits} from './server/sites-store.mjs'

// Offline calculator. No network calls, identifiers, billing actions or
// credentials. Rates are estimates from the Sites documentation.
// tests/sites-traffic.test.mjs: 60 plies in 20 min and 15 edits in 5 min.
// Upstream includes unanswered listens superseded by moves/edits.
export const wire={game:324,gameUp:193,review:81,reviewUp:49,reconnect:8,reconnectUp:4}
export function estimate({visits,requests=17,games,databaseGiB,extraRequests=0,otherCredits=0,
  reviews=0,cachedVisits=0,cachedRequests=1,reconnects=0,engineLoads=0,
  offlineDownloads=0,offlineRequests=71,gameMessages=wire.game,reviewMessages=wire.review,peakInvites,
  libraryLoads=0,cachedEngineLoads=0,offlineReloads=0,roomChecks=0,mcpExtras=0,
  spectatorVisits=0,spectatorPolls=81,spectatorLoadRequests=10,spectatorLinks=0,
  gameUp=gameMessages===wire.game?wire.gameUp:Math.ceil(gameMessages/2),
  reviewUp=reviewMessages===wire.review?wire.reviewUp:Math.ceil(reviewMessages/2)}={}) {
  for(const n of [visits,requests,games,extraRequests,reviews,cachedVisits,cachedRequests,
    reconnects,engineLoads,offlineDownloads,offlineRequests,gameMessages,reviewMessages,peakInvites??0,
    libraryLoads,cachedEngineLoads,offlineReloads,roomChecks,mcpExtras,gameUp,reviewUp,
    spectatorVisits,spectatorPolls,spectatorLoadRequests,spectatorLinks])
    if(!Number.isSafeInteger(n)||n<0)
    throw Error('Se esperan cantidades mensuales enteras y no negativas.')
  if(gameUp>gameMessages || reviewUp>reviewMessages) throw Error('Los mensajes entrantes superan el total.')
  if(cachedVisits+offlineReloads>visits || (offlineDownloads && !offlineRequests))
    throw Error('Comprueba las visitas con caché y las solicitudes de cada descarga.')
  for(const n of [databaseGiB,otherCredits]) if(!Number.isFinite(n)||n<0)
    throw Error('Indica el tamaño en GiB y el crédito compartido como cantidades no negativas.')
  const breakdown={pages:(visits-cachedVisits-offlineReloads)*requests+cachedVisits*cachedRequests,
    revalidations:offlineReloads*2,library:libraryLoads*4,mcpExtras,roomChecks,
    games:games*8,reviews:reviews*2,reconnects,engine:(engineLoads+cachedEngineLoads)*2,
    offline:offlineDownloads*offlineRequests,extraRequests}
  if(spectatorVisits||spectatorLinks)breakdown.spectators=spectatorVisits*(spectatorPolls+spectatorLoadRequests)+spectatorLinks
  const traffic=Object.values(breakdown).reduce((a,b)=>a+b,0)
  const messages=games*gameMessages+reviews*reviewMessages+reconnects*wire.reconnect
  const upstream=games*gameUp+reviews*reviewUp+reconnects*wire.reconnectUp
  if(!Number.isSafeInteger(traffic+messages)) throw Error('Número de solicitudes fuera del rango permitido.')
  const credits=25+traffic*15/100000+150*databaseGiB+otherCredits
  const incoming=credits+upstream*15/100000
  const sensitivity=credits+messages*15/100000
  if(!Number.isSafeInteger(Math.round(sensitivity*100))) throw Error('Estimación fuera del rango permitido.')
  const round=n=>Math.round(n*100)/100
  const plans={}
  for(const [name,limit] of Object.entries({Plus:125,Pro:375})) {
    plans[name]={percent:round(credits/limit*100),review:credits>=limit*.75,
      exceeds:credits>limit,remaining:round(limit-credits),exceedsIfAllMessagesCount:sensitivity>limit,
      exceedsIfInboundMessagesCount:incoming>limit,reviewIfAllMessagesCount:sensitivity>=limit*.75}
  }
  return {requests:traffic,breakdown,credits:round(credits),plans,
    ...(spectatorVisits||spectatorLinks?{spectators:{visits:spectatorVisits,
      estimatedPolls:spectatorVisits*spectatorPolls,queriesPerPoll:2,writesPerPoll:1,
      dailySuccessfulPollLimit:5000,hardSpendingCap:false}}:{}),
    webSocket:{estimatedMessages:messages,inbound:upstream,pricingConfirmed:false,
      creditsIfInboundMessagesCount:round(incoming),creditsIfAllMessagesCount:round(sensitivity)},
    invitations:{dailyLimit,...invitationLimits,peakInvites:peakInvites??null,
      capacityWarning:games>=dailyLimit*30 || peakInvites>=dailyLimit,hardSpendingCap:false}}
}

// Two participations make one game. The second scenario loses the browser
// cache, doubles games and frames per game, and retains them for 90 days.
export function scenarios(players,otherCredits=0) {
  if(!Number.isSafeInteger(players)||players<1) throw Error('Indica un número entero positivo de jugadores.')
  function model(high) {
    const factor=high?2:1,games=players*factor
    const input={visits:players*4,games,cachedVisits:high?0:players*3,otherCredits,
      reviews:Math.ceil(games*(high?0.5:0.25)),libraryLoads:players*factor,engineLoads:players*factor,
      offlineDownloads:Math.ceil(players*0.05),reconnects:Math.ceil(games*(high?1:0.1)),
      databaseGiB:1163*(games/30)*(high?90:7)/2**30,peakInvites:Math.ceil(games*2/30),
      gameMessages:factor*wire.game,gameUp:factor*wire.gameUp,
      reviewMessages:factor*wire.review,reviewUp:factor*wire.reviewUp}
    return {input,...estimate(input)}
  }
  return {central:model(false),busy:model(true)}
}

if(process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href) {
  if(process.argv[2]==='--players') {
    console.log(JSON.stringify(scenarios(Number(process.argv[3]),Number(process.argv[4]??0)),null,2))
  } else {
    const [visits,games,databaseGiB,extraRequests=0,otherCredits=0,requests=17,reviews,cachedVisits,reconnects,
      engineLoads,offlineDownloads,offlineRequests,peakInvites,libraryLoads,cachedEngineLoads,offlineReloads,
      roomChecks,mcpExtras,spectatorVisits,spectatorPolls,spectatorLoadRequests,spectatorLinks]=process.argv.slice(2).map(Number)
    console.log(estimate({visits,games,databaseGiB,extraRequests,otherCredits,requests,reviews,cachedVisits,
      reconnects,engineLoads,offlineDownloads,offlineRequests,peakInvites,libraryLoads,cachedEngineLoads,
      offlineReloads,roomChecks,mcpExtras,spectatorVisits,spectatorPolls,spectatorLoadRequests,spectatorLinks}))
  }
}
