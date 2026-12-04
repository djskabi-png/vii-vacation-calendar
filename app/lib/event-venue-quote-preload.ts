import { EVENT_SEARCH_REQUEST_HEADER } from "./event-search-request.ts";

const endpoint = "/api/vii/live-search";
export const EVENT_VENUE_QUOTE_TIMEOUT_MS = 7_000;
const eligibleForMs = 12_000;

type EarlyQuote = {
  path: string;
  body: string;
  startedAt: number;
  controller: AbortController;
  promise: Promise<unknown>;
};

declare global {
  interface Window { __viiEarlyEventVenueQuote?: EarlyQuote }
}

export function consumeEarlyEventVenueQuote(body: string) {
  if (typeof window === "undefined") return undefined;
  const entry = window.__viiEarlyEventVenueQuote;
  if (!entry || entry.path !== location.pathname || entry.body !== body || Date.now() - entry.startedAt >= eligibleForMs) return undefined;
  delete window.__viiEarlyEventVenueQuote;
  return entry.promise;
}

// Start only for an actual venue navigation with a complete selection.
// The hydrated quote still owns rendering and consumes a matching result once.
export function earlyEventVenueQuoteBootstrap() {
  return `(function(){
    var nativeFetch=window.fetch;
    function start(url){
      if(url.origin!==location.origin||!/^\\/(?:en\\/|fr\\/|ru\\/)?events\\/place\\/event-[1-9]\\d{0,8}\\/?$/.test(url.pathname))return;
      var p=url.searchParams,day=p.get('from')||'',count=p.get('guests')||'',slot=p.get('slot');
      if(!/^\\d{4}-\\d{2}-\\d{2}$/.test(day)||!/^\\d{1,4}$/.test(count)||+count<1||+count>1000)return;
      var parsed=new Date(day+'T00:00:00Z');
      if(!isFinite(+parsed)||parsed.toISOString().slice(0,10)!==day)return;
      if(p.getAll('from').length!==1||p.getAll('guests').length!==1||p.getAll('slot').length>1)return;
      var query={world:'events',from:day,till:day,guests:+count};
      if(slot==='morning'||slot==='evening')query.slot=slot;
      var body=JSON.stringify(query),previous=window.__viiEarlyEventVenueQuote;
      if(previous&&previous.path===url.pathname&&previous.body===body&&Date.now()-previous.startedAt<${eligibleForMs})return;
      if(previous)previous.controller.abort();
      var controller=new AbortController();
      var entry={path:url.pathname,body:body,startedAt:Date.now(),controller:controller,promise:null};
      var timer=setTimeout(function(){controller.abort()},${EVENT_VENUE_QUOTE_TIMEOUT_MS});
      entry.promise=nativeFetch.call(window,${JSON.stringify(endpoint)},{
        method:'POST',cache:'no-store',credentials:'same-origin',signal:controller.signal,
        headers:{'Content-Type':'application/json',Accept:'application/json',${JSON.stringify(EVENT_SEARCH_REQUEST_HEADER)}:'1'},body:body
      }).then(function(response){return response.ok?response.json():undefined})
        .then(function(value){return value&&Array.isArray(value.results)?value:undefined})
        .catch(function(){return undefined}).finally(function(){clearTimeout(timer)});
      window.__viiEarlyEventVenueQuote=entry;
    }
    document.addEventListener('click',function(event){
      if(!event.isTrusted||event.button!==0||event.metaKey||event.ctrlKey||event.shiftKey||event.altKey)return;
      var link=event.target instanceof Element?event.target.closest('a[href]'):null;
      if(link&&!link.hasAttribute('download')&&(!link.target||link.target==='_self'))start(new URL(link.href));
    },true);
    start(new URL(location.href));
  })();`;
}
