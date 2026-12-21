import {pathToFileURL} from 'node:url'
import {dailyLimit,invitationLimits} from './server/sites-store.mjs'

// Offline calculator. No network calls, identifiers, billing actions or
// credentials. Rates are estimates from the Sites documentation.
// Conservative reference traffic from the previous local audit: 80 plies
// in 20 min and 30 edits in 10 min followed by 20 min without changes.
// Sensitivities are hypothetical. No per-message price has been assumed.
export function estimate({visits,requests=17,games,databaseGiB,extraRequests=0,otherCredits=0,
  reviews=0,cachedVisits=0,cachedRequests=1,reconnects=0,engineLoads=0,
  offlineDownloads=0,offlineRequests=0,gameMessages=1291,reviewMessages=908,peakInvites}={}) {
  for(const n of [visits,requests,games,extraRequests,reviews,cachedVisits,cachedRequests,
    reconnects,engineLoads,offlineDownloads,offlineRequests,gameMessages,reviewMessages,peakInvites??0])
    if(!Number.isSafeInteger(n)||n<0)
    throw Error('Se esperan cantidades mensuales enteras y no negativas.')
  if(cachedVisits>visits || (offlineDownloads && !offlineRequests))
    throw Error('Comprueba las visitas con caché y las solicitudes de cada descarga.')
  for(const n of [databaseGiB,otherCredits]) if(!Number.isFinite(n)||n<0)
    throw Error('Indica el tamaño en GiB y el crédito compartido como cantidades no negativas.')
  const breakdown={pages:(visits-cachedVisits)*requests+cachedVisits*cachedRequests,
    games:games*8,reviews:reviews*2,reconnects,engine:engineLoads*2,
    offline:offlineDownloads*offlineRequests,extraRequests}
  const traffic=Object.values(breakdown).reduce((a,b)=>a+b,0)
  const messages=games*gameMessages+reviews*reviewMessages
  if(!Number.isSafeInteger(traffic+messages)) throw Error('Número de solicitudes fuera del rango permitido.')
  const credits=25+traffic*15/100000+150*databaseGiB+otherCredits
  const sensitivity=credits+messages*15/100000
  if(!Number.isFinite(sensitivity)) throw Error('Estimación fuera del rango permitido.')
  const round=n=>Math.round(n*100)/100
  const plans={}
  for(const [name,limit] of Object.entries({Plus:125,Pro:375})) {
    plans[name]={percent:round(credits/limit*100),review:credits>=limit*.75,
      exceeds:credits>limit,remaining:round(limit-credits),exceedsIfAllMessagesCount:sensitivity>limit}
  }
  return {requests:traffic,breakdown,credits:round(credits),plans,
    webSocket:{estimatedMessages:messages,pricingConfirmed:false,creditsIfAllMessagesCount:round(sensitivity)},
    invitations:{dailyLimit,...invitationLimits,peakInvites:peakInvites??null,
      capacityWarning:games>=dailyLimit*30 || peakInvites>=dailyLimit,hardSpendingCap:false}}
}

if(process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href) {
  const [visits,games,databaseGiB,extraRequests=0,otherCredits=0,requests=17,reviews,cachedVisits,reconnects,
    engineLoads,offlineDownloads,offlineRequests,peakInvites]=process.argv.slice(2).map(Number)
  console.log(estimate({visits,games,databaseGiB,extraRequests,otherCredits,requests,reviews,cachedVisits,
    reconnects,engineLoads,offlineDownloads,offlineRequests,peakInvites}))
}
