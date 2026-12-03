/** Preserve a trusted click while a streamed homepage rail attaches handlers. */
export const preparedRailIntentBootstrap = `(function(){
  document.addEventListener("click", function(event) {
    if (!event.isTrusted || !(event.target instanceof Element)) return;
    var button = event.target.closest("button[data-vii-prepared-choice]");
    var rail = button && button.closest("[data-vii-prepared-rail]");
    if (!rail || !rail.id || rail.hasAttribute("data-vii-prepared-ready") || button.disabled) return;
    var pending = window.__viiPreparedRailIntent || (window.__viiPreparedRailIntent = {});
    pending[rail.id] = { choice: button.dataset.viiPreparedChoice, path: location.pathname, at: Date.now() };
  }, true);
})();`;
