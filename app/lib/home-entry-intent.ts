export const HOME_ENTRY_READY_EVENT = "vii:home-entry-ready";

export function nationalSearchEntryMode(pathname: string) {
  const path = pathname.replace(/^\/(en|fr|ru)(?=\/|$)/, "").replace(/\/+$/, "") || "/";
  switch (path) {
    case "/": return "vacation";
    case "/spas": return "spa";
    case "/events": return "events";
    case "/hourly": return "hourly";
    default: return null;
  }
}

// The logo is clickable as soon as its HTML appears. Retain an early tap
// briefly so the normal router can handle it when the search host is ready.
export const homeEntryIntentBootstrap = `(function(){
  var readyEvent=${JSON.stringify(HOME_ENTRY_READY_EVENT)}, pending, deadline;
  function cancel(){ clearTimeout(deadline); pending=null; }
  function take(){ var intent=pending; cancel(); return intent; }
  function recover(){
    var intent=take();
    if(intent&&location.href===intent.source) location.assign(intent.href);
  }
  window.addEventListener('popstate',cancel);
  document.addEventListener(readyEvent,function(){
    var intent=take();
    if(!intent) return;
    queueMicrotask(function(){
      if(location.href!==intent.source) return;
      if(!intent.link.isConnected){ location.assign(intent.href); return; }
      intent.link.dispatchEvent(new MouseEvent('click',{bubbles:true,cancelable:true,button:0,detail:intent.detail}));
    });
  });
  document.addEventListener('click',function(event){
    if(!event.isTrusted||event.defaultPrevented||event.button!==0||event.metaKey||event.ctrlKey||event.altKey||event.shiftKey) return;
    var target=event.target;
    var link=target instanceof Element && target.closest('a[href]');
    if(!link) return;
    if(document.documentElement.hasAttribute('data-vii-home-entry-ready')
      ||(link.target&&link.target.toLowerCase()!=='_self')||link.hasAttribute('download')
      ||link.getAttribute?.('aria-disabled')==='true'||link.closest?.('[inert]')) return;
    var to=new URL(link.href,location.href);
    if(to.origin!==location.origin||to.search||to.hash||!/^\\/(?:(?:en|fr|ru)(?:\\/|$))?(?:(?:spas|events|hourly)\\/?)?$/.test(to.pathname)) { cancel(); return; }
    if(location.pathname.replace(/\\/+$/, '')===to.pathname.replace(/\\/+$/, '')) return;
    event.preventDefault();
    if(pending) return;
    pending={link:link,href:to.href,source:location.href,detail:event.detail};
    deadline=setTimeout(recover,750);
  },true);
})();`;
