/* Crewly quote-request form. Paste on any website:
   <div id="crewly-form"></div><script src="https://<your Crewly site>/embed/lead-form.js" data-form="FORM_CODE" async></script> */
(function () {
  var s = document.currentScript || document.querySelector('script[src*="/embed/lead-form.js"]');
  if (!s) return;
  var code = s.getAttribute("data-form");
  var base = s.src.replace(/\/embed\/lead-form\.js.*$/, "");
  var KEYS = ["gclid", "gbraid", "wbraid", "fbclid", "utm_source", "utm_medium", "utm_campaign", "utm_term", "utm_content"];
  var t = {};
  try {
    var saved = JSON.parse(localStorage.getItem("crewly_ad_tracking") || "null");
    if (saved && Date.now() - saved.at < 30 * 86400000) t = saved.t || {};
  } catch (e) {}
  var q = new URLSearchParams(location.search), found = {}, any = false;
  KEYS.forEach(function (k) { var v = q.get(k); if (v) { found[k] = v.slice(0, 200); any = true; } });
  if (any) { t = found; try { localStorage.setItem("crewly_ad_tracking", JSON.stringify({ t: t, at: Date.now() })); } catch (e) {} }
  var p = new URLSearchParams(t);
  p.set("embed", "1");
  p.set("from", location.hostname);
  var f = document.createElement("iframe");
  f.src = base + "/f/" + encodeURIComponent(code) + "?" + p.toString();
  f.title = "Request a quote";
  f.style.cssText = "width:100%;max-width:640px;border:0;min-height:680px;display:block;margin:0 auto;background:transparent";
  f.setAttribute("loading", "lazy");
  var spot = document.getElementById("crewly-form");
  if (spot) spot.appendChild(f); else s.parentNode.insertBefore(f, s);
  window.addEventListener("message", function (e) {
    if (e.source === f.contentWindow && e.data && e.data.crewlyHeight) f.style.height = e.data.crewlyHeight + 20 + "px";
  });
})();
